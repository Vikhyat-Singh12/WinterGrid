import { type Plan, type Profile, iso, minute } from '../../shared/dataModels'
import { profileKey, store, withStore, type Key, type Repository, type Row } from '../database/dataStore'
import { persist, save } from './savedPlansAndAlerts'
import { initialWatch } from './journeyWatch'
import { Problem } from '../httpErrors'

export type DueStatus = 'checked' | 'completed' | 'failed' | 'conflict' | 'ignored'
export type RunSummary = {
  due: number
  checked: number
  completed: number
  failed: number
  conflicts: number
  ignored: number
  stoppedEarly: boolean
}
const lockKey: Key = { table: 'Plans', pk: 'LOCK#JOURNEYWATCH', sk: 'REFRESH' }

export async function withRefreshLock<T>(
  now: number,
  work: () => Promise<T>,
  leaseMs = 210_000,
): Promise<{ locked: true; result: T } | { locked: false }> {
  const existing = await store.get<{ owner: string; until: number }>(lockKey)
  if (existing && existing.value.until > now) return { locked: false }
  const owner = crypto.randomUUID()
  const version = existing?.version ?? 0
  const until = now + leaseMs
  try {
    await store.commit([
      {
        ...lockKey,
        version,
        value: { owner, until },
        ttl: Math.ceil(until / 1000) + 60,
      },
    ])
  } catch (e) {
    if (e instanceof Problem && e.status === 409) return { locked: false }
    throw e
  }
  try {
    return { locked: true, result: await work() }
  } finally {
    try {
      await store.commit([{ ...lockKey, version: version + 1 }])
    } catch (e) {
      if (!(e instanceof Problem && e.status === 409))
        console.warn('JourneyWatch lock release deferred')
    }
  }
}

export async function processDue(
  row: Row<unknown>,
  now: number,
  mode: 'live' | 'aws' | 'demo',
): Promise<DueStatus> {
  if (!row.sk.startsWith('PLAN#') || !row.pk.startsWith('USER#')) return 'ignored'
  // Re-read the base table consistently so stale GSI rows never trigger provider calls.
  const latest = await store.get<Plan>({ table: row.table, pk: row.pk, sk: row.sk })
  if (!latest) return 'ignored'
  if (latest.version !== row.version) return 'conflict'
  const p = latest.value,
    sub = row.pk.slice(5)
  const watch = p.watch ?? initialWatch(p.alerts)
  const user = (await store.get<Profile>(profileKey(sub)))?.value
  if (!user || !p.alerts || watch.state !== 'active' || Date.parse(watch.finish ?? p.start) <= now) {
    try {
      await persist(sub, {
        ...p,
        revision: latest.version + 1,
        alerts: false,
        watch: {
          ...watch,
          state: p.alerts ? 'completed' : watch.state,
          nextCheck: undefined,
          proposal: undefined,
        },
      })
      return p.alerts ? 'completed' : 'ignored'
    } catch (e) {
      if (e instanceof Problem && e.status === 409) return 'conflict'
      throw e
    }
  }
  if (watch.nextCheck && Date.parse(watch.nextCheck) > now) return 'ignored'
  try {
    await save({ user, mode, now }, p, p, true)
    return 'checked'
  } catch (e) {
    if (e instanceof Problem && e.status === 409) return 'conflict'
    const failure = e instanceof Problem ? e.message : 'Could not check this forecast. Retrying later.'
    const nextCheck = iso(Math.min(now + 15 * minute, Date.parse(watch.finish ?? p.start)))
    try {
      await persist(sub, {
        ...p,
        revision: latest.version + 1,
        watch: { ...watch, nextCheck, failure, proposal: undefined },
      })
      return 'failed'
    } catch (err) {
      if (err instanceof Problem && err.status === 409) return 'conflict'
      throw err
    }
  }
}
export async function runDueSummary(
  now: number,
  mode: 'live' | 'aws' | 'demo',
  timeLeft = () => Infinity,
): Promise<RunSummary> {
  const rows = await store.due(now)
  const summary: RunSummary = {
    due: rows.length,
    checked: 0,
    completed: 0,
    failed: 0,
    conflicts: 0,
    ignored: 0,
    stoppedEarly: false,
  }
  for (const row of rows) {
    if (timeLeft() < 30000) {
      summary.stoppedEarly = true
      break
    }
    try {
      const status = await processDue(row, now, mode)
      if (status === 'conflict') summary.conflicts++
      else summary[status]++
    } catch {
      summary.failed++
      console.warn('JourneyWatch check deferred')
    }
  }
  return summary
}
export async function runDue(now: number, mode: 'live' | 'aws' | 'demo', timeLeft = () => Infinity) {
  const summary = await runDueSummary(now, mode, timeLeft)
  return summary.checked + summary.completed + summary.failed
}
export function startLocalScheduler(db: Repository, interval = 60000, clock = Date.now) {
  let running = false
  async function poll() {
    if (running) return
    running = true
    try {
      await withStore(db, () => runDue(clock(), 'live'))
    } catch {
      console.warn('JourneyWatch scheduler will retry on its next tick')
    } finally {
      running = false
    }
  }
  const timer = setInterval(poll, interval)
  timer.unref()
  void poll()
  return () => clearInterval(timer)
}
