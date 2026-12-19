import {
  CalculateRoutesCommand,
  GeoRoutesClient,
  type Route as AmazonRoute,
} from '@aws-sdk/client-geo-routes'
import { GeoPlacesClient, SearchTextCommand } from '@aws-sdk/client-geo-places'
import { geo, point, type Point, type Place, type Road } from '../../shared/dataModels'
import {
  applyStepTiming,
  distance,
  sampleRoute,
  maxRoadRoutes,
  type Route,
} from '../planning/routeTiming'
import { check } from '../httpErrors'
export interface Routing {
  routes(q: Road): Promise<Route[]>
}
export interface Places {
  search(q: string): Promise<Place[]>
}
const fromGeo = ([lon, lat]: number[]) => point.parse({ lat, lon })
export function normalizeRoutes(rows: AmazonRoute[]) {
  const routes: Route[] = []
  for (const item of [...rows].sort(
    (a, b) => (a.Summary?.Duration ?? Infinity) - (b.Summary?.Duration ?? Infinity),
  )) {
    if (routes.length === maxRoadRoutes) break
    const line = item.Legs?.flatMap((l) => l.Geometry?.LineString || []).map(fromGeo) || []
    const duration = item.Summary?.Duration,
      metres = item.Summary?.Distance
    if (line.length < 2 || !duration || !metres) continue
    const sampled = sampleRoute(
      String.fromCharCode(65 + routes.length),
      line,
      duration / 60,
      metres / 1000,
    )
    const r = applyStepTiming(
      sampled,
      item.Legs?.flatMap((l) => l.VehicleLegDetails?.TravelSteps || []) || [],
    )
    if (
      !routes.some(
        (s) =>
          Math.abs(s.km - r.km) < 0.5 &&
          s.points.every((p, i) => r.points[i] && distance(p, r.points[i]) < 0.25),
      )
    )
      routes.push(r)
  }
  check(routes.length, 503, 'No usable road routes for these points.')
  return routes
}
export class LocationProvider implements Routing, Places {
  async routes(q: Road) {
    const res = await new GeoRoutesClient({ maxAttempts: 2 }).send(
      new CalculateRoutesCommand({
        Origin: geo(q.origin),
        Destination: geo(q.destination),
        DepartureTime: new Date(q.departure).toISOString(),
        LegGeometryFormat: 'Simple',
        MaxAlternatives: maxRoadRoutes - 1,
        TravelMode: 'Car',
        TravelStepType: 'TurnByTurn',
        LegAdditionalFeatures: ['Summary'],
      }),
    )
    return normalizeRoutes(res.Routes || [])
  }
  async ordered(points: Point[]): Promise<Route[]> {
    const res = await new GeoRoutesClient({ maxAttempts: 2 }).send(
      new CalculateRoutesCommand({
        Origin: geo(points[0]),
        Destination: geo(points.at(-1)!),
        Waypoints: points.slice(1, -1).map((p) => ({ Position: geo(p), PassThrough: false })),
        TravelMode: 'Car',
        LegGeometryFormat: 'Simple',
        LegAdditionalFeatures: ['Summary'],
        TravelStepType: 'TurnByTurn',
      }),
    )
    const legs = res.Routes?.[0]?.Legs
    check(
      legs && legs.length === points.length - 1,
      503,
      'Amazon Location could not connect every destination.',
    )
    return legs.map((leg, i) => {
      const overview = leg.VehicleLegDetails?.Summary?.Overview
      const line = leg.Geometry?.LineString?.map(fromGeo) || []
      check(
        overview?.Duration && overview.Distance && line.length > 1,
        503,
        'Missing road geometry or time for a trip leg.',
      )
      return applyStepTiming(
        sampleRoute('Leg ' + (i + 1), line, overview.Duration / 60, overview.Distance / 1000),
        leg.VehicleLegDetails?.TravelSteps || [],
      )
    })
  }
  async search(q: string) {
    const res = await new GeoPlacesClient({ maxAttempts: 2 }).send(
      new SearchTextCommand({
        QueryText: q,
        MaxResults: 6,
        Filter: { BoundingBox: [-180, -90, 180, 90] },
        IntendedUse: 'Storage',
      }),
    )
    return (res.ResultItems || [])
      .filter((x) => x.Position && x.Title)
      .map((x) => ({ ...fromGeo(x.Position!), name: x.Title! }))
  }
}
