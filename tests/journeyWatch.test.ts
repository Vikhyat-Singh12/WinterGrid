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
import {
  startLocalScheduler,
  runDue,
  runDueSummary,
  processDue,
  withRefreshLock,
} from '../backend/services/monitorScheduler'
import { runScheduledRefresh } from '../backend/aws/scheduledRefresh'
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

it('skips idle refresh writes, prevents overlapping runs, and reclaims expired leases', async () => {
  const db = new Memory()
  const commitSpy = vi.spyOn(db, 'commit')
  const gridSpy = vi.spyOn(openMeteo, 'grid')
  vi.spyOn(console, 'info').mockImplementation(() => {})
  await withStore(db, async () => {
    const idle = await runScheduledRefresh(c.now)
    expect(idle).toEqual({ due: 0, checked: 0, skipped: 'empty' })
    expect(commitSpy).not.toHaveBeenCalled()

    await db.commit([{ ...profileKey(user.sub), value: user }])
    const p = await save(c, outdoor)
    const dueNow = c.now + 31 * minute
    const lockKey = { table: 'Plans' as const, pk: 'LOCK#JOURNEYWATCH', sk: 'REFRESH' }

    // Active lease blocks an overlapping run before any provider call.
    await db.commit([{ ...lockKey, version: 0, value: { owner: 'other', until: dueNow + 60_000 } }])
    const blocked = await runScheduledRefresh(dueNow)
    expect(blocked).toEqual({ skipped: 'locked' })
    expect(gridSpy).not.toHaveBeenCalled()

    // Expired lease is reclaimed and released; stale release cannot remove a newer lock.
    gridSpy.mockImplementation(async ([pt]) => ({ [key(pt)]: simulated(pt, 'No feasible window') }))
    const resumed = await runScheduledRefresh(dueNow + 61_000)
    expect(resumed).toMatchObject({ due: 1, checked: 1, failed: 0, conflicts: 0 })
    expect(await db.get(lockKey)).toBeUndefined()
    expect(await db.list('Notices', userKey(user.sub), 'ALERT#')).toHaveLength(1)

    await db.commit([{ ...lockKey, version: 0, value: { owner: 'first', until: dueNow } }])
    const first = await withRefreshLock(dueNow + 1000, async () => {
      // Simulate another owner reclaiming the lock after expiry.
      const row = await db.get(lockKey)
      await db.commit([
        { ...lockKey, version: row!.version, value: { owner: 'second', until: dueNow + 500_000 } },
      ])
      return 'done'
    })
    expect(first).toEqual({ locked: true, result: 'done' })
    expect((await db.get<{ owner: string }>(lockKey))?.value.owner).toBe('second')
    expect((await db.get<Plan>({ table: 'Plans', pk: userKey(user.sub), sk: 'PLAN#' + p.id }))!.value.revision).toBe(2)
  })
})

it('skips stale GSI rows, completes orphaned plans, and stops before timeout', async () => {
  const db = new Memory()
  const gridSpy = vi.spyOn(openMeteo, 'grid')
  await withStore(db, async () => {
    await db.commit([{ ...profileKey(user.sub), value: user }])
    const p1 = await save(c, outdoor)
    const p2 = await save(c, { ...outdoor, title: 'Second' })
    const k1 = { table: 'Plans' as const, pk: userKey(user.sub), sk: 'PLAN#' + p1.id }
    const k2 = { table: 'Plans' as const, pk: userKey(user.sub), sk: 'PLAN#' + p2.id }
    const staleRow = (await db.get<Plan>(k1))!

    // Pause p1 after the GSI snapshot; processDue must see the newer version and skip provider calls.
    await command(p1, 'pause')
    expect(await processDue(staleRow, c.now + 31 * minute, 'aws')).toBe('conflict')
    expect(gridSpy).not.toHaveBeenCalled()

    // Deleting a plan after the GSI snapshot returns ignored without calls.
    await db.commit([{ ...k1, version: (await db.get(k1))!.version }])
    expect(await processDue(staleRow, c.now + 31 * minute, 'aws')).toBe('ignored')
    expect(gridSpy).not.toHaveBeenCalled()

    // Insufficient remaining Lambda time stops before processing due plans.
    const early = await runDueSummary(c.now + 31 * minute, 'aws', () => 20_000)
    expect(early).toMatchObject({ due: 1, checked: 0, stoppedEarly: true })
    expect(gridSpy).not.toHaveBeenCalled()

    // Missing profile completes an orphaned active plan and removes it from the due index.
    const prof = (await db.get(profileKey(user.sub)))!
    await db.commit([{ ...profileKey(user.sub), version: prof.version }])
    const orphanRow = (await db.get<Plan>(k2))!
    expect(await processDue(orphanRow, c.now + 31 * minute, 'aws')).toBe('completed')
    const orphanAfter = (await db.get<Plan>(k2))!.value
    expect(orphanAfter.alerts).toBe(false)
    expect(orphanAfter.watch?.state).toBe('completed')
    expect(orphanAfter.watch?.nextCheck).toBeUndefined()
    expect(await db.due(c.now + 120 * minute)).toHaveLength(0)
  })
})

it('handles concurrent edits during a provider failure without overwriting the plan', async () => {
  const db = new Memory()
  await withStore(db, async () => {
    await db.commit([{ ...profileKey(user.sub), value: user }])
    const p = await save(c, outdoor)
    const k = { table: 'Plans' as const, pk: userKey(user.sub), sk: 'PLAN#' + p.id }
    const row = (await db.get<Plan>(k))!
    vi.spyOn(openMeteo, 'grid').mockImplementationOnce(async () => {
      await command(p, 'pause')
      throw Error('provider timeout')
    })
    expect(await processDue(row, c.now + 31 * minute, 'aws')).toBe('conflict')
    const after = (await db.get<Plan>(k))!.value
    expect(after.watch?.state).toBe('paused')
    expect(after.watch?.failure).toBeUndefined()
  })
})
