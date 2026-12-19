import { z } from 'zod'
import { geo, point, key, type Point, type Place, type Road } from '../../shared/dataModels'
import {
  sampleRoute,
  applyStepTiming,
  distance,
  eligibleRoadRoutes,
  maxRoadRoutes,
  type Route,
} from '../planning/routeTiming'
import { check, Problem } from '../httpErrors'
import type { Places, Routing } from '../aws/amazonLocation'
const coordinates = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
const feature = z.object({
  geometry: z.object({ type: z.literal('Point'), coordinates }),
  properties: z.record(z.string(), z.unknown()),
})
const leg = z.object({
  steps: z.array(z.object({ geometry: z.object({ coordinates: z.array(coordinates) }) })).optional(),
  duration: z.number().nonnegative(),
  distance: z.number().nonnegative(),
  annotation: z.object({ distance: z.number().array(), duration: z.number().array() }).optional(),
})
const response = z.object({
  code: z.literal('Ok'),
  routes: z.array(
    z.object({
      distance: z.number().positive(),
      duration: z.number().positive(),
      geometry: z.object({ type: z.literal('LineString'), coordinates: z.array(coordinates).min(2) }),
      legs: leg.array().min(1),
    }),
  ),
  waypoints: z.array(z.object({ distance: z.number().nonnegative() })).optional(),
})
export function osrmRoutes(raw: unknown) {
  const parsed = response.safeParse(raw)
  check(
    parsed.success && parsed.data.routes.length,
    503,
    'OSRM returned no usable road route. Move the pins closer to connected roads.',
  )
  const snaps = parsed.data.waypoints?.map((w) => w.distance) || []
  check(
    snaps.every((m) => m <= 1500),
    400,
    'A pin is more than 1.5 km from the routed road. Choose a closer road.',
  )
  const results: (Route & { snappedMetres: number[]; legMinutes: number[] })[] = []
  for (const item of [...parsed.data.routes].sort((a, b) => a.duration - b.duration)) {
    if (results.length === maxRoadRoutes) break
    const line = item.geometry.coordinates.map(([lon, lat]) => ({ lat, lon }))
    const km = item.distance / 1000
    if (km < 0.01) continue
    const sampled = sampleRoute(String.fromCharCode(65 + results.length), line, item.duration / 60, km)
    if (
      results.some(
        (r) =>
          Math.abs(r.km - km) < 0.25 &&
          r.points.length === sampled.points.length &&
          sampled.points.every((p, i) => distance(p, r.points[i]) < 0.12),
      )
    )
      continue
    // OSRM annotations report road-edge times, sometimes including zero-length edges.
    const steps = item.legs.flatMap(
      (l) =>
        l.annotation?.distance.map((d, i) => ({ Distance: d, Duration: l.annotation?.duration[i] })) ||
        [],
    )
    const usable = steps.filter((s) => s.Distance > 0 && s.Duration != null && s.Duration > 0)
    const route = applyStepTiming(sampled, usable)
    results.push({ ...route, legMinutes: item.legs.map((l) => l.duration / 60), snappedMetres: snaps })
  }
  check(results.length, 400, 'Choose distinct road points at least 10 metres apart.')
  return results
}
// A side point asks OSRM to search a different corridor. Only the returned
// road geometry and timings are used in the comparison.
function sidePoints(route: Route): Point[] {
  const first = route.points[0],
    last = route.points.at(-1)!
  const span = distance(first, last)
  if (span < 1.5) return []
  const middle = (route.points.length - 1) / 2
  const a = route.points[Math.floor(middle)],
    b = route.points[Math.ceil(middle)]
  const lat = (a.lat + b.lat) / 2,
    lon = (a.lon + b.lon) / 2
  const scale = Math.cos((lat * Math.PI) / 180)
  if (scale < 0.05 || Math.abs(first.lon - last.lon) > 180) return []
  const east = (last.lon - first.lon) * scale,
    north = last.lat - first.lat
  const offset = Math.min(10, span * 0.13) / (111.32 * Math.hypot(east, north))
  return [-1, 1]
    .map((sign) => ({
      lat: lat + sign * east * offset,
      lon: lon - (sign * north * offset) / scale,
    }))
    .filter((p) => point.safeParse(p).success)
}

// Compare the original road vertices. Checkpoints alone can miss a divergence
// between samples. A long out-and-back spur is not a useful alternative.
function roadVertices(route: Route) {
  const vertices = new Set<string>()
  for (const segment of route.shape) for (const p of segment) vertices.add(key(p))
  return vertices
}
function distinctCorridor(candidate: Route, routes: Route[]) {
  const prior = routes.map(roadVertices)
  const shared = prior.map(() => 0)
  const visited = new Map<string, number>()
  let travelled = 0
  for (const segment of candidate.shape) {
    for (let i = 0; i < segment.length; i++) {
      const id = key(segment[i])
      const length = i ? distance(segment[i - 1], segment[i]) : 0
      travelled += length
      const previous = visited.get(id)
      if (previous !== undefined && travelled - previous > 0.1) return false
      visited.set(id, travelled)
      prior.forEach((vertices, index) => {
        if (vertices.has(id)) shared[index] += length
      })
    }
  }
  return shared.every((km) => km < travelled * 0.88)
}
type Cached = { expires: number; value: Promise<unknown> }
/** Local, low-volume clients only. Bound, coalesce and space public requests. */
export class PublicLocation implements Places, Routing {
  private cache = new Map<string, Cached>()
  private next = new Map<string, number>()
  constructor(
    private send = fetch,
    private gap = 1100,
  ) {}
  private async get(url: URL, label: string): Promise<unknown> {
    const now = Date.now()
    for (const [k, v] of this.cache) if (v.expires <= now) this.cache.delete(k)
    const found = this.cache.get(url.href)
    if (found) return found.value
    const slot = Math.max(this.next.get(label) || 0, now)
    check(slot - now < 14000, 429, label + ' is busy. Please retry in a few seconds.')
    this.next.set(label, slot + this.gap)
    const query = async () => {
      if (slot > now) await new Promise((r) => setTimeout(r, slot - now))
      let res: Response
      try {
        res = await this.send(url, {
          headers: { 'User-Agent': 'WinterGrid/1.1 (local, non-commercial travel planner)' },
          signal: AbortSignal.timeout(11000),
          redirect: 'error',
        })
      } catch {
        throw new Problem(503, label + ' could not be reached. Check your connection and retry.')
      }
      if (res.status === 429) {
        this.next.set(
          label,
          Date.now() + Math.max(60, Number(res.headers.get('Retry-After')) || 0) * 1000,
        )
        throw new Problem(429, label + ' rate limit reached. Try later.')
      }
      if (res.status === 400 && label === 'OSRM')
        throw new Problem(400, 'No connected road found for these points. Adjust the pins.')
      check(res.ok, 503, label + ' unavailable. Try again later.')
      try {
        return await res.json()
      } catch {
        throw new Problem(503, label + ' returned an unreadable response.')
      }
    }
    const value = query()
    if (this.cache.size >= 40) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(url.href, { value, expires: now + 300000 })
    try {
      return await value
    } catch (e) {
      this.cache.delete(url.href)
      throw e
    }
  }
  async locality(p: Point) {
    const url = new URL('https://photon.komoot.io/reverse')
    url.search = new URLSearchParams({
      lat: p.lat.toFixed(2),
      lon: p.lon.toFixed(2),
      lang: 'en',
    }).toString()
    const result = z.object({ features: z.array(feature) }).safeParse(await this.get(url, 'Photon'))
    check(result.success, 503, 'Place name unavailable.')
    const details = result.data.features[0]?.properties
    const parts = [
      details?.city || details?.district || details?.county,
      details?.state,
      details?.country,
    ]
    return { name: [...new Set(parts.filter((v) => typeof v === 'string' && v))].join(', ') }
  }
  async search(q: string): Promise<Place[]> {
    const url = new URL('https://photon.komoot.io/api/')
    url.search = new URLSearchParams({ q, limit: '8', lang: 'en' }).toString()
    const data = z.object({ features: z.array(feature) }).safeParse(await this.get(url, 'Photon'))
    check(data.success, 503, 'Invalid place-search response.')
    const results = new Map<string, Place>()
    for (const { properties: p, geometry: g } of data.data.features) {
      const name = [
        ...new Set(
          [p.name, p.street, p.city, p.county, p.state, p.country].filter(
            (x) => typeof x === 'string' && x.length,
          ),
        ),
      ].join(', ')
      const [lon, lat] = g.coordinates
      if (name) results.set(key({ lat, lon }), { name, lat, lon })
    }
    return [...results.values()]
  }
  private async load(points: Point[], kind: 'direct' | 'via' | 'ordered') {
    const path = points
      .map((p) =>
        geo(point.parse({ lat: p.lat, lon: p.lon }))
          .map((n) => n.toFixed(6))
          .join(','),
      )
      .join(';')
    const url = new URL('https://router.project-osrm.org/route/v1/driving/' + path)
    url.search = new URLSearchParams({
      alternatives: kind === 'direct' ? String(maxRoadRoutes - 1) : 'false',
      ...(kind === 'direct' ? {} : { continue_straight: String(kind === 'via') }),
      geometries: 'geojson',
      overview: 'full',
      annotations: 'distance,duration',
      steps: kind === 'ordered' ? 'true' : 'false',
    }).toString()
    return this.get(url, 'OSRM')
  }
  async routes(q: Road) {
    return osrmRoutes(await this.load([q.origin, q.destination], 'direct'))
  }
  async routeOptions(q: Road) {
    let routes = eligibleRoadRoutes(await this.routes(q))
    const warnings: string[] = []
    for (const via of sidePoints(routes[0])) {
      if (routes.length >= maxRoadRoutes) break
      try {
        const [candidate] = osrmRoutes(await this.load([q.origin, via, q.destination], 'via'))
        if (
          candidate.legMinutes.length !== 2 ||
          candidate.snappedMetres.length !== 3 ||
          !distinctCorridor(candidate, routes)
        )
          continue
        routes = eligibleRoadRoutes([...routes, { ...candidate, viaPoint: true }])
      } catch (error) {
        // A disconnected side road is not a route. Outages should be visible
        // while still allowing the verified direct routes to be compared.
        if (error instanceof Problem && error.status === 400) continue
        if (!(error instanceof Problem)) throw error
        warnings.push('Some additional routes could not be checked. ' + error.message)
        break
      }
    }
    return { routes: routes.map((r, i) => ({ ...r, id: String.fromCharCode(65 + i) })), warnings }
  }
  async ordered(points: Point[]): Promise<Route[]> {
    const parsed = response.safeParse(await this.load(points, 'ordered'))
    check(
      parsed.success && parsed.data.routes[0]?.legs.length === points.length - 1,
      503,
      'OSRM could not connect every destination in order.',
    )
    check(
      parsed.data.waypoints?.length === points.length &&
        parsed.data.waypoints.every((w) => w.distance <= 500),
      400,
      'One or more stops are too far from the road. Move the pins closer.',
    )
    return parsed.data.routes[0].legs.map((l, i) => {
      const line =
        l.steps?.flatMap((s) => s.geometry.coordinates.map(([lon, lat]) => ({ lat, lon }))) || []
      check(
        line.length >= 2 && l.duration > 0 && l.distance >= 10,
        400,
        'Check consecutive stops at leg ' + (i + 1) + '. Select distinct locations near public roads.',
      )
      const sampled = sampleRoute('Leg ' + (i + 1), line, l.duration / 60, l.distance / 1000)
      const timed =
        l.annotation?.distance
          .map((d, j) => ({ Distance: d, Duration: l.annotation!.duration[j] }))
          .filter((x) => x.Distance > 0 && x.Duration > 0) || []
      return applyStepTiming(sampled, timed)
    })
  }
}
