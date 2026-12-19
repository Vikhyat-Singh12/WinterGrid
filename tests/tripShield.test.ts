import { expect, it } from 'vitest'
import { type Trip, key, iso, ist, minute, tripInput } from '../shared/dataModels'
import { date, clock } from '../shared/demoUsersAndPlaces'
import { matrixWalk, analyzeTrip } from '../backend/services/tripShield'
import { optimizeTrip } from '../backend/planning/tripOptimizer'
import { sampleRoute, type Grid } from '../backend/planning/forecastRanking'
import { simulated } from '../backend/demo/simulatedForecasts'

const points = Array.from({ length: 6 }, (_, i) => ({ lat: 25 + i * 0.01, lon: 79 + i * 0.007 }))
const visits = points
  .slice(1)
  .map((location, i) => ({ name: 'Stop ' + (i + 1), location, outdoor: true, durationMin: 20 }))
const input: Trip = {
  origin: points[0],
  stops: visits.slice(0, 2),
  departure: ist(date, '07:00'),
  flexibilityMin: 0,
  returnBy: ist(date, '19:00'),
  returnToStart: true,
}
const matrix = points.map((a, i) =>
  points.map((b, j) => sampleRoute('leg', [a, i === j ? points[(i + 1) % 6] : b], 10, 4)),
)
const grid: Grid = Object.fromEntries(
  matrix.flat().flatMap((r) => r.points.map((p) => [key(p), simulated(p)])),
)
const optimize = (q: Trip, g = grid) =>
  optimizeTrip(q, matrix, g, { dataMode: 'demo', provider: 'test', generatedAt: iso(clock()) })
it('builds all directed road pairs just once and explores 120 orders for five visits', () => {
  const walk = matrixWalk(6)
  expect(new Set(walk.slice(1).map((to, i) => walk[i] + '-' + to)).size).toBe(30)
  expect(walk).toHaveLength(31)
  const r = optimize({ ...input, stops: visits })
  expect(r.coverage.feasible).toBe(120)
  expect(r.baseline.minutes).toBe(60)
  expect(r.baseline.km).toBe(24)
  expect(tripInput.safeParse({ ...input, stops: [...visits, visits[0]] }).success).toBe(false)
})
it('only the second order reaches the fixed appointment and can wait until opening', () => {
  const r = optimize({
    ...input,
    stops: [
      { ...visits[0], opensAt: ist(date, '09:00'), closesAt: ist(date, '09:20') },
      { ...visits[1], appointment: ist(date, '07:15') },
    ],
  })
  expect(r.best?.order).toEqual([2, 1])
  expect(r.best?.waiting).toBe(80)
  expect(Date.parse(r.best!.end)).toBe(Date.parse(ist(date, '09:30')))
  expect(r.baseline.issues.join()).toContain('appointment')
  expect(r.best?.steps[0].activity?.minutes).toBe(20)
})
it('includes return driving in deadlines, accepts exact boundaries and honours closing', () => {
  const q = { ...input, returnBy: ist(date, '08:00') }
  expect(optimize(q).best).toBeNull()
  expect(optimize({ ...q, returnToStart: false }).best?.minutes).toBe(20)
  expect(optimize({ ...q, stops: [{ ...visits[0], closesAt: ist(date, '07:29') }] }).best).toBeNull()
})
it('integrates outdoor exposure across the entire visit and prefers a cleaner window', () => {
  const q = { ...input, stops: [{ ...visits[0], durationMin: 75 }], flexibilityMin: 60 }
  const result = optimize(q)
  expect(result.best!.exposure!).toBeLessThan(result.baseline.exposure!)
  expect(result.baseline.steps[0].activity?.pm25).toBeCloseTo(80)
  expect(
    optimize({ ...q, stops: [{ ...q.stops[0], outdoor: false }] }).baseline.steps[0].activity,
  ).toBeUndefined()
  expect(optimize(q, {}).best).toBeNull()
  const stale = structuredClone(grid)
  stale[key(points[0])].quality = 'stale'
  expect(optimize(q, stale).best).toBeNull()
})
it('uses a separate offline provider and rejects an expired departure', async () => {
  const c = {
    user: { sub: 'a', name: 'test', role: 'GENERAL_USER' },
    mode: 'demo',
    now: clock(),
  } as const
  const result = await analyzeTrip(input, c)
  expect(result.shape.length).toBe(3)
  await expect(analyzeTrip({ ...input, departure: iso(clock() - minute) }, c)).rejects.toThrow(/future/)
})
