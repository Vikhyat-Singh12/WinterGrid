import { createHash } from 'node:crypto'
import {
  CreateTopicCommand,
  ListSubscriptionsByTopicCommand,
  PublishCommand,
  SNSClient,
  SubscribeCommand,
  UnsubscribeCommand,
} from '@aws-sdk/client-sns'
import {
  hm,
  localDate,
  minute,
  type Alert,
  type EmailStatus,
  type Profile,
} from '../../shared/dataModels'
import { profileKey, store, type Change, type Key } from '../database/dataStore'
import { check, Problem } from '../httpErrors'

export type SubscriptionEntry = {
  subscriptionArn: string
  protocol: string
  endpoint: string
}
export interface EmailProvider {
  createTopic(name: string): Promise<string>
  listSubscriptions(topicArn: string): Promise<SubscriptionEntry[]>
  subscribeEmail(topicArn: string, email: string): Promise<void>
  unsubscribe(subscriptionArn: string): Promise<void>
  publish(topicArn: string, subject: string, message: string): Promise<void>
}

export const confirmationCooldownMs = 10 * minute
export const maxEmailsPerHour = 10
export const defaultDailyEmailLimit = 100
export const defaultMonthlyEmailLimit = 900
const syncIntervalMs = 5 * minute
const topicPrefix = 'wintergrid-user-'
const ratePrefix = 'LOCK#EMAILRATE#'
const globalRatePk = ratePrefix + 'GLOBAL'

function parseLimit(raw: string | undefined, fallback: number) {
  if (raw == null || raw.trim() === '') return fallback
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 ? n : fallback
}

export function globalEmailLimits() {
  return {
    daily: parseLimit(process.env.EMAIL_DAILY_LIMIT, defaultDailyEmailLimit),
    monthly: parseLimit(process.env.EMAIL_MONTHLY_LIMIT, defaultMonthlyEmailLimit),
  }
}

export function emailRateKey(sub: string, now: number): Key {
  const hourBucket = Math.floor(now / 3600_000)
  return {
    table: 'Plans',
    pk: ratePrefix + createHash('sha256').update(sub).digest('hex').slice(0, 24),
    sk: 'HOUR#' + hourBucket,
  }
}

export function globalEmailRateKeys(now: number) {
  const d = new Date(now)
  const dateStr = d.toISOString().slice(0, 10)
  const monthStr = dateStr.slice(0, 7)
  const dayTtl = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 2) / 1000)
  const monthTtl = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 1) / 1000)
  return {
    dayKey: { table: 'Plans' as const, pk: globalRatePk, sk: 'DAY#' + dateStr },
    dayTtl,
    monthKey: { table: 'Plans' as const, pk: globalRatePk, sk: 'MONTH#' + monthStr },
    monthTtl,
  }
}

/**
 * Atomically reserves the per-user hourly, global daily, and global monthly
 * email slots in one Plans-table transaction (no dueKey, so counters never
 * enter ByDue). All three records expire automatically via TTL.
 */
export async function reserveEmailSlot(sub: string, now: number): Promise<boolean> {
  const hourBucket = Math.floor(now / 3600_000)
  const hourKey = emailRateKey(sub, now)
  const hourTtl = (hourBucket + 2) * 3600
  const { dayKey, dayTtl, monthKey, monthTtl } = globalEmailRateKeys(now)
  const { daily, monthly } = globalEmailLimits()
  const maxAttempts = Math.max(12, maxEmailsPerHour + 2)
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let hourRow, dayRow, monthRow
    try {
      ;[hourRow, dayRow, monthRow] = await Promise.all([
        store.get<{ count: number }>(hourKey),
        store.get<{ count: number }>(dayKey),
        store.get<{ count: number }>(monthKey),
      ])
    } catch {
      console.warn(JSON.stringify({ event: 'email_rate_reserve_failed' }))
      return false
    }
    const hourCount = hourRow?.value.count ?? 0
    const dayCount = dayRow?.value.count ?? 0
    const monthCount = monthRow?.value.count ?? 0
    if (monthCount >= monthly) {
      console.warn(JSON.stringify({ event: 'email_global_monthly_limited' }))
      return false
    }
    if (dayCount >= daily) {
      console.warn(JSON.stringify({ event: 'email_global_daily_limited' }))
      return false
    }
    if (hourCount >= maxEmailsPerHour) {
      console.warn(JSON.stringify({ event: 'email_rate_limited' }))
      return false
    }
    try {
      await store.commit([
        { ...hourKey, version: hourRow?.version ?? 0, value: { count: hourCount + 1 }, ttl: hourTtl },
        { ...dayKey, version: dayRow?.version ?? 0, value: { count: dayCount + 1 }, ttl: dayTtl },
        {
          ...monthKey,
          version: monthRow?.version ?? 0,
          value: { count: monthCount + 1 },
          ttl: monthTtl,
        },
      ])
      return true
    } catch (e) {
      if (e instanceof Problem && e.status === 409) continue
      console.warn(JSON.stringify({ event: 'email_rate_reserve_failed' }))
      return false
    }
  }
  console.warn(JSON.stringify({ event: 'email_rate_limited' }))
  return false
}

export const hashEmail = (email: string) =>
  createHash('sha256').update(email.trim().toLowerCase()).digest('hex')

export const userTopicName = (sub: string) =>
  topicPrefix + createHash('sha256').update(sub).digest('hex').slice(0, 24)

export function isUserTopicArn(arn: string | undefined, sub: string) {
  if (!arn) return false
  const parts = arn.split(':')
  const region = process.env.AWS_REGION
  return (
    parts.length === 6 &&
    parts[0] === 'arn' &&
    parts[1] === 'aws' &&
    parts[2] === 'sns' &&
    (!region || parts[3] === region) &&
    /^\d{12}$/.test(parts[4]) &&
    parts[5] === userTopicName(sub)
  )
}

export function emailFeatureEnabled() {
  return process.env.APP_MODE === 'aws' && process.env.ENABLE_EMAIL === 'true'
}

export function emailAllowedForUser(sub: string) {
  if (!emailFeatureEnabled()) return false
  const restricted = process.env.TEST_RECIPIENT_SUB?.trim()
  return !restricted || restricted === sub
}

export class SNS implements EmailProvider {
  constructor(private client = new SNSClient({ maxAttempts: 1 })) {}
  async createTopic(name: string) {
    const res = await this.client.send(new CreateTopicCommand({ Name: name }))
    if (!res.TopicArn) throw new Problem(503, 'Email notification topic could not be prepared.')
    return res.TopicArn
  }
  async listSubscriptions(topicArn: string) {
    const entries: SubscriptionEntry[] = []
    let nextToken: string | undefined
    for (let page = 0; page < 5; page++) {
      const res = await this.client.send(
        new ListSubscriptionsByTopicCommand({ TopicArn: topicArn, NextToken: nextToken }),
      )
      for (const s of res.Subscriptions ?? []) {
        if (s.SubscriptionArn && s.Protocol)
          entries.push({
            subscriptionArn: s.SubscriptionArn,
            protocol: s.Protocol,
            endpoint: (s.Endpoint || '').trim().toLowerCase(),
          })
      }
      nextToken = res.NextToken
      if (!nextToken) break
    }
    return entries
  }
  async subscribeEmail(topicArn: string, email: string) {
    await this.client.send(
      new SubscribeCommand({
        TopicArn: topicArn,
        Protocol: 'email',
        Endpoint: email.trim().toLowerCase(),
      }),
    )
  }
  async unsubscribe(subscriptionArn: string) {
    await this.client.send(new UnsubscribeCommand({ SubscriptionArn: subscriptionArn }))
  }
  async publish(topicArn: string, subject: string, message: string) {
    await this.client.send(new PublishCommand({ TopicArn: topicArn, Subject: subject, Message: message }))
  }
}

function isConfirmed(sub: SubscriptionEntry) {
  return (
    sub.subscriptionArn !== 'PendingConfirmation' &&
    sub.subscriptionArn !== 'Deleted' &&
    sub.subscriptionArn.startsWith('arn:aws:sns:')
  )
}

export function formatAlertEmail(alert: Alert, webOrigin = process.env.WEB_ORIGIN) {
  const origin = (webOrigin || 'https://wintergrid.amplify.app').replace(/\/$/, '')
  const safePath = alert.to === '/app/alerts' || alert.to.startsWith('/app/watch') ? alert.to : '/app/alerts'
  const sep = alert.title.indexOf(' · ')
  const journey = sep >= 0 ? alert.title.slice(0, sep) : alert.title
  const reason = sep >= 0 ? alert.title.slice(sep + 3) : 'Forecast update'
  const cleanSubject = ('WinterGrid Alert: ' + journey + ' - ' + reason)
    .replaceAll('·', '-')
    .replaceAll('–', '-')
    .replaceAll('—', '-')
    .replaceAll('→', '->')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 99)
  const timestamp = localDate(Date.parse(alert.at)) + ' ' + hm(alert.at) + ' IST'
  const extraDetails = (alert.details ?? []).filter((d) => d && d !== reason)
  const lines = [
    'WinterGrid JourneyWatch Alert',
    '',
    'Journey: ' + journey,
    'Reason: ' + reason,
    ...(extraDetails.length ? ['Details:', ...extraDetails.map((d) => '- ' + d)] : []),
    'Time: ' + timestamp,
    '',
    'Review this journey: ' + origin + safePath,
    'View all alerts: ' + origin + '/app/alerts',
    '',
    'To stop these emails, disable email notifications in Profile & Settings or use the unsubscribe link below.',
  ]
  return { subject: cleanSubject, message: lines.join('\n') }
}

/**
 * Enables private per-user email notifications using the user's Cognito-verified
 * email. Never trusts a user-supplied address and never shares a topic.
 */
export async function enableEmailAlerts(
  sub: string,
  email: string,
  verified: boolean,
  now: number,
  current: Profile,
  provider: EmailProvider = new SNS(),
): Promise<Partial<Profile>> {
  check(emailFeatureEnabled(), 400, 'Email alerts are not enabled on this server yet.')
  check(emailAllowedForUser(sub), 403, 'Email alerts are currently limited to approved test accounts.')
  check(verified, 400, 'Verify your account email address before enabling email alerts.')
  const normalized = email.trim().toLowerCase()
  const digest = hashEmail(normalized)
  const topicArn = isUserTopicArn(current.emailTopicArn, sub)
    ? current.emailTopicArn!
    : await provider.createTopic(userTopicName(sub))
  if (!isUserTopicArn(topicArn, sub))
    throw new Problem(503, 'Private notification topic verification failed.')

  const subs = await provider.listSubscriptions(topicArn)
  // Defense in depth: remove any unexpected or stale endpoint on this private topic.
  for (const s of subs) {
    if (isConfirmed(s) && (s.protocol !== 'email' || s.endpoint !== normalized)) {
      await provider.unsubscribe(s.subscriptionArn)
    }
  }
  const matching = subs.filter((s) => s.protocol === 'email' && s.endpoint === normalized)
  if (matching.some(isConfirmed)) {
    return {
      emailOptIn: true,
      emailTopicArn: topicArn,
      emailHash: digest,
      emailStatus: 'CONFIRMED',
      emailLastSyncedAt: now,
      emailConfirmSentAt: undefined,
    }
  }
  const alreadyPending = matching.some((s) => s.subscriptionArn === 'PendingConfirmation')
  const cooldownActive =
    alreadyPending &&
    current.emailHash === digest &&
    current.emailConfirmSentAt != null &&
    now - current.emailConfirmSentAt < confirmationCooldownMs
  if (!cooldownActive) {
    await provider.subscribeEmail(topicArn, normalized)
    return {
      emailOptIn: true,
      emailTopicArn: topicArn,
      emailHash: digest,
      emailStatus: 'PENDING_CONFIRMATION',
      emailConfirmSentAt: now,
      emailLastSyncedAt: now,
    }
  }
  return {
    emailOptIn: true,
    emailTopicArn: topicArn,
    emailHash: digest,
    emailStatus: 'PENDING_CONFIRMATION',
    emailConfirmSentAt: current.emailConfirmSentAt,
    emailLastSyncedAt: now,
  }
}

export async function disableEmailAlerts(
  sub: string,
  current: Profile,
  provider: EmailProvider = new SNS(),
): Promise<Partial<Profile>> {
  if (emailFeatureEnabled() && isUserTopicArn(current.emailTopicArn, sub)) {
    try {
      const subs = await provider.listSubscriptions(current.emailTopicArn!)
      for (const s of subs) {
        if (isConfirmed(s)) await provider.unsubscribe(s.subscriptionArn)
      }
    } catch {
      console.warn(JSON.stringify({ event: 'email_unsubscribe_deferred' }))
    }
  }
  return {
    emailOptIn: false,
    emailStatus: 'OFF',
    emailConfirmSentAt: undefined,
  }
}

/**
 * Syncs pending/confirmed SNS email status against the user's private topic so
 * confirming or unsubscribing via email updates Profile & Settings automatically.
 */
export async function syncEmailSubscription(
  sub: string,
  current: Profile,
  now: number,
  provider: EmailProvider = new SNS(),
): Promise<Partial<Profile> | null> {
  if (!emailFeatureEnabled() || !current.emailOptIn || !isUserTopicArn(current.emailTopicArn, sub))
    return null
  const needImmediate = current.emailStatus !== 'CONFIRMED'
  if (
    !needImmediate &&
    current.emailLastSyncedAt != null &&
    now - current.emailLastSyncedAt < syncIntervalMs
  )
    return null
  let subs: SubscriptionEntry[]
  try {
    subs = await provider.listSubscriptions(current.emailTopicArn!)
  } catch {
    return null
  }
  const confirmedEmail = subs.filter((s) => s.protocol === 'email' && isConfirmed(s))
  const otherConfirmed = subs.filter((s) => s.protocol !== 'email' && isConfirmed(s))
  const pendingEmail = subs.filter(
    (s) => s.protocol === 'email' && s.subscriptionArn === 'PendingConfirmation',
  )
  let nextStatus: EmailStatus = current.emailStatus ?? 'PENDING_CONFIRMATION'
  let nextOptIn: boolean = current.emailOptIn
  if (otherConfirmed.length > 0 || confirmedEmail.length > 1) {
    nextStatus = 'FAILED'
  } else if (confirmedEmail.length === 1) {
    nextStatus = 'CONFIRMED'
  } else if (pendingEmail.length > 0) {
    nextStatus = 'PENDING_CONFIRMATION'
  } else {
    nextStatus = 'UNSUBSCRIBED'
    nextOptIn = false
  }
  return {
    emailOptIn: nextOptIn,
    emailStatus: nextStatus,
    emailLastSyncedAt: now,
    ...(nextStatus === 'CONFIRMED' ? { emailConfirmSentAt: undefined } : {}),
  }
}

// Publish acknowledgement is an attempt, never proof of inbox delivery.
export async function notify(
  changes: Change[],
  provider: EmailProvider = new SNS(),
  now = Date.now(),
) {
  if (!emailFeatureEnabled()) return
  await Promise.allSettled(
    changes
      .filter((c) => c.sk.startsWith('ALERT#'))
      .map(async (c) => {
        const sub = c.pk.slice(5)
        if (!emailAllowedForUser(sub)) return
        const profileRow = await store.get<Profile>(profileKey(sub))
        const profile = profileRow?.value
        if (!profileRow || !profile) return
        if (profile.alerts === false || !profile.emailOptIn) return
        const topicArn = profile.emailTopicArn
        if (!isUserTopicArn(topicArn, sub)) return

        const row = await store.get<Alert>(c)
        if (!row || row.value.delivery !== 'IN_APP') return

        // Verify strictly one confirmed email subscription and zero other protocols before sending.
        let subs: SubscriptionEntry[]
        try {
          subs = await provider.listSubscriptions(topicArn!)
        } catch {
          console.warn(JSON.stringify({ event: 'email_subscription_check_failed' }))
          return
        }
        const confirmed = subs.filter(isConfirmed)
        const pending = subs.filter(
          (s) => s.protocol === 'email' && s.subscriptionArn === 'PendingConfirmation',
        )
        if (confirmed.length === 0) {
          if (pending.length === 0) console.info(JSON.stringify({ event: 'email_unsubscribed' }))
          return
        }
        if (confirmed.length !== 1 || confirmed[0].protocol !== 'email') {
          console.warn(JSON.stringify({ event: 'email_topic_mismatch' }))
          try {
            await store.commit([{ ...row, value: { ...row.value, delivery: 'FAILED' } }])
          } catch {
            // Leave existing alert intact on conflict.
          }
          return
        }

        // Enforce the 10-email hourly cap atomically in Plans before publishing
        // (keeps Refresh read-only on Directory and leaves IN_APP intact if skipped).
        if (!(await reserveEmailSlot(sub, now))) return

        // Atomic IN_APP -> QUEUED transition guarantees at-most-once publish per alert.
        try {
          await store.commit([{ ...row, value: { ...row.value, delivery: 'QUEUED' } }])
        } catch {
          return
        }

        let delivery: Alert['delivery'] = 'ATTEMPTED'
        try {
          const { subject, message } = formatAlertEmail(row.value)
          await provider.publish(topicArn!, subject, message)
        } catch {
          delivery = 'FAILED'
          console.warn(JSON.stringify({ event: 'email_delivery_failed' }))
        }

        try {
          await store.commit([
            { ...row, version: row.version + 1, value: { ...row.value, delivery } },
          ])
        } catch {
          // Alert remains persisted in Notices; avoid failing the caller.
        }
      }),
  )
}
