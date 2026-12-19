import { iso, key, minute, hm, type Trip, type Provider, type Point } from '../../shared/dataModels'
import {
  evaluateRoute,
  intervals,
  summarize,
  lookupForecast,
  score,
  policy,
  units,
  type Hour,
  type Grid,
  type Route,
} from './forecastRanking'

export type Matrix = Route[][]
export type Conditions = ReturnType<typeof summarize>
export type TripStep = {
  from: number
  to: number
  name: string
  start: string
  arrival: string
  visit: string
  end: string
  km: number
  minutes: number
  drive: Conditions
  activity?: Conditions
  hour?: Hour
  stale: boolean
  sections: Conditions[]
}
export type Itinerary = {
  id: string
  order: number[]
  start: string
  end: string
  minutes: number
  km: number
  waiting: number
  exposure: number | null
  flagged: number
  cost: number | null
  issues: string[]
  steps: TripStep[]
}
function* permutations(list: number[]): Generator<number[]> {
  if (!list.length) {
    yield []
    return
  }
  for (const i of list) for (const rest of permutations(list.filter((j) => j !== i))) yield [i, ...rest]
}
export function optimizeTrip(input: Trip, matrix: Matrix, grid: Grid, meta: Provider) {
  const departure = Date.parse(input.departure)
  const now = Date.parse(meta.generatedAt)
  const original = input.stops.map((_, i) => i + 1)
  const deadline = Date.parse(input.returnBy)
  const drives = new Map<string, { drive: Conditions; sections: Conditions[] }>()
  function build(order: number[], start: number): Itinerary {
    const issues: string[] = [],
      steps: TripStep[] = []
    let t = start,
      from = 0,
      km = 0,
      minutes = 0,
      waiting = 0,
      exposure = 0,
      flagged = 0,
      complete = true
    function count(summary: Conditions) {
      if (summary.score == null) complete = false
      else exposure += (summary.score * summary.minutes) / 100
      flagged += summary.flagged
    }
    for (const to of input.returnToStart ? [...order, 0] : order) {
      const stop = input.stops[to - 1]
      const name = stop?.name ?? input.originName ?? 'Starting point'
      const road = matrix[from][to]
      const k = from + '-' + to + '-' + t
      let info = drives.get(k)
      if (!info) {
        const route = evaluateRoute(road, t, grid)
        const drive = summarize(route.evidence)
        if (route.score === null) drive.score = null
        info = {
          drive,
          sections: road.legs.map((_, i) => summarize(route.evidence.filter((e) => e.leg === i))),
        }
        drives.set(k, info)
      }
      if (t + road.minutes * minute > now) count(info.drive)
      minutes += road.minutes
      km += road.km
      const arrival = t + Math.round(road.minutes * minute)
      let visit = arrival
      if (stop?.opensAt) visit = Math.max(visit, Date.parse(stop.opensAt))
      if (stop?.appointment) {
        const fixed = Date.parse(stop.appointment)
        if (visit > fixed) issues.push(name + ' cannot meet the ' + hm(fixed) + ' appointment.')
        visit = Math.max(visit, fixed)
      }
      const end = visit + (stop?.durationMin ?? 0) * minute
      if (stop?.closesAt && end > Date.parse(stop.closesAt))
        issues.push(name + ' would finish after closing.')
      waiting += (visit - arrival) / minute
      const series = grid[key(stop?.location ?? input.origin)]
      const hour = lookupForecast(series, arrival)
      if (arrival >= now && (!hour || score(hour, 'road') == null || series?.quality === 'stale'))
        complete = false
      const activity = stop?.outdoor
        ? summarize(intervals(Math.max(visit, now), end, series, series, 'outdoor'))
        : undefined
      if (activity && end > now) count(activity)
      steps.push({
        from,
        to,
        name,
        start: iso(t),
        arrival: iso(arrival),
        visit: iso(visit),
        end: iso(end),
        km: road.km,
        minutes: road.minutes,
        ...info,
        hour,
        activity,
        stale: series?.quality === 'stale',
      })
      from = to
      t = end
    }
    if (t > deadline)
      issues.push(
        'The ' +
          (input.returnToStart ? 'return' : 'last visit') +
          ' misses the deadline by ' +
          Math.ceil((t - deadline) / minute) +
          ' min.',
      )
    const cost = complete
      ? exposure + minutes * 0.25 + km * 0.1 + waiting * 0.03 + ((start - departure) / minute) * 0.02
      : null
    return {
      id: order.join('-') + '@' + start,
      order,
      start: iso(start),
      end: iso(t),
      minutes,
      km,
      waiting,
      exposure: complete ? exposure : null,
      flagged,
      cost,
      issues,
      steps,
    }
  }
  const baseline = build(original, departure)
  const options: Itinerary[] = []
  // In-progress trips keep the legs already started in their original order.
  const locked = baseline.steps.filter((s) => s.to && Date.parse(s.start) <= now).length
  const starts = new Set([0, locked ? 0 : input.flexibilityMin])
  for (let d = 15; !locked && d < input.flexibilityMin; d += 15) starts.add(d)
  let total = 0,
    unknown = 0,
    feasible = 0
  for (const remaining of permutations(original.slice(locked))) {
    const order = [...original.slice(0, locked), ...remaining]
    for (const delay of starts) {
      const plan =
        delay === 0 && order.every((n, i) => n === i + 1)
          ? baseline
          : build(order, departure + delay * minute)
      total++
      if (plan.issues.length) continue
      feasible++
      if (plan.cost === null) {
        unknown++
        continue
      }
      if (!plan.flagged) options.push(plan)
    }
  }
  options.sort((a, b) => a.cost! - b.cost! || a.minutes - b.minutes || a.start.localeCompare(b.start))
  const best = options[0]
  const reasons: string[] = []
  if (!feasible)
    reasons.push(
      'No order meets every time constraint. In your original order, ' +
        baseline.issues.join(' ') +
        ' Try an earlier start, shorter visits or a later deadline.',
    )
  else if (!best)
    reasons.push(
      unknown === feasible
        ? 'No feasible schedule has complete fresh forecasts. Try an earlier date within forecast coverage or retry later.'
        : 'All fully forecast schedules include reduced visibility. Review the timings before travelling.',
    )
  else {
    if (best.id === baseline.id)
      reasons.push('Keep your original order and departure. No eligible schedule scores better.')
    else {
      if (best.start !== baseline.start)
        reasons.push(
          'Depart at ' + hm(best.start) + ' IST to fit visits around the forecast and opening times.',
        )
      if (best.order.join() !== original.join())
        reasons.push('Visit ' + best.order.map((n) => input.stops[n - 1].name).join(' → ') + '.')
      if (baseline.issues.length)
        reasons.push('This order meets the time constraints. ' + baseline.issues.join(' '))
      if (baseline.flagged)
        reasons.push('Avoids ' + Math.ceil(baseline.flagged) + ' min of flagged visibility.')
      if (baseline.exposure == null) reasons.push('Your original trip lacks complete forecast coverage.')
      else
        reasons.push(
          'Forecast exposure ' +
            (best.exposure! <= baseline.exposure ? 'decreases by ' : 'increases by ') +
            Math.abs(best.exposure! - baseline.exposure).toFixed(1) +
            ' weighted min.',
        )
      reasons.push(
        Math.abs(best.minutes - baseline.minutes).toFixed(1) +
          ' min ' +
          (best.minutes <= baseline.minutes ? 'less' : 'more') +
          ' driving and ' +
          Math.abs(best.km - baseline.km).toFixed(1) +
          ' km ' +
          (best.km <= baseline.km ? 'shorter.' : 'longer.'),
      )
    }
  }
  const display = best ?? baseline
  const shape: Point[][] = display.steps.map((s) => matrix[s.from][s.to].shape.flat())
  const seen = new Set<string>()
  const candidates = options
    .filter((o) => {
      const id = o.order.join()
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    .slice(0, 4)
    .map(({ order, start, end, minutes, km, exposure, id }) => ({
      order,
      start,
      end,
      minutes,
      km,
      exposure,
      id,
    }))
  return {
    ...meta,
    policyVersion: policy.version,
    units,
    baseline,
    best: best ?? null,
    shape,
    candidates,
    coverage: { total, feasible, unknown, eligible: options.length },
    reasons,
    status: best ? 'OK' : 'REVIEW_REQUIRED',
    recommendedId: best?.id ?? null,
    tradeOffs: [],
    warnings: [
      'Driving times are estimates. Waiting and indoor visits count as sheltered',
      ...(unknown ? ['Some schedules have missing or stale forecasts.'] : []),
    ],
  }
}
export type TripResult = ReturnType<typeof optimizeTrip>
