// Opt-in network smoke test. No geolocation, private addresses or credentials.
import { strict as assert } from 'node:assert'
import { iso, type Place, type Point, type Profile } from '../shared/dataModels'
import type { RoadResult, AirResult, Series } from '../backend/planning/forecastRanking'
const base = 'http://127.0.0.1:' + (process.env.API_PORT || 3001) + '/api/v1'
let token = ''
async function call<T>(path: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<T> {
  const r = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: token ? 'Bearer ' + token : '' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(40000),
  })
  const result = await r.json()
  assert(r.ok, result.message || String(r.status))
  return result
}
token = (await call<{ token: string }>('/session', { action: 'guest' })).token
try {
  const me = await call<Profile & { dataMode: string; now: number }>('/me')
  assert.equal(me.dataMode, 'live')
  assert.equal(me.location, undefined)
  const departure = iso(me.now + 3600000)
  for (const [query, destination] of [
    ['Kochi Kerala', { lat: 10.015, lon: 76.35 }],
    ['Jaipur Rajasthan', { lat: 26.8596, lon: 75.8084 }],
  ] as const) {
    const places = await call<Place[]>('/places?q=' + encodeURIComponent(query))
    const hit = places.find((p) => p.name.toLowerCase().includes(query.split(' ')[0].toLowerCase()))
    assert(hit, 'No place match for ' + query)
    const origin: Point = { lat: hit.lat, lon: hit.lon }
    const forecast = await call<Series>('/forecast?lat=' + origin.lat + '&lon=' + origin.lon)
    assert.equal(forecast.source, 'Open-Meteo · CAMS')
    const route = await call<RoadResult>('/analyze/road', {
      origin,
      destination,
      departure,
      latestDeparture: iso(me.now + 7200000),
      mode: 'CAR',
    })
    const activity = await call<AirResult>('/analyze/outdoor', {
      location: origin,
      windowStart: departure,
      desiredStart: departure,
      windowEnd: iso(me.now + 10800000),
      durationMin: 45,
      activity: 'Walking',
    })
    const observed = route.baseline.checkpoints[0].hour
    assert.equal(route.dataMode, 'live')
    assert.equal(activity.dataMode, 'live')
    assert.match(route.provider, /OSRM/)
    assert(route.routes[0].shape.flat().length > 5)
    assert(route.routes.length <= 4)
    assert.equal(route.maxRouteDetourMinutes, 90)
    const fastest = Math.min(...route.routes.map((r) => r.minutes))
    assert.equal(route.baseline.minutes, fastest)
    for (const c of route.candidates) {
      assert.equal(c.extraMinutes, c.minutes - fastest)
      assert(c.extraMinutes >= 0 && c.extraMinutes <= 90)
    }
    assert(route.candidates.length >= 3 && route.baseline.score !== null)
    assert(activity.baseline.pm25 !== null && activity.baseline.score !== null)
    assert(observed && observed.visibility != null && observed.pm25 != null)
    assert(
      route.baseline.evidence.every((v) =>
        v.hours.every(
          (h) =>
            h && Date.parse(h) <= Date.parse(v.from) && Date.parse(h) + 3600000 > Date.parse(v.from),
        ),
      ),
    )
    console.log(
      JSON.stringify({
        place: hit.name,
        hours: forecast.hours.length,
        routes: route.routes.length,
        extraMinutes: route.candidates
          .filter((c) => c.start === route.baseline.start)
          .map((c) => +c.extraMinutes.toFixed(1)),
        viaRoutes: route.routes.filter((r) => r.viaPoint).length,
        km: route.baseline.km,
        minutes: Math.round(route.baseline.minutes),
        checkpoints: route.baseline.checkpoints.length,
        candidates: route.candidates.length,
        road: route.status,
        activity: activity.status,
        forecast: observed.validAt,
      }),
    )
  }
} finally {
  await call('/session', undefined, 'DELETE')
}
