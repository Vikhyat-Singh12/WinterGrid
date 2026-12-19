import { z } from 'zod'
import {
  iso,
  minute,
  planData,
  monitorAction,
  type Plan,
  type PlanData,
  type Alert,
  type Profile,
  type WatchAction,
  type Monitoring,
} from '../../shared/dataModels'
import { diffPlans } from '../planning/forecastRanking'
import { notify } from '../aws/snsNotifications'
import { store, userKey, profileKey, type Change, type Key } from '../database/dataStore'
import { check, type Context } from '../httpErrors'
import { compareReadings, initialWatch, inspectPlan, nextCheck } from './journeyWatch'

export function alert(sub: string, id: string, title: string, to: string, now: number): Change {
  const value: Alert = { id, title, to, at: iso(now), read: false, delivery: 'IN_APP' }
  return { table: 'Notices', pk: userKey(sub), sk: 'ALERT#' + id, value, version: 0 }
}
// Canonicalize field order after DynamoDB map round trips.
const signature = (input?: PlanData['input']) =>
  input && JSON.stringify(planData.shape.input.parse(input))
const allowed = (v: Plan | Alert) =>
  !('to' in v) || v.to === '/app/plans' || v.to.startsWith('/app/watch')
export const upcoming = (p: PlanData) =>
  'departure' in p.input ? p.input.departure : p.input.desiredStart
export async function persist(sub: string, plan: Plan, changes: Change[] = []) {
  await store.commit([
    {
      table: 'Plans',
      pk: userKey(sub),
      sk: 'PLAN#' + plan.id,
      value: plan,
      version: plan.revision - 1,
      due: plan.watch?.nextCheck ? Date.parse(plan.watch.nextCheck) : undefined,
    },
    ...changes,
  ])
  await notify(changes)
  return plan
}
export async function save(c: Context, p: PlanData, previous?: Plan, refresh = false, accept = false) {
  const id = previous?.id ?? crypto.randomUUID()
  const prior = previous?.watch
  const { r, current, proposal, finish } = await inspectPlan(p.input, c, refresh || accept)
  const watch = initialWatch(p.alerts)
  if (prior?.state === 'paused' && !p.alerts) watch.state = 'paused'
  if (Date.parse(finish) <= c.now) watch.state = 'completed'
  watch.lastChecked = iso(c.now)
  watch.finish = finish
  watch.nextCheck = nextCheck(c.now, finish, watch.state === 'active')
  watch.current = current
  if (refresh) {
    watch.previous = prior?.current
    watch.rejected = prior?.rejected
    watch.changes = compareReadings(prior?.current ?? [], current)
  }
  if (proposal && watch.rejected !== signature(proposal.input) && watch.state !== 'completed')
    watch.proposal = proposal
  const { generatedAt, status, policyVersion, recommendedId } = r
  const plan: Plan = {
    title: p.title,
    input: p.input,
    alerts: watch.state === 'active',
    id,
    revision: (previous?.revision ?? 0) + 1,
    start: iso(Date.parse(upcoming(p))),
    generatedAt,
    status,
    policyVersion,
    recommendedId,
    summary: r.reasons.join(' '),
    watch,
    lastAlert: previous?.lastAlert,
  }
  const changes: Change[] = []
  if (refresh && previous && plan.alerts) {
    if (diffPlans(previous, plan))
      watch.changes.push(
        status === 'OK' ? 'The suggested schedule changed.' : 'Forecast guidance needs review.',
      )
    if (
      watch.changes.length &&
      (!previous.lastAlert ||
        c.now - previous.lastAlert >= Number(process.env.ALERT_COOLDOWN_MIN || 60) * minute)
    ) {
      const profile = await store.get<Profile>(profileKey(c.user.sub))
      if (profile?.value.alerts !== false) {
        plan.lastAlert = c.now
        const item = alert(
          c.user.sub,
          id + '-' + plan.revision,
          p.title + ' · ' + watch.changes[0],
          '/app/watch#' + id,
          c.now,
        )
        changes.push({ ...item, value: { ...(item.value as Alert), details: watch.changes } })
      }
    }
  }
  return persist(c.user.sub, plan, changes)
}
async function control(c: Context, p: Plan, action: WatchAction) {
  const watch: Monitoring = { ...(p.watch ?? initialWatch(p.alerts)) }
  if (action === 'accept' || action === 'reject') {
    check(watch.proposal, 409, 'No proposal to review.')
    if (action === 'accept') {
      const choice = planData.parse({ input: watch.proposal.input, title: p.title, alerts: p.alerts })
      check(
        Date.parse(upcoming(choice)) > c.now ||
          ('stops' in choice.input && Date.parse(p.start) <= c.now),
        409,
        'This suggestion has expired. Refresh first.',
      )
      // Revalidate against the current forecast before applying the reviewed input.
      const updated = await inspectPlan(p.input, c, true)
      check(
        signature(updated.proposal?.input) === signature(watch.proposal.input),
        409,
        'The forecast or remaining stops changed. Refresh first.',
      )
      return save(c, choice, p, false, true)
    }
    watch.rejected = signature(watch.proposal.input)
    delete watch.proposal
  } else {
    const active = action === 'enable' || action === 'resume'
    if (active)
      check(
        Date.parse(watch.finish ?? p.start) > c.now,
        409,
        'This plan has ended. Edit its dates first.',
      )
    if (action === 'pause') check(watch.state === 'active', 409, 'Monitoring is not active.')
    if (action === 'resume') check(watch.state === 'paused', 409, 'Monitoring is not paused.')
    watch.state = active ? 'active' : action === 'pause' ? 'paused' : 'off'
    watch.nextCheck = active ? iso(c.now) : undefined
  }
  return persist(c.user.sub, { ...p, watch, alerts: watch.state === 'active', revision: p.revision + 1 })
}
export async function personal(c: Context, method: string, path: string, body: unknown) {
  const [, kind, id, action] = path.split('/')
  const pk = userKey(c.user.sub)
  check(/^\/(alerts|plans)(\/[\w-]+(\/(refresh|monitor))?)?$/.test(path), 404, 'Not found')
  const alerts = kind === 'alerts',
    table = alerts ? 'Notices' : 'Plans',
    prefix = alerts ? 'ALERT#' : 'PLAN#'
  if (!id) {
    if (method === 'GET')
      return (await store.list<Plan | Alert>(table, pk, prefix)).map((row) => row.value).filter(allowed)
    check(!alerts && method === 'POST', 404, 'Not found')
    return save(c, planData.parse(body))
  }
  const k: Key = { table, pk, sk: prefix + id }
  const row = await store.get<Plan | Alert>(k)
  check(row && allowed(row.value), 404, 'Item not found')
  if (action) check(!alerts && method === 'POST', 404, 'Not found')
  if (method === 'GET') return row.value
  if (alerts) {
    check(method === 'PATCH', 404, 'Not found')
    const value = { ...row.value, ...z.strictObject({ read: z.boolean() }).parse(body) }
    await store.commit([{ ...row, value }])
    return value
  }
  const p = row.value as Plan
  if (method === 'DELETE') {
    await store.commit([{ ...k, version: row.version }])
    return { ok: true }
  }
  if (action === 'refresh') return save(c, p, p, true)
  if (action === 'monitor') {
    const command = monitorAction.parse(body)
    check(command.revision === p.revision, 409, 'Plan changed. Refresh and review again.')
    return control(c, p, command.action)
  }
  check(method === 'PATCH', 404, 'Not found')
  const patch = planData.partial().extend({ revision: z.int() }).parse(body)
  check(patch.revision === p.revision, 409, 'Stale plan. Reload.')
  if (!patch.input && !patch.title && patch.alerts !== undefined)
    return control(c, p, patch.alerts ? 'enable' : 'disable')
  return save(
    c,
    { input: patch.input ?? p.input, title: patch.title ?? p.title, alerts: patch.alerts ?? p.alerts },
    p,
  )
}
