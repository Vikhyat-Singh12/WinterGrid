import { expect, it, vi } from 'vitest'
import { key, ist, type Road } from '../shared/dataModels'
import { estimateArrivalTimes, rankJourneys } from '../backend/planning/forecastRanking'
import { PublicLocation } from '../backend/providers/photonAndOsrm'
import { OpenMeteo } from '../backend/providers/openMeteo'
import { Memory, withStore } from '../backend/database/dataStore'

const origin = { lat: 25, lon: 93 },
  destination = { lat: 25, lon: 93.08 }
const departure = ist('2027-01-01', '06:00')
const trip: Road = {
  origin,
  destination,
  mode: 'CAR',
  departure,
  latestDeparture: departure,
}
const geometry = {
  type: 'LineString',
  coordinates: [
    [93, 25],
    [93.08, 25],
  ],
}
const leg = {
  distance: 8000,
  duration: 600,
  annotation: { distance: [4000, 4000], duration: [420, 180] },
  steps: [{ geometry }],
}
const raw = {
  code: 'Ok',
  waypoints: [{ distance: 1 }, { distance: 2 }],
  routes: [{ geometry, distance: 8000, duration: 600, legs: [leg] }],
}

it('sends only positions in longitude-first order, coalesces requests and uses road timings', async () => {
  const send = vi.fn(async (_url: URL | RequestInfo) => Response.json(raw))
  const p = new PublicLocation(send, 0)
  const [routes, copy] = await Promise.all([p.routes(trip), p.routes(trip)])
  expect(send).toHaveBeenCalledTimes(1)
  const url = String(send.mock.calls[0][0])
  expect(url).toContain('/93.000000,25.000000;93.080000,25.000000?')
  expect(url).not.toContain('2027')
  expect(copy).toEqual(routes)
  expect(routes[0].legs).toEqual([7, 3])
  expect(estimateArrivalTimes(routes[0], 0)).toEqual([0, 420000, 600000])
  expect((await p.ordered([origin, destination]))[0].legs).toEqual([7, 3])
  await expect(p.ordered([origin, { lat: 25, lon: 93.02 }, destination])).rejects.toThrow(
    /every destination/,
  )
})
it('does not replace an unavailable router, distant snap or bad place data with simulated results', async () => {
  const send = vi
    .fn()
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce(Response.json(raw))
    .mockResolvedValueOnce(Response.json({ ...raw, waypoints: [{ distance: 1800 }, { distance: 0 }] }))
    .mockResolvedValueOnce(Response.json({ features: [{}] }))
  const p = new PublicLocation(send, 0)
  await expect(p.routes(trip)).rejects.toThrow('OSRM could not be reached')
  expect(await p.routes(trip)).toHaveLength(1)
  await expect(p.ordered([origin, destination])).rejects.toThrow('too far')
  await expect(p.search('Park')).rejects.toThrow('Invalid place-search')
})
it('keeps unavailable concentrations null and withholds a recommendation when air fails', async () => {
  const now = Date.parse(departure),
    time = [now / 1000]
  const om = new OpenMeteo(async (url) =>
    String(url).includes('air-quality')
      ? new Response(null, { status: 400 })
      : Response.json({
          latitude: 25,
          longitude: 93,
          hourly: {
            time,
            temperature_2m: [20],
            visibility: [15000],
            wind_speed_10m: [5],
            precipitation_probability: [0],
          },
        }),
  )
  const grid = await withStore(new Memory(), () => om.grid([origin], now))
  const s = grid[key(origin)]
  expect(s.quality).toBe('partial')
  expect(s.hours[0].pm25).toBeNull()
  const routes = await new PublicLocation(async () => Response.json(raw)).routes(trip)
  for (const point of routes[0].points) grid[key(point)] = s
  const result = rankJourneys(trip, routes, grid, {
    dataMode: 'live',
    generatedAt: departure,
    provider: 'OSRM',
  })
  expect(result.recommendedId).toBeNull()
  expect(result.baseline.status).toBe('INSUFFICIENT_DATA')
})
it('rejects a complete forecast outage without injecting data', async () => {
  const om = new OpenMeteo(async () => new Response(null, { status: 400 }))
  await expect(withStore(new Memory(), () => om.grid([origin], Date.now()))).rejects.toThrow(
    'Forecast provider unavailable',
  )
})

function roadThrough(lat: number, duration: number) {
  return {
    ...raw.routes[0],
    duration,
    geometry: {
      ...geometry,
      coordinates: [
        [93, 25],
        [93.04, lat],
        [93.08, 25],
      ],
    },
  }
}
function viaResponse(route: ReturnType<typeof roadThrough>) {
  return Response.json({
    ...raw,
    waypoints: [...raw.waypoints, { distance: 2 }],
    routes: [{ ...route, legs: [leg, leg] }],
  })
}
it('asks for three alternatives, accepts four real corridors and stops without extra requests', async () => {
  const send = vi.fn(async (_url: URL | RequestInfo) =>
    Response.json({
      ...raw,
      routes: [
        roadThrough(25.04, 900),
        roadThrough(25.01, 780),
        roadThrough(25, 600),
        roadThrough(24.98, 660),
      ],
    }),
  )
  const options = await new PublicLocation(send, 0).routeOptions(trip)
  expect(send).toHaveBeenCalledTimes(1)
  expect(String(send.mock.calls[0][0])).toContain('alternatives=3')
  expect(options.routes.map((r) => [r.id, r.minutes])).toEqual([
    ['A', 10],
    ['B', 11],
    ['C', 13],
    ['D', 15],
  ])
})
it('uses up to two routed side points, coalesces simultaneous requests and sorts the actual durations', async () => {
  const send = vi.fn(async (url: URL | RequestInfo) => {
    const request = new URL(String(url))
    const points = request.pathname.split('/').at(-1)!.split(';')
    if (points.length === 2)
      return Response.json({ ...raw, routes: [roadThrough(25, 600), roadThrough(25.03, 810)] })
    expect(request.searchParams.get('continue_straight')).toBe('true')
    expect(points[0]).toBe('93.000000,25.000000')
    expect(points.at(-1)).toBe('93.080000,25.000000')
    const lat = Number(points[1].split(',')[1])
    return viaResponse(roadThrough(lat, lat > 25 ? 750 : 660))
  })
  const provider = new PublicLocation(send, 0)
  const [a, b] = await Promise.all([provider.routeOptions(trip), provider.routeOptions(trip)])
  expect(a).toEqual(b)
  expect(send).toHaveBeenCalledTimes(3)
  expect(a.routes.map((r) => r.minutes)).toEqual([10, 11, 12.5, 13.5])
  expect(a.routes.filter((r) => r.viaPoint)).toHaveLength(2)
})
it('rejects identical roads, out-and-back spurs and optional routes beyond the cap', async () => {
  const spur = roadThrough(25.01, 720)
  spur.geometry.coordinates = [
    [93, 25],
    [93.04, 25],
    [93.04, 25.01],
    [93.04, 25],
    [93.08, 25],
  ]
  for (const rejected of [spur, roadThrough(25.04, 6001)]) {
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json(raw))
      .mockResolvedValueOnce(viaResponse(roadThrough(25, 630)))
      .mockResolvedValueOnce(viaResponse(rejected))
    const options = await new PublicLocation(send, 0).routeOptions(trip)
    expect(options.routes).toHaveLength(1)
    expect(options.routes[0].minutes).toBe(10)
  }
})
it('keeps verified directions with a warning if extra routing is rate limited', async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json(raw))
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
  const options = await new PublicLocation(send, 0).routeOptions(trip)
  expect(send).toHaveBeenCalledTimes(2)
  expect(options.routes).toHaveLength(1)
  expect(options.warnings[0]).toContain('rate limit')
})
