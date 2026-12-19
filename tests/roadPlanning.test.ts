import { expect, it } from 'vitest'
import { minute, iso, ist, hm, road, geo, localDate, point } from '../shared/dataModels'
import {
  evaluateRoute,
  rankJourneys,
  sampleRoute,
  score,
  estimateArrivalTimes,
  lookupForecast,
} from '../backend/planning/forecastRanking'
import { clock, date, people } from '../shared/demoUsersAndPlaces'
import { roadGrid, synthetic, trip, simulated } from '../backend/demo/simulatedForecasts'
import { analyzeRoad } from '../backend/services/tripAndActivityAnalysis'
const routes = synthetic(trip),
  grid = roadGrid(routes),
  meta = { dataMode: 'demo' as const, generatedAt: iso(clock()), provider: 'fixture' }
it('counts adjacent legs once and separates driving time from departure shifts', async () => {
  const r = await analyzeRoad(trip, {
    user: people[0],
    mode: 'demo',
    scenario: 'Winter morning',
    now: clock(),
  })
  expect(r.baseline.flagged).toBe(20)
  expect(r.baseline.checkpoints.map((x) => hm(x.arrival))).toEqual(['06:00', '06:10', '06:20', '07:00'])
  expect(r.recommendedId).toMatch(/^B/)
  expect(r.candidates.map((c) => c.extraMinutes)).toEqual([0, 8, 15])
  const extended = rankJourneys({ ...trip, latestDeparture: ist(date, '07:00') }, routes, grid, meta)
  expect(extended.recommendedId).toBe('A-' + Date.parse(ist(date, '07:00')))
  expect(extended.requestedId).toMatch(/^B/)
})
it('accepts five-field trip input and ignores retired limits from old plans', () => {
  expect(road.safeParse({ ...trip, origin: trip.destination }).success).toBeFalsy()
  expect(road.safeParse({ ...trip, latestDeparture: ist(date, '09:01') }).success).toBeFalsy()
  expect(road.parse(trip)).toEqual(trip)
  const old = road.parse({ ...trip, maxExtraTravelMin: 0, arrivalDeadline: ist(date, '06:30') })
  expect(old).toEqual(trip)
  expect(rankJourneys(old, routes, grid, meta).recommendedId).toMatch(/^B-/)
})
it('keeps the exact 90-minute boundary, drops longer drives, and compares each departure against the fastest', () => {
  const atLimit = { ...routes[1], id: 'C', minutes: 150, legs: [50, 50, 50] }
  const slower = { ...atLimit, id: 'D', minutes: 150.01, legs: [50, 50, 50.01] }
  const input = { ...trip, latestDeparture: ist(date, '06:30') }
  const r = rankJourneys(input, [slower, atLimit, routes[1], routes[0]], grid, meta)
  expect(r.routes.map((o) => o.id)).toEqual(['A', 'B', 'C'])
  expect(r.baseline.route).toBe('A')
  expect(r.candidates.map((c) => c.extraMinutes)).toEqual([0, 8, 90, 0, 8, 90])
  expect(r.candidates.some((c) => c.route === 'D')).toBe(false)
  const ties = rankJourneys(trip, [routes[0], { ...routes[0], id: 'B' }], grid, meta)
  expect(ties.candidates.map((c) => c.extraMinutes)).toEqual([0, 0])
})
it('splits midnight and looks up exact hours', () => {
  const start = Date.parse(ist('2026-12-18', '23:45'))
  const j = evaluateRoute(routes[0], start, grid)
  expect(hm(j.end)).toBe('00:45')
  expect(j.evidence.map((x) => x.minutes)).toEqual([10, 5, 5, 40])
  expect(lookupForecast(simulated(trip.origin), start + 15 * minute)?.validAt).toBe(
    iso(start + 15 * minute),
  )
})
it('follows a bend, caps samples and counts dwell', () => {
  const route = sampleRoute(
    'A',
    [
      { lat: 0, lon: 0 },
      { lat: 0, lon: 1 },
      { lat: 1, lon: 1 },
    ],
    60,
    222,
  )
  expect(route.points[7].lon).toBeCloseTo(1)
  expect(route.points).toHaveLength(15)
  expect(
    sampleRoute(
      'B',
      [
        { lat: 0, lon: 0 },
        { lat: 20, lon: 0 },
      ],
      200,
      2220,
    ).coarse,
  ).toBe(true)
  expect(
    estimateArrivalTimes(
      { ...routes[0], points: routes[0].points.map((x, i) => ({ ...x, dwell: i === 1 ? 2 : 0 })) },
      0,
    ).at(-1),
  ).toBe(62 * minute)
})
it('retains zero values, rejects missing and stale forecasts, explains ties', () => {
  const m = { visibility: 0, wind: 0, temperature: 15, pm25: 0, pm10: 0, precipitation: 0 }
  expect(score(m, 'road')).toBe(65)
  expect(score({ ...m, wind: null }, 'road')).toBeNull()
  const stale = structuredClone(grid)
  Object.values(stale)[0].quality = 'stale'
  for (const g of [
    stale,
    {},
    roadGrid(routes, 'Disconnected provider'),
    roadGrid(routes, 'No feasible window'),
  ])
    expect(rankJourneys(trip, routes, g, meta).recommendedId).toBeNull()
  expect(rankJourneys(trip, routes, roadGrid(routes, 'Same grid'), meta).tradeOffs).toHaveLength(1)
})

it('keeps Indian coordinates and IST date boundaries', () => {
  expect(geo({ lat: 26, lon: 92 })).toEqual([92, 26])
  expect(point.safeParse({ lat: 92, lon: 26 }).success).toBe(false)
  expect(hm(clock())).toBe('18:00')
  expect(localDate(clock() + 21600000)).toBe('2026-12-19')
})
