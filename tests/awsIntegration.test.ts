import { expect, it, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseDocument } from 'yaml'
import {
  getCognitoDisplayName,
  getCognitoVerifiedEmail,
  provisionUser,
  subject,
  updateCognitoDisplayName,
} from '../backend/aws/cognitoAuth'
import { transaction } from '../backend/aws/dynamoDatabase'
import { handler } from '../backend/apiRoutes'
import { handler as refresh } from '../backend/aws/scheduledRefresh'
import {
  defaultDailyEmailLimit,
  defaultMonthlyEmailLimit,
  disableEmailAlerts,
  emailRateKey,
  enableEmailAlerts,
  formatAlertEmail,
  globalEmailLimits,
  globalEmailRateKeys,
  isUserTopicArn,
  maxEmailsPerHour,
  notify,
  reserveEmailSlot,
  syncEmailSubscription,
  userTopicName,
  type EmailProvider,
  type SubscriptionEntry,
} from '../backend/aws/snsNotifications'
import { personalProfile, syncOwnProfile, updateProfile } from '../backend/services/accounts'
import { alert } from '../backend/services/savedPlansAndAlerts'
import { store, Memory, setStore, profileKey } from '../backend/database/dataStore'
import type { Profile } from '../shared/dataModels'
type Event = Parameters<typeof subject>[0]
const mockProvider = (initial: SubscriptionEntry[] = []): EmailProvider & {
  subs: SubscriptionEntry[]
  published: { topicArn: string; subject: string; message: string }[]
  createTopic: ReturnType<typeof vi.fn>
  listSubscriptions: ReturnType<typeof vi.fn>
  subscribeEmail: ReturnType<typeof vi.fn>
  unsubscribe: ReturnType<typeof vi.fn>
  publish: ReturnType<typeof vi.fn>
} => {
  const state = {
    subs: [...initial],
    published: [] as { topicArn: string; subject: string; message: string }[],
  }
  return {
    get subs() {
      return state.subs
    },
    get published() {
      return state.published
    },
    createTopic: vi.fn(async (name: string) => `arn:aws:sns:ap-southeast-2:123456789012:${name}`),
    listSubscriptions: vi.fn(async () => [...state.subs]),
    subscribeEmail: vi.fn(async (_topicArn: string, email: string) => {
      state.subs.push({
        subscriptionArn: 'PendingConfirmation',
        protocol: 'email',
        endpoint: email.toLowerCase(),
      })
    }),
    unsubscribe: vi.fn(async (arn: string) => {
      state.subs = state.subs.filter((s) => s.subscriptionArn !== arn)
    }),
    publish: vi.fn(async (topicArn: string, subject: string, message: string) => {
      state.published.push({ topicArn, subject, message })
    }),
  }
}
afterEach(() => vi.unstubAllEnvs())
it('checks issuer, scope, client and token use after gateway validation', async () => {
  vi.stubEnv('ISSUER', 'test').stubEnv('CLIENT_ID', 'client')
  const claims = {
    token_use: 'access',
    sub: 'abc',
    iss: 'test',
    client_id: 'client',
    scope: 'aws.cognito.signin.user.admin',
  }
  const event = (overrides: Partial<typeof claims>) =>
    ({
      requestContext: { authorizer: { jwt: { claims: { ...claims, ...overrides } } } },
    }) as unknown as Event
  expect(subject(event({}))).toBe('abc')
  for (const x of [{ iss: 'wrong' }, { scope: 'none' }, { client_id: 'other' }, { token_use: 'id' }])
    expect(() => subject(event(x))).toThrow()
  await expect(handler(event({}))).rejects.toThrow('Invalid deployed')
  await expect(refresh()).rejects.toThrow('disabled')
})
it('fetches verified email directly from Cognito using the user access token', async () => {
  vi.stubEnv('ISSUER', 'https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_pool')
  const send = vi.fn(async () =>
    new Response(
      JSON.stringify({
        UserAttributes: [
          { Name: 'email', Value: 'Traveller@Example.com' },
          { Name: 'email_verified', Value: 'true' },
        ],
      }),
      { status: 200 },
    ),
  )
  const result = await getCognitoVerifiedEmail('tok', send)
  expect(result).toEqual({ email: 'traveller@example.com', verified: true })
  expect(send).toHaveBeenCalledOnce()
  await expect(getCognitoVerifiedEmail(undefined, send)).rejects.toThrow(/Sign in again/)
})
it('hydrates display name from Cognito on first provision without overwriting personalized names', async () => {
  vi.stubEnv('ISSUER', 'https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_pool')
  const db = new Memory()
  setStore(db)
  const sub = 'name-user-1'
  const send = vi.fn(async () =>
    new Response(
      JSON.stringify({ UserAttributes: [{ Name: 'name', Value: '  Meera Nair  ' }] }),
      { status: 200 },
    ),
  )
  expect(await getCognitoDisplayName('tok', send)).toBe('Meera Nair')
  await provisionUser(sub, 'tok', send)
  expect((await db.get<Profile>(profileKey(sub)))?.value.name).toBe('Meera Nair')

  vi.stubGlobal('fetch', send)
  try {
    // Personalized name is never overwritten by subsequent provision or /me sync.
    const ctx = { user: { sub, name: 'Meera Nair', role: 'GENERAL_USER' as const }, mode: 'aws' as const, now: 1000, accessToken: 'tok' }
    const renamed = await updateProfile(ctx, { name: 'Meera N.' })
    expect(renamed.name).toBe('Meera N.')
    await provisionUser(sub, 'tok', send)
    expect((await db.get<Profile>(profileKey(sub)))?.value.name).toBe('Meera N.')
    const synced = await syncOwnProfile(ctx, (await db.get<Profile>(profileKey(sub)))!.value)
    expect(synced.name).toBe('Meera N.')

    // Existing default placeholder profile hydrates cleanly from Cognito when available.
    const defSub = 'name-user-2'
    await db.commit([{ ...profileKey(defSub), version: 0, value: { sub: defSub, name: 'WinterGrid member', role: 'GENERAL_USER' } }])
    const hydrated = await syncOwnProfile(
      { user: { sub: defSub, name: 'WinterGrid member', role: 'GENERAL_USER' }, mode: 'aws', now: 1000, accessToken: 'tok' },
      (await db.get<Profile>(profileKey(defSub)))!.value,
    )
    expect(hydrated.name).toBe('Meera Nair')
  } finally {
    vi.unstubAllGlobals()
  }

  // UpdateUserAttributes fails gracefully without throwing.
  const failing = vi.fn(async () => new Response('err', { status: 503 }))
  expect(await updateCognitoDisplayName('tok', 'Meera N.', failing)).toBe(false)
})
it('uses optimistic conditional writes and sparse due index', () => {
  vi.stubEnv('PLANS_TABLE', 'Plans')
  const key = { table: 'Plans' as const, pk: 'USER#1', sk: 'PLAN#2' }
  const changes = transaction([
    { ...key, value: {}, version: 0, due: 1 },
    { ...key, sk: 'PLAN#3', value: {}, version: 1 },
  ])
  expect(changes.TransactItems![0].Put).toMatchObject({
    ConditionExpression: 'attribute_not_exists(pk)',
    Item: { dueKey: 'DUE', due: 1 },
  })
  expect(changes.TransactItems![1].Put).toMatchObject({
    ConditionExpression: '#v = :v',
    Item: { version: 2 },
  })
})
it('checks stack shape, disabled optional services, and private per-user SNS policies', () => {
  const file = readFileSync('backend/aws/template.yaml', 'utf8')
  expect(parseDocument(file).errors).toHaveLength(0)
  expect(file.match(/Type: AWS::DynamoDB::Table/g)).toHaveLength(4)
  expect(file.match(/Type: AWS::Serverless::Function/g)).toHaveLength(2)
  expect(file.match(/Default: 'false'/g)).toHaveLength(2)
  expect(file).not.toContain('TestTopic:')
  expect(file).not.toContain('TEST_TOPIC_ARN')
  expect(file).toContain('wintergrid-user-*')
  expect(file).toContain('EMAIL_DAILY_LIMIT')
  expect(file).toContain('EMAIL_MONTHLY_LIMIT')
  expect(file).toContain('Default: 100')
  expect(file).toContain('Default: 900')
  expect(file).toContain('sns:CreateTopic')
  expect(file).toContain('sns:Subscribe')
  expect(file).toContain('sns:Unsubscribe')
  expect(file).toContain('sns:ListSubscriptionsByTopic')
  expect(file).toContain('MaximumRetryAttempts: 0')
  expect(file).toContain('MaximumEventAgeInSeconds: 300')
  expect(file).toContain('aws:SourceAccount: !Ref AWS::AccountId')
  expect(file).toContain('Action: lambda:InvokeFunction')
})
it('manages private per-user SNS consent, isolation, formatting, deduplication, rate caps and failure recovery', async () => {
  const db = new Memory()
  setStore(db)
  const sub = 'user-a'
  const topicArn = `arn:aws:sns:ap-southeast-2:123456789012:${userTopicName(sub)}`
  const otherTopicArn = `arn:aws:sns:ap-southeast-2:123456789012:${userTopicName('user-b')}`
  expect(isUserTopicArn(topicArn, sub)).toBe(true)
  expect(isUserTopicArn(otherTopicArn, sub)).toBe(false)
  expect(isUserTopicArn('arn:aws:sns:ap-southeast-2:123456789012:shared-topic', sub)).toBe(false)

  const baseProfile: Profile = { sub, name: 'Test User', role: 'GENERAL_USER' }
  const provider = mockProvider([
    {
      subscriptionArn: 'arn:aws:sns:ap-southeast-2:123456789012:foreign-sub',
      protocol: 'email',
      endpoint: 'other@example.com',
    },
  ])
  const item = alert(sub, 'plan1-2', 'Morning Walk · Visibility 1200 → 400 m', '/app/watch#plan1', 0)
  await store.commit([{ ...profileKey(sub), value: baseProfile }, item])

  // Disabled by default: sends nothing.
  await notify([item], provider, 1000)
  expect(provider.publish).not.toHaveBeenCalled()

  vi.stubEnv('ENABLE_EMAIL', 'true')
    .stubEnv('APP_MODE', 'aws')
    .stubEnv('AWS_REGION', 'ap-southeast-2')
    .stubEnv('WEB_ORIGIN', 'https://wintergrid.amplify.app')
    .stubEnv('TEST_RECIPIENT_SUB', sub)

  // Unverified email is rejected.
  await expect(
    enableEmailAlerts(sub, 'user@example.com', false, 1000, baseProfile, provider),
  ).rejects.toThrow(/Verify your account email/)

  // Other users are blocked while TEST_RECIPIENT_SUB restricts rollout.
  await expect(
    enableEmailAlerts('user-b', 'b@example.com', true, 1000, { ...baseProfile, sub: 'user-b' }, provider),
  ).rejects.toThrow(/approved test accounts/)

  // Enabling strips foreign endpoints and enters PENDING_CONFIRMATION without double-subscribing.
  const pendingPatch = await enableEmailAlerts(
    sub,
    'user@example.com',
    true,
    1000,
    baseProfile,
    provider,
  )
  expect(provider.unsubscribe).toHaveBeenCalledWith(
    'arn:aws:sns:ap-southeast-2:123456789012:foreign-sub',
  )
  expect(pendingPatch).toMatchObject({
    emailOptIn: true,
    emailStatus: 'PENDING_CONFIRMATION',
    emailTopicArn: topicArn,
  })
  expect(personalProfile({ ...baseProfile, ...pendingPatch })).not.toHaveProperty('emailTopicArn')
  expect(personalProfile({ ...baseProfile, ...pendingPatch })).not.toHaveProperty('emailHash')

  // Repeat save within 10-min cooldown does not send duplicate confirmation.
  const callsBefore = provider.subscribeEmail.mock.calls.length
  await enableEmailAlerts(
    sub,
    'user@example.com',
    true,
    2000,
    { ...baseProfile, ...pendingPatch },
    provider,
  )
  expect(provider.subscribeEmail).toHaveBeenCalledTimes(callsBefore)

  // Pending subscription receives no alerts and stays PENDING_CONFIRMATION.
  const row0 = (await store.get<Profile>(profileKey(sub)))!
  await store.commit([{ ...row0, value: { ...baseProfile, ...pendingPatch } }])
  await notify([item], provider, 3000)
  expect(provider.publish).not.toHaveBeenCalled()
  expect((await store.get<Profile>(profileKey(sub)))?.value).toMatchObject({
    emailOptIn: true,
    emailStatus: 'PENDING_CONFIRMATION',
  })

  // After user confirms subscription, sync flips status to CONFIRMED.
  provider.subs.length = 0
  provider.subs.push({
    subscriptionArn: 'arn:aws:sns:ap-southeast-2:123456789012:confirmed-sub',
    protocol: 'email',
    endpoint: 'user@example.com',
  })
  const synced = await syncEmailSubscription(sub, { ...baseProfile, ...pendingPatch }, 4000, provider)
  expect(synced).toMatchObject({ emailOptIn: true, emailStatus: 'CONFIRMED' })

  // Notify publishes once with ASCII subject, journey, reason, IST timestamp and link.
  await notify([item], provider, 5000)
  await notify([item], provider, 6000)
  expect(provider.publish).toHaveBeenCalledTimes(1)
  const sent = provider.published[0]
  expect(sent.topicArn).toBe(topicArn)
  expect(sent.subject).toBe('WinterGrid Alert: Morning Walk - Visibility 1200 -> 400 m')
  expect(sent.subject.length).toBeLessThanOrEqual(99)
  expect(sent.message).toContain('Journey: Morning Walk')
  expect(sent.message).toContain('Reason: Visibility 1200 → 400 m')
  expect(sent.message).toContain('IST')
  expect(sent.message).toContain('https://wintergrid.amplify.app/app/watch#plan1')
  expect((await store.get(item))?.value).toMatchObject({ delivery: 'ATTEMPTED' })

  // Delivery failure records FAILED while preserving the in-app alert.
  const failItem = alert(sub, 'plan1-3', 'Morning Walk · Rain forecast', '/app/watch#plan1', 7000)
  await store.commit([failItem])
  provider.publish.mockRejectedValueOnce(Error('sns outage'))
  await notify([failItem], provider, 7000)
  expect((await store.get(failItem))?.value).toMatchObject({
    delivery: 'FAILED',
    title: 'Morning Walk · Rain forecast',
  })

  // Unsubscribed topic sends nothing without writing Directory from Refresh;
  // GET /me sync (Api) persists UNSUBSCRIBED cleanly.
  provider.subs.length = 0
  const unsubItem = alert(sub, 'plan1-4', 'Morning Walk · Wind shift', '/app/watch#plan1', 8000)
  await store.commit([unsubItem])
  await notify([unsubItem], provider, 8000)
  expect((await store.get(unsubItem))?.value).toMatchObject({ delivery: 'IN_APP' })
  const unsubSync = await syncEmailSubscription(sub, { ...baseProfile, ...pendingPatch }, 9000, provider)
  expect(unsubSync).toMatchObject({ emailOptIn: false, emailStatus: 'UNSUBSCRIBED' })

  // Disable unsubscribes confirmed endpoints and sets OFF.
  provider.subs.push({
    subscriptionArn: 'arn:aws:sns:ap-southeast-2:123456789012:confirmed-sub-2',
    protocol: 'email',
    endpoint: 'user@example.com',
  })
  const disabled = await disableEmailAlerts(sub, { ...baseProfile, ...pendingPatch }, provider)
  expect(disabled).toEqual({ emailOptIn: false, emailStatus: 'OFF', emailConfirmSentAt: undefined })
  expect(provider.subs).toHaveLength(0)

  // Format check sanitizes disallowed link paths back to /app/alerts.
  const sanitized = formatAlertEmail(
    { id: 'x', title: 'Test', at: new Date(0).toISOString(), read: false, to: 'https://evil.test', delivery: 'IN_APP' },
    'https://wintergrid.amplify.app/',
  )
  expect(sanitized.message).toContain('https://wintergrid.amplify.app/app/alerts')
  expect(sanitized.message).not.toContain('evil.test')
})
it('blocks email publishing when a topic has unexpected extra subscriptions or hits the hourly cap', async () => {
  const db = new Memory()
  setStore(db)
  vi.stubEnv('ENABLE_EMAIL', 'true')
    .stubEnv('APP_MODE', 'aws')
    .stubEnv('AWS_REGION', 'ap-southeast-2')
  const sub = 'user-c'
  const topicArn = `arn:aws:sns:ap-southeast-2:123456789012:${userTopicName(sub)}`
  const prof: Profile = {
    sub,
    name: 'Cap Test',
    role: 'GENERAL_USER',
    emailOptIn: true,
    emailStatus: 'CONFIRMED',
    emailTopicArn: topicArn,
  }
  const mismatchItem = alert(sub, 'p-1', 'Walk · Fog', '/app/watch#p', 1000)
  await store.commit([{ ...profileKey(sub), value: prof }, mismatchItem])
  const badProvider = mockProvider([
    { subscriptionArn: 'arn:aws:sns:ap-southeast-2:123456789012:s1', protocol: 'email', endpoint: 'a@example.com' },
    { subscriptionArn: 'arn:aws:sns:ap-southeast-2:123456789012:s2', protocol: 'email', endpoint: 'b@example.com' },
  ])
  await notify([mismatchItem], badProvider, 1000)
  expect(badProvider.publish).not.toHaveBeenCalled()
  expect((await store.get(mismatchItem))?.value).toMatchObject({ delivery: 'FAILED' })

  // Concurrent burst across 15 alerts enforces the 10-email hourly cap atomically in Plans
  // while keeping Directory strictly read-only and never entering ByDue.
  const origCommit = db.commit.bind(db)
  const commitSpy = vi.spyOn(db, 'commit').mockImplementation(async (items) => {
    if (items.some((i) => i.table === 'Directory')) throw Error('AccessDeniedException: Directory')
    return origCommit(items)
  })
  const baseTime = 1_800_000_000_000
  const burstAlerts = Array.from({ length: 15 }, (_, i) =>
    alert(sub, 'burst-' + i, 'Walk · Fog ' + i, '/app/watch#p', baseTime),
  )
  await origCommit(burstAlerts)
  const okProvider = mockProvider([
    { subscriptionArn: 'arn:aws:sns:ap-southeast-2:123456789012:s1', protocol: 'email', endpoint: 'a@example.com' },
  ])
  await Promise.all(burstAlerts.map((a) => notify([a], okProvider, baseTime)))
  expect(okProvider.publish).toHaveBeenCalledTimes(maxEmailsPerHour)
  const burstRows = await Promise.all(burstAlerts.map((a) => store.get<{ delivery: string }>(a)))
  expect(burstRows.filter((r) => r?.value.delivery === 'ATTEMPTED')).toHaveLength(maxEmailsPerHour)
  expect(burstRows.filter((r) => r?.value.delivery === 'IN_APP')).toHaveLength(5)
  const rateRow = db.rows.get(['Plans', emailRateKey(sub, baseTime).pk, emailRateKey(sub, baseTime).sk].join('/')) as
    | { value: { count: number }; due?: number; ttl?: number }
    | undefined
  expect(rateRow?.value.count).toBe(maxEmailsPerHour)
  expect(rateRow?.due).toBeUndefined()
  expect(rateRow?.ttl).toBe((Math.floor(baseTime / 3600_000) + 2) * 3600)
  expect(await db.due(baseTime + 86400_000)).toHaveLength(0)

  // Next hour bucket resets cleanly.
  const nextHourItem = alert(sub, 'next-hr', 'Walk · Visibility', '/app/watch#p', baseTime + 3600_000)
  await origCommit([nextHourItem])
  await notify([nextHourItem], okProvider, baseTime + 3600_000)
  expect(okProvider.publish).toHaveBeenCalledTimes(maxEmailsPerHour + 1)
  expect((await store.get(nextHourItem))?.value).toMatchObject({ delivery: 'ATTEMPTED' })

  // Rate-limit reservation failure skips email safely while preserving the IN_APP alert.
  commitSpy.mockRejectedValueOnce(Error('DynamoDB throttled'))
  expect(await reserveEmailSlot(sub, baseTime + 7200_000)).toBe(false)
  commitSpy.mockRejectedValueOnce(Error('DynamoDB throttled'))
  const failReserveItem = alert(sub, 'fail-res', 'Walk · Rain', '/app/watch#p', baseTime + 7200_000)
  await origCommit([failReserveItem])
  await notify([failReserveItem], okProvider, baseTime + 7200_000)
  expect(okProvider.publish).toHaveBeenCalledTimes(maxEmailsPerHour + 1)
  expect((await store.get(failReserveItem))?.value).toMatchObject({ delivery: 'IN_APP' })
})

it('enforces configurable atomic global daily and monthly email caps across concurrent users without leaking slots', async () => {
  const db = new Memory()
  setStore(db)
  vi.stubEnv('ENABLE_EMAIL', 'true')
    .stubEnv('APP_MODE', 'aws')
    .stubEnv('AWS_REGION', 'ap-southeast-2')

  // Verify defaults and configurable parsing (including 0 as emergency stop and invalid fallback).
  expect(globalEmailLimits()).toEqual({
    daily: defaultDailyEmailLimit,
    monthly: defaultMonthlyEmailLimit,
  })
  vi.stubEnv('EMAIL_DAILY_LIMIT', 'bad').stubEnv('EMAIL_MONTHLY_LIMIT', '-1')
  expect(globalEmailLimits()).toEqual({ daily: 100, monthly: 900 })
  vi.stubEnv('EMAIL_DAILY_LIMIT', '3').stubEnv('EMAIL_MONTHLY_LIMIT', '4')
  expect(globalEmailLimits()).toEqual({ daily: 3, monthly: 4 })

  const now = Date.UTC(2026, 11, 19, 10, 0, 0)
  const { dayKey, monthKey } = globalEmailRateKeys(now)
  // 6 different users race concurrently on the global daily cap of 3.
  const subs = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6']
  const alerts = subs.map((s) => alert(s, 'a-' + s, 'Walk · Fog', '/app/watch#p', now))
  await store.commit([
    ...subs.map((s) => ({
      ...profileKey(s),
      value: {
        sub: s,
        name: s,
        role: 'GENERAL_USER' as const,
        emailOptIn: true,
        emailStatus: 'CONFIRMED' as const,
        emailTopicArn: `arn:aws:sns:ap-southeast-2:123456789012:${userTopicName(s)}`,
      },
    })),
    ...alerts,
  ])
  const okProvider = mockProvider([
    { subscriptionArn: 'arn:aws:sns:ap-southeast-2:123456789012:s1', protocol: 'email', endpoint: 'u@example.com' },
  ])
  await Promise.all(alerts.map((a) => notify([a], okProvider, now)))
  expect(okProvider.publish).toHaveBeenCalledTimes(3)
  const day1Rows = await Promise.all(alerts.map((a) => store.get<{ delivery: string }>(a)))
  expect(day1Rows.filter((r) => r?.value.delivery === 'ATTEMPTED')).toHaveLength(3)
  expect(day1Rows.filter((r) => r?.value.delivery === 'IN_APP')).toHaveLength(3)

  // Daily and monthly records exist in Plans with TTL and without due/dueKey.
  const dRow = db.rows.get(['Plans', dayKey.pk, dayKey.sk].join('/')) as
    | { value: { count: number }; due?: number; ttl?: number }
    | undefined
  const mRow = db.rows.get(['Plans', monthKey.pk, monthKey.sk].join('/')) as
    | { value: { count: number }; due?: number; ttl?: number }
    | undefined
  expect(dRow?.value.count).toBe(3)
  expect(mRow?.value.count).toBe(3)
  expect(dRow?.due).toBeUndefined()
  expect(mRow?.due).toBeUndefined()
  expect(dRow?.ttl).toBe(Math.floor(Date.UTC(2026, 11, 21) / 1000))
  expect(mRow?.ttl).toBe(Math.floor(Date.UTC(2027, 1, 1) / 1000))
  expect(await db.due(now + 86400_000 * 60)).toHaveLength(0)

  // Next day resets the daily cap, so only 1 more email passes before the monthly cap (4) blocks all.
  const nextDay = Date.UTC(2026, 11, 20, 10, 0, 0)
  const nextDayAlerts = ['u1', 'u2'].map((s) => alert(s, 'd2-' + s, 'Walk · Fog', '/app/watch#p', nextDay))
  await store.commit(nextDayAlerts)
  await Promise.all(nextDayAlerts.map((a) => notify([a], okProvider, nextDay)))
  expect(okProvider.publish).toHaveBeenCalledTimes(4)
  // User whose monthly reservation was rejected did NOT leak a per-user hourly slot!
  const rejectedSub = (await store.get<{ delivery: string }>(nextDayAlerts[0]))?.value.delivery === 'IN_APP' ? 'u1' : 'u2'
  expect(await store.get(emailRateKey(rejectedSub, nextDay))).toBeUndefined()

  // Next month resets both daily and monthly caps; setting daily=0 acts as an emergency stop.
  const nextMonth = Date.UTC(2027, 0, 1, 10, 0, 0)
  const nmAlert = alert('u1', 'm2-u1', 'Walk · Rain', '/app/watch#p', nextMonth)
  await store.commit([nmAlert])
  vi.stubEnv('EMAIL_DAILY_LIMIT', '0')
  await notify([nmAlert], okProvider, nextMonth)
  expect(okProvider.publish).toHaveBeenCalledTimes(4)
  expect((await store.get(nmAlert))?.value).toMatchObject({ delivery: 'IN_APP' })

  vi.stubEnv('EMAIL_DAILY_LIMIT', '3')
  await notify([nmAlert], okProvider, nextMonth)
  expect(okProvider.publish).toHaveBeenCalledTimes(5)
  expect((await store.get(nmAlert))?.value).toMatchObject({ delivery: 'ATTEMPTED' })
})
