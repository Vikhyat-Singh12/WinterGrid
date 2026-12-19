import { type Plan, type Profile, iso, minute } from '../../shared/dataModels'
import { profileKey, store, withStore, type Repository, type Row } from '../database/dataStore'
import { persist, save } from './savedPlansAndAlerts'
import { initialWatch } from './journeyWatch'
import { Problem } from '../httpErrors'

export async function processDue(row: Row<unknown>, now: number, mode: 'live' | 'aws' | 'demo') {
  if (!row.sk.startsWith('PLAN#') || !row.pk.startsWith('USER#')) return
  const p = row.value as Plan,
    sub = row.pk.slice(5)
  const user = (await store.get<Profile>(profileKey(sub)))?.value
  const watch = p.watch ?? initialWatch(p.alerts)
  if (!user || !p.alerts || watch.state !== 'active' || Date.parse(watch.finish ?? p.start) <= now) {
    await persist(sub, {
      ...p,
      revision: row.version + 1,
      alerts: false,
      watch: {
        ...watch,
        state: p.alerts ? 'completed' : watch.state,
        nextCheck: undefined,
        proposal: undefined,
      },
    })
    return
  }
  try {
    await save({ user, mode, now }, p, p, true)
  } catch (e) {
    if (e instanceof Problem && e.status === 409) return
    const failure = e instanceof Problem ? e.message : 'Could not check this forecast. Retrying later.'
    const nextCheck = iso(Math.min(now + 15 * minute, Date.parse(watch.finish ?? p.start)))
    await persist(sub, {
      ...p,
      revision: row.version + 1,
      watch: { ...watch, nextCheck, failure, proposal: undefined },
    })
  }
}
export async function runDue(now: number, mode: 'live' | 'aws' | 'demo', timeLeft = () => Infinity) {
  const rows = await store.due(now)
  let checked = 0
  for (const row of rows) {
    if (timeLeft() < 30000) break
    try {
      await processDue(row, now, mode)
      checked++
    } catch {
      console.warn('JourneyWatch check deferred')
    }
  }
  return checked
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
