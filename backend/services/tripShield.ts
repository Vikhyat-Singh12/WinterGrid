import { type Trip, type Point, key } from '../../shared/dataModels'
import { meta, openMeteo, publicLocation, range, useAmazon } from './tripAndActivityAnalysis'
import { LocationProvider } from '../aws/amazonLocation'
import { type Context, check } from '../httpErrors'
import { type Route, distance, sampleRoute } from '../planning/routeTiming'
import { optimizeTrip, type Matrix } from '../planning/tripOptimizer'
import { simulated } from '../demo/simulatedForecasts'

// Each pair appears once in each direction. The depot connects the round
// trips, so OSRM can return the directed matrix in a single ordered request.
export function matrixWalk(n: number) {
  const path = [0]
  for (let i = 1; i < n; i++) {
    path.push(i)
    for (let j = i + 1; j < n; j++) path.push(j, i)
    path.push(0)
  }
  return path
}
export async function roadMatrix(points: Point[], c: Context, returnToStart: boolean) {
  const matrix: Matrix = points.map(() => [])
  const walk = points.length === 2 && !returnToStart ? [0, 1] : matrixWalk(points.length)
  const path = walk.map((i) => points[i])
  const legs: Route[] = []
  if (c.mode === 'demo') {
    for (const [i, p] of path.slice(1).entries()) {
      const km = distance(path[i], p) * 1.25
      legs.push(sampleRoute('Demo', [path[i], p], Math.max(1, km * 1.7), km))
    }
  } else {
    const provider = useAmazon(c) ? new LocationProvider() : publicLocation
    const size = useAmazon(c) ? 20 : walk.length
    for (let i = 0; i < path.length - 1; i += size)
      legs.push(...(await provider.ordered(path.slice(i, i + size + 1))))
  }
  check(legs.length === walk.length - 1, 503, 'Incomplete road matrix. Please retry.')
  legs.forEach((r, i) => {
    matrix[walk[i]][walk[i + 1]] = r
  })
  return matrix
}
export async function analyzeTrip(input: Trip, c: Context, monitoring = false) {
  if (!monitoring) range(input.departure, c)
  const points = [input.origin, ...input.stops.map((s) => s.location)]
  const matrix = await roadMatrix(points, c, input.returnToStart)
  const nodes = [...points, ...matrix.flat().flatMap((r) => r.points)]
  const grid =
    c.mode === 'demo'
      ? Object.fromEntries(nodes.map((p) => [key(p), simulated(p, c.scenario)]))
      : await openMeteo.grid(nodes, c.now)
  return optimizeTrip(
    input,
    matrix,
    grid,
    meta(c, useAmazon(c) ? 'Amazon Location' : 'OSRM · © OpenStreetMap contributors'),
  )
}
