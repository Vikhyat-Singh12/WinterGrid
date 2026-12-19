import { it, expect, vi, beforeEach } from 'vitest'
import type { Route } from '@aws-sdk/client-geo-routes'
import { key, minute, iso, ist, type Outdoor } from '../shared/dataModels'
import { rankActivityWindows } from '../backend/planning/forecastRanking'
import { date, clock } from '../shared/demoUsersAndPlaces'
import { trip, simulated } from '../backend/demo/simulatedForecasts'
import { OpenMeteo, request, normalize } from '../backend/providers/openMeteo'
import { normalizeRoutes } from '../backend/aws/amazonLocation'
import { Memory, setStore } from '../backend/database/dataStore'
import { handle } from '../backend/apiRoutes'
import { resetDemoData } from '../backend/demo/demoAccounts'
const p = trip.origin,
  meta = { dataMode: 'demo' as const, generatedAt: iso(clock()), provider: 'mock' }
const a: Outdoor = {
  activity: 'Walking',
  location: p,
  durationMin: 45,
  windowStart: ist(date, '06:00'),
  desiredStart: ist(date, '07:45'),
  windowEnd: ist(date, '10:00'),
}
beforeEach(() => setStore(new Memory()))
it('compares actual overlap minutes and requires full windows', () => {
  const result = rankActivityWindows(a, simulated(p), meta)
  expect(result.baseline.pm25).toBe(60)
  expect(result.recommendedId).toBe(iso(Date.parse(ist(date, '08:00'))))
  expect(result.candidates.find((c) => c.id === result.recommendedId)?.pm25).toBe(40)
  expect(result.candidates.at(-1)?.end).toBe(iso(Date.parse(a.windowEnd)))
  expect(rankActivityWindows({ ...a, durationMin: 300 }, simulated(p), meta).recommendedId).toBeNull()
  expect(rankActivityWindows(a, simulated(p, undefined, 'B'), meta).recommendedId).toBe(
    iso(Date.parse(a.windowStart)),
  )
})
it('retains missing and partial arrays without filling zeros', () => {
  const e = {
    raw: { latitude: 0, longitude: 0, hourly: { time: [1, 3601], pm10: [0] } },
    at: 0,
    stale: false,
  }
  const s = normalize(p, undefined, e, 0)
  expect(s.quality).toBe('partial')
  expect(s.hours[1].pm10).toBeNull()
  expect(s.hours[0].pm10).toBe(0)
  expect(s.hours[0].pm25).toBeNull()
})
it('supports single, no and equivalent routes', () => {
  const r = {
    Summary: { Distance: 8000, Duration: 600 },
    Legs: [
      {
        Geometry: {
          LineString: [
            [92, 23],
            [92.1, 23],
          ],
        },
      },
    ],
  } as Route
  expect(normalizeRoutes([r])[0].points[0].lon).toBe(92)
  expect(normalizeRoutes([r, r])).toHaveLength(1)
  expect(() => normalizeRoutes([])).toThrow('No usable')
})
it('bounds retries on timeouts, invalid inputs and rate limits', async () => {
  const u = new URL('https://example.org')
  const send = vi
    .fn()
    .mockRejectedValueOnce(new DOMException('Timeout', 'TimeoutError'))
    .mockResolvedValueOnce(Response.json({ ok: true }))
  expect(await request(u, send)).toEqual({ ok: true })
  for (const code of [400, 429]) {
    const mock = vi.fn(
      async () => new Response(null, { status: code, headers: { 'retry-after': '90' } }),
    )
    await expect(request(u, mock)).rejects.toThrow()
    expect(mock).toHaveBeenCalledTimes(1)
  }
})
it('deduplicates, expires caches separately and marks stale data', async () => {
  const send = vi.fn(async () => Response.json({ latitude: 0, longitude: 0, hourly: { time: [1] } }))
  const provider = new OpenMeteo(send)
  await provider.grid([p, p], 0)
  await provider.grid([p], minute)
  expect(send).toHaveBeenCalledTimes(2)
  await provider.grid([p], 31 * minute)
  expect(send).toHaveBeenCalledTimes(3)
  send.mockImplementation(async () => new Response(null, { status: 400 }))
  expect((await provider.grid([p], 91 * minute))[key(p)].quality).toBe('stale')
})
it('isolates saved plans and debounces repeated refreshes', async () => {
  await resetDemoData()
  const call = async (
    path: string,
    method = 'GET',
    body: unknown = {},
    sub = 'traveller',
    scenario = 'Winter morning',
  ) =>
    handle({
      path: '/api/v1' + path,
      method,
      headers: {
        authorization: 'Demo ' + sub,
        'content-type': 'application/json',
        'x-simulation': scenario,
      },
      body: JSON.stringify(body),
      query: new URLSearchParams(),
    })
  const saved = await call('/plans', 'POST', { input: trip, alerts: true, title: 'Test' })
  const url = '/plans/' + (saved.data as { id: string }).id
  expect((await call(url, 'GET', {}, 'second')).status).toBe(404)
  for (let i = 0; i < 2; i++)
    await call(url + '/refresh', 'POST', {}, 'traveller', 'Disconnected provider')
  expect((await call('/alerts')).data).toHaveLength(1)
})
it('uses provider steps when different halves take different times', () => {
  const route = {
    Summary: { Distance: 8000, Duration: 600 },
    Legs: [
      {
        Geometry: {
          LineString: [
            [92, 23],
            [92.08, 23],
          ],
        },
        VehicleLegDetails: {
          TravelSteps: [
            { Distance: 4000, Duration: 420 },
            { Distance: 4000, Duration: 180 },
          ],
        },
      },
    ],
  } as Route
  const result = normalizeRoutes([route])[0]
  expect(result.legs).toEqual([7, 3])
  expect(result.estimated).toBe(false)
})

it('keeps current weather and particle timestamps separate and leaves unavailable measurements blank', () => {
  const now = clock()
  const raw = {
    latitude: p.lat,
    longitude: p.lon,
    hourly: { time: [now / 1000], is_day: [0], temperature_2m: [9] },
  }
  const weather = {
    raw: { ...raw, current: { time: now / 1000, temperature_2m: 0, wind_speed_10m: 0, is_day: 0 } },
    at: now,
    stale: false,
  }
  const air = {
    raw: { ...raw, current: { time: now / 1000 - 1800, pm2_5: 12.3 } },
    at: now,
    stale: false,
  }
  const result = normalize(p, weather, air, now)
  expect(result.current).toMatchObject({
    weatherAt: iso(now),
    airAt: iso(now - 30 * minute),
    temperature: 0,
    wind: 0,
    daylight: false,
    pm25: 12.3,
    pm10: null,
  })
  expect(result.hours[0]).toMatchObject({ temperature: 9, daylight: false })
  expect(normalize(p, weather, undefined, now).current?.pm25).toBeNull()
  expect(normalize(p, undefined, air, now).current?.temperature).toBeNull()
})
