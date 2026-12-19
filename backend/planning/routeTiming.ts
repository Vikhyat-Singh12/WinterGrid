import { minute, type Point } from '../../shared/dataModels'
export type Stop = Point & { name: string; dwell?: number; via?: boolean }
export type Route = {
  id: string
  km: number
  minutes: number
  points: Stop[]
  legs: number[]
  shape: Point[][]
  coarse?: boolean
  estimated?: boolean
  viaPoint?: boolean
}
export const maxRouteDetourMinutes = 90
export const maxRoadRoutes = 4

/** Apply the driving-time cap before requesting forecasts, independently of departure delays. */
export function eligibleRoadRoutes(routes: Route[]) {
  const sorted = [...routes].sort((a, b) => a.minutes - b.minutes || a.km - b.km)
  if (!sorted.length) throw Error('No driving routes available')
  return sorted
    .filter((r) => r.minutes <= sorted[0].minutes + maxRouteDetourMinutes)
    .slice(0, maxRoadRoutes)
}

export const distance = (a: Point, b: Point) => {
  const r = Math.PI / 180
  return (
    12742 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
            Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2,
        ),
      ),
    )
  )
}
export function sampleRoute(id: string, line: Point[], duration: number, km: number) {
  if (line.length < 2 || duration <= 0 || km <= 0) throw Error('Invalid route')
  const length = line.slice(1).reduce((s, b, i) => s + distance(line[i], b), 0)
  if (!length) throw Error('Empty geometry')
  const count = Math.min(24, Math.max(2, Math.ceil(length / 16)))
  const points: Stop[] = [{ ...line[0], name: 'Start' }],
    shape: Point[][] = []
  let d = 0,
    part = [line[0]]
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      len = distance(a, b)
    while (len && points.length < count && d + len >= (length * points.length) / count) {
      const f = ((length * points.length) / count - d) / len
      const m = { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f }
      points.push({ ...m, name: 'Checkpoint ' + points.length })
      shape.push([...part, m])
      part = [m]
    }
    part.push(b)
    d += len
  }
  shape.push(part)
  points.push({ ...line.at(-1)!, name: 'Finish' })
  return {
    id,
    km,
    minutes: duration,
    points,
    shape,
    legs: shape.map(() => duration / count),
    coarse: length / count > 20,
    estimated: true,
  } satisfies Route
}
export function estimateArrivalTimes(r: Route, start: number) {
  let t = start
  return r.points.map((point, i) => {
    const arrival = t
    t += ((point.dwell || 0) + (r.legs[i] || 0)) * minute
    return arrival
  })
}

// Distribute each provider step over only the checkpoint spans it overlaps.
// Keep the estimated fallback if the provider omitted times or distances.
export function applyStepTiming(route: Route, steps: { Distance?: number; Duration?: number }[]): Route {
  const moving = steps.filter((s) => s.Distance || s.Duration)
  if (
    moving.length < 2 ||
    moving.some((s) => !s.Distance || s.Distance <= 0 || !s.Duration || s.Duration <= 0)
  )
    return route
  const total = moving.reduce((n, s) => n + s.Distance!, 0)
  const seconds = moving.reduce((n, s) => n + s.Duration!, 0)
  if (
    Math.abs(total - route.km * 1000) > Math.max(10, total * 0.02) ||
    Math.abs(seconds - route.minutes * 60) > Math.max(2, seconds * 0.02)
  )
    return route
  const legs = route.legs.map((_, i) => {
    const from = (i * total) / route.legs.length,
      to = ((i + 1) * total) / route.legs.length
    let length = 0,
      t = 0
    for (const step of moving) {
      const end = length + step.Distance!
      const overlap = Math.max(0, Math.min(to, end) - Math.max(from, length))
      t += (overlap / step.Distance!) * step.Duration!
      length = end
    }
    return (t / seconds) * route.minutes
  })
  return { ...route, legs, estimated: false }
}
