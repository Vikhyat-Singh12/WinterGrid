import {
  type Road,
  iso,
  key,
  minute,
  type Point,
  type Outdoor,
  forecastDays,
} from '../../shared/dataModels'
import {
  eligibleRoadRoutes,
  rankJourneys,
  rankActivityWindows,
  units,
} from '../planning/forecastRanking'
import { synthetic, roadGrid, simulated } from '../demo/simulatedForecasts'
import { places } from '../../shared/demoUsersAndPlaces'
import { OpenMeteo } from '../providers/openMeteo'
import { LocationProvider } from '../aws/amazonLocation'
import { PublicLocation } from '../providers/photonAndOsrm'
import { check, type Context } from '../httpErrors'
export const openMeteo = new OpenMeteo()
export const publicLocation = new PublicLocation()
const amazon = new LocationProvider()
export const useAmazon = (c: Context) => c.mode === 'aws' && process.env.ROUTE_PROVIDER === 'amazon'
export function range(start: string, c: Context) {
  const t = Date.parse(start)
  const end =
    c.mode === 'demo'
      ? c.now + 72 * 60 * minute
      : (Math.floor(c.now / 86400000) + forecastDays) * 86400000
  check(t >= c.now, 400, 'Choose a future time in IST.')
  check(t < end, 400, 'Outside provider forecast coverage. Choose an earlier date.')
}
export function meta(c: Context, source?: string) {
  return {
    generatedAt: iso(c.now),
    provider:
      c.mode === 'demo'
        ? 'WinterGrid simulation'
        : [source, 'Open-Meteo / CAMS'].filter(Boolean).join(' · '),
    dataMode: c.mode,
  }
}
export async function analyzeRoad(body: Road, c: Context, monitoring = false) {
  if (!monitoring) range(body.departure, c)
  check(key(body.origin) !== key(body.destination), 400, 'Select distinct points.')
  if (!monitoring) range(body.latestDeparture, c)
  const { routes, warnings } =
    c.mode !== 'demo' && !useAmazon(c)
      ? await publicLocation.routeOptions(body)
      : {
          routes: eligibleRoadRoutes(c.mode === 'demo' ? synthetic(body) : await amazon.routes(body)),
          warnings: [],
        }

  const grid =
    c.mode === 'demo'
      ? roadGrid(routes, c.scenario)
      : await openMeteo.grid(
          routes.flatMap((r) => r.points),
          c.now,
        )
  const result = rankJourneys(
    body,
    routes,
    grid,
    meta(c, useAmazon(c) ? 'Amazon Location' : 'OSRM · © OpenStreetMap contributors'),
  )
  result.warnings.push(...warnings)
  return result
}
export async function forecast(p: Point, c: Context, current = false) {
  const series =
    c.mode === 'demo' ? simulated(p, c.scenario) : (await openMeteo.grid([p], c.now, current))[key(p)]
  return { ...series, units }
}
export async function analyzeOutdoor(body: Outdoor, c: Context, monitoring = false) {
  if (!monitoring) range(body.windowStart, c)
  return rankActivityWindows(body, await forecast(body.location, c), meta(c))
}
export function search(q: string, c: Context) {
  const term = q.trim()
  check(
    term.length >= 2 && term.length <= 120 && !/[@\r\n]|\d{8,}/.test(term),
    400,
    'Enter a public place name without contact details.',
  )
  if (c.mode === 'demo') return places.filter((p) => p.name.toLowerCase().includes(term.toLowerCase()))
  return (useAmazon(c) ? amazon : publicLocation).search(term)
}
