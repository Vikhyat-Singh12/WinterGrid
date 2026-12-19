import { it, expect, vi, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { date, clock, places, coords } from '../shared/demoUsersAndPlaces'
import {
  iso,
  ist,
  minute,
  outdoorLabel,
  key,
  type Plan,
  type PlanData,
  type WatchAction,
} from '../shared/dataModels'
import { Memory, profileKey, withStore, store, userKey } from '../backend/database/dataStore'
import { LocalDatabase } from '../backend/database/sqliteDatabase'
import { personal, save } from '../backend/services/savedPlansAndAlerts'
import { compareReadings } from '../backend/services/journeyWatch'
import { startLocalScheduler, runDue } from '../backend/services/monitorScheduler'
import { openMeteo } from '../backend/services/tripAndActivityAnalysis'
import { simulated, trip } from '../backend/demo/simulatedForecasts'

const user = { sub: 'member', name: 'Test', role: 'GENERAL_USER' } as const
const c = { mode: 'demo', now: clock(), user } as const
const outdoor: PlanData = {
  title: 'Walk',
  alerts: true,
  input: {
    location: coords(places[0]),
    activity: outdoorLabel,
    durationMin: 45,
    windowStart: ist(date, '06:00'),
    windowEnd: ist(date, '10:00'),
    desiredStart: ist(date, '07:00'),
  },
}
const command = (p: Plan, action: WatchAction) =>
  personal(c, 'POST', '/plans/' + p.id + '/monitor', { revision: p.revision, action }) as Promise<Plan>
afterEach(() => vi.restoreAllMocks())
it('detects changes by section even if the winning departure is unchanged', () => {
  const old = {
    label: 'Bridge',
    visibility: 550,
    pm25: 20,
    pm10: 30,
    wind: 10,
    precipitation: 5,
    temperature: 10,
  }
  const current = {
    ...old,
    visibility: 400,
    weather: ['Thunderstorm'],
    pm25: 40,
    pm10: 55,
    wind: 30,
    precipitation: 40,
    temperature: 1,
  }
  const [text] = compareReadings([old], [current])
  for (const metric of [
    'Thunderstorm',
    'Bridge',
    'Visibility',
    'PM2.5',
    'PM10',
    'Precipitation',
    'Wind',
    'Temperature',
  ])
    expect(text).toContain(metric)
  expect(compareReadings([current], [current])).toEqual([])
})
it('rejects stale decisions, honours rejection and only changes a time on acceptance', () =>
  withStore(new Memory(), async () => {
    const p = await save(c, outdoor)
    expect(p.watch?.proposal).toBeDefined()
    const rejected = await command(p, 'reject')
    await expect(command(p, 'accept')).rejects.toThrow(/changed/)
    const checked = await save(c, rejected, rejected, true)
    expect(checked.watch?.proposal).toBeUndefined()
    expect(checked.input).toEqual(p.input)
    const another = await save(c, outdoor)
    const accepted = await command(another, 'accept')
    expect(accepted.input).toEqual(another.watch?.proposal?.input)
    expect(accepted.input).not.toEqual(another.input)
  }))
it('persists controls and uses a cooldown in addition to duplicate suppression', () =>
  withStore(new Memory(), async () => {
    const p = await save(c, { ...outdoor, input: trip })
    const paused = await command(p, 'pause')
    expect(await store.due(c.now + 60 * minute)).toHaveLength(0)
    const active = await command(paused, 'resume')
    expect(await store.due(c.now)).toHaveLength(1)
    const stale = await save({ ...c, scenario: 'Disconnected provider' }, active, active, true)
    expect(stale.watch?.changes.join()).toContain('unavailable')
    const next = await save({ ...c, now: c.now + minute }, stale, stale, true)
    expect(await personal(c, 'GET', '/alerts', {})).toHaveLength(1)
    const changed = await save(
      { ...c, scenario: 'No feasible window', now: c.now + 61 * minute },
      next,
      next,
      true,
    )
    const repeated = await save(
      { ...c, scenario: 'No feasible window', now: c.now + 125 * minute },
      changed,
      changed,
      true,
    )
    expect(await personal(c, 'GET', '/alerts', {})).toHaveLength(2)
    expect((await command(repeated, 'disable')).watch?.state).toBe('off')
    expect(await store.due(c.now + 180 * minute)).toHaveLength(0)
  }))
it('checks due SQLite plans after a restart with no HTTP requests and retries outages', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wg-watch-')),
    file = join(dir, 'plans.sqlite')
  let db = new LocalDatabase(file)
  let stop = () => {}
  try {
    await db.commit([{ ...profileKey(user.sub), value: user }])
    const p = await withStore(db, () => save(c, outdoor))
    const k = { table: 'Plans' as const, pk: userKey(user.sub), sk: 'PLAN#' + p.id }
    db.close()
    db = new LocalDatabase(file)
    const now = c.now + 31 * minute
    const mock = vi
      .spyOn(openMeteo, 'grid')
      .mockImplementation(async ([point]) => ({ [key(point)]: simulated(point, 'No feasible window') }))
    stop = startLocalScheduler(db, 10, () => now)
    await vi.waitFor(() => expect(mock).toHaveBeenCalledOnce())
    stop()
    const checked = (await db.get<Plan>(k))!.value
    expect(checked.watch?.lastChecked).toBe(iso(now))
    expect(checked.input).toEqual(p.input)
    expect(await db.list('Notices', k.pk, 'ALERT#')).toHaveLength(1)
    mock.mockRejectedValueOnce(Error('provider offline'))
    await withStore(db, () => runDue(now + 31 * minute, 'live'))
    const failed = (await db.get<Plan>(k))!.value
    expect(failed.watch?.failure).toBeTruthy()
    expect(failed.watch?.lastChecked).toBe(iso(now))
    expect(failed.watch?.nextCheck).toBe(iso(now + 46 * minute))
    await withStore(db, () => runDue(Date.parse(checked.watch!.finish!), 'live'))
    expect((await db.get<Plan>(k))?.value.watch?.state).toBe('completed')
  } finally {
    stop()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
it('proposes only remaining visits when the first leg is underway', () =>
  withStore(new Memory(), async () => {
    const p = await save(c, {
      title: 'Visits',
      alerts: true,
      input: {
        origin: coords(places[0]),
        departure: ist(date, '06:00'),
        flexibilityMin: 0,
        returnToStart: false,
        returnBy: ist(date, '22:00'),
        stops: [places[2], places[3], places[1]].map((p, i) => ({
          location: i === 1 ? { lat: 26.8, lon: 81.15 } : coords(p),
          name: String(i),
          durationMin: 10,
          outdoor: false,
          ...(i === 2 ? { closesAt: ist(date, '07:45') } : {}),
        })),
      },
    })
    const checked = await save({ ...c, now: Date.parse(p.start) + minute }, p, p, true)
    expect(checked.input).toEqual(p.input)
    const proposal = checked.watch?.proposal?.input
    expect(proposal && 'stops' in proposal && proposal.stops.map((s) => s.name)).toEqual(['0', '2', '1'])
  }))

it('rechecks conditions at acceptance and refuses a stale proposal', () =>
  withStore(new Memory(), async () => {
    const plan = await save(c, outdoor)
    await expect(
      personal({ ...c, scenario: 'No feasible window' }, 'POST', '/plans/' + plan.id + '/monitor', {
        action: 'accept',
        revision: plan.revision,
      }),
    ).rejects.toThrow(/forecast or remaining stops changed/)
    expect(((await personal(c, 'GET', '/plans/' + plan.id, {})) as Plan).input).toEqual(plan.input)
  }))
