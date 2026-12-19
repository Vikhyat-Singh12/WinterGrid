import { iso, key, minute, type Provider, type Point, type Road } from '../../shared/dataModels'
import { type Measures, policy, score, scoreDetails, factorWeights, type Use } from './scoringPolicy'
import { explainOutdoor, windowPoints } from './outdoorScoreBreakdown'
import {
  estimateArrivalTimes,
  eligibleRoadRoutes,
  maxRouteDetourMinutes,
  type Route,
} from './routeTiming'
export * from './routeTiming'
export * from './scoringPolicy'
export type Hour = Measures & {
  validAt: string
  daylight?: boolean | null
  humidity: number | null
  code: number | null
  dew: number | null
}
export type CurrentConditions = Omit<Hour, 'validAt'> & {
  weatherAt?: string
  airAt?: string
  daylight: boolean | null
}
export type Series = {
  current?: CurrentConditions
  point: Point
  weatherPoint?: Point
  airPoint?: Point
  source: string
  fetchedAt: string
  airFetchedAt?: string
  quality: 'fresh' | 'partial' | 'stale' | 'missing'
  hours: Hour[]
}
export type Grid = Record<string, Series>
export const units = {
  temperature: '°C',
  dew: '°C',
  humidity: '%',
  wind: 'km/h',
  visibility: 'm',
  precipitation: '%',
  pm25: 'µg/m³',
  pm10: 'µg/m³',
  code: 'WMO',
}
// Group forecast codes for monitoring independently of the numeric score.
export function weatherEvents(...codes: (number | null | undefined)[]) {
  const events = new Set<string>()
  for (const code of codes) {
    if (code == null) continue
    if (code >= 95) events.add('Thunderstorm')
    else if ([56, 57, 66, 67].includes(code)) events.add('Freezing precipitation')
    else if ([65, 82].includes(code)) events.add('Heavy rain')
    else if ((code >= 71 && code <= 77) || [85, 86].includes(code)) events.add('Snow')
    else if ([45, 48].includes(code)) events.add('Fog')
  }
  return [...events]
}
const hour = 60 * minute
export function lookupForecast(s: Series | undefined, t: number) {
  return s?.hours.find((h) => Date.parse(h.validAt) <= t && t < Date.parse(h.validAt) + hour)
}
export const condition = (h?: Hour) =>
  !h
    ? 'Unknown'
    : h.code === 45 || h.code === 48
      ? 'Fog forecast'
      : h.visibility == null
        ? 'Visibility unknown'
        : h.visibility < policy.flag
          ? 'Reduced visibility forecast'
          : 'No visibility flag'
export function intervals(
  start: number,
  end: number,
  a: Series | undefined,
  b = a,
  use: Use = 'road',
  p = policy,
) {
  const list = []
  for (let t = start; t < end - 0.1;) {
    const x = lookupForecast(a, t),
      y = lookupForecast(b, t)
    const next = Math.min(
      end,
      ...[a, b].flatMap((s) => s?.hours.map((h) => Date.parse(h.validAt)).filter((n) => n > t) || []),
      ...[x, y].map((h) => (h ? Date.parse(h.validAt) + hour : Infinity)),
    )
    function pair(k: keyof Measures, combine = Math.max) {
      const v = x?.[k],
        w = y?.[k]
      return v == null || w == null ? null : combine(v, w)
    }
    const m = {
      visibility: pair('visibility', Math.min),
      pm25: pair('pm25'),
      pm10: pair('pm10'),
      temperature: pair('temperature', Math.min),
      wind: pair('wind'),
      precipitation: pair('precipitation'),
    }
    const stale = a?.quality === 'stale' || b?.quality === 'stale'
    const details = stale ? null : scoreDetails(m, use, p)
    list.push({
      ...m,
      weather: weatherEvents(x?.code, y?.code),
      from: iso(t),
      to: iso(next),
      hours: [...new Set([x?.validAt, y?.validAt])],
      minutes: (next - t) / minute,
      score: details?.score ?? null,
      ...(use === 'outdoor' && { points: details?.points ?? null }),
      flag: m.visibility != null && m.visibility < p.flag,
      stale,
    })
    t = next
  }
  return list
}
export function summarize(parts: ReturnType<typeof intervals>, hardMin = 0) {
  const minutes = parts.reduce((s, i) => s + i.minutes, 0)
  function mean(field: 'score' | keyof Measures) {
    return !minutes || parts.some((i) => i[field] == null)
      ? null
      : parts.reduce((s, i) => s + i[field]! * i.minutes, 0) / minutes
  }
  const concern = mean('score')
  const flagged = parts.reduce((s, i) => s + (i.flag ? i.minutes : 0), 0)
  const visibility = mean('visibility')
  const minVisibility = visibility === null ? null : Math.min(...parts.map((i) => i.visibility!))
  const excluded = minVisibility != null && minVisibility < hardMin
  const status =
    concern == null ? 'INSUFFICIENT_DATA' : excluded ? 'EXCLUDED' : flagged ? 'REVIEW_REQUIRED' : 'OK'
  const reason =
    concern == null
      ? parts.some((i) => i.stale)
        ? 'Stale forecast'
        : 'Missing forecast inputs'
      : excluded
        ? 'Below policy minimum'
        : flagged
          ? 'Reduced visibility forecast'
          : 'No flagged intervals'
  return {
    minutes,
    weather: [...new Set(parts.flatMap((p) => p.weather))],
    score: concern,
    pm25: mean('pm25'),
    pm10: mean('pm10'),
    temperature: mean('temperature'),
    visibility,
    wind: mean('wind'),
    precipitation: mean('precipitation'),
    minVisibility,
    flagged,
    status,
    reason,
  }
}
export function evaluateRoute(r: Route, start: number, grid: Grid, use: Use = 'road', p = policy) {
  const times = estimateArrivalTimes(r, start)
  const checkpoints = r.points.map((v, i) => {
    const s = grid[key(v)],
      h = lookupForecast(s, times[i])
    return {
      name: v.name,
      via: v.via,
      arrival: iso(times[i]),
      hour: h,
      condition: condition(h),
      source: s?.source,
      quality: s?.quality,
      fetchedAt: s?.fetchedAt,
      airFetchedAt: s?.airFetchedAt,
    }
  })
  const evidence = r.points.slice(0, -1).flatMap((v, i) => {
    const a = grid[key(v)],
      b = grid[key(r.points[i + 1])],
      leave = times[i] + (v.dwell || 0) * minute
    return [
      ...intervals(times[i], leave, a, a, use, p),
      ...intervals(leave, times[i + 1], a, b, use, p),
    ].map((x) => ({ ...x, leg: i }))
  })
  const result = summarize(evidence, p.hardMin)
  if (checkpoints.some((c) => !c.hour || score(c.hour, use, p) == null || c.quality === 'stale')) {
    result.status = 'INSUFFICIENT_DATA'
    result.score = null
    result.reason = checkpoints.some((c) => c.quality === 'stale')
      ? 'Stale forecast'
      : 'Missing checkpoint forecast'
  }
  return {
    ...result,
    id: r.id + '-' + start,
    route: r.id,
    start: iso(start),
    end: iso(times.at(-1)!),
    km: r.km,
    checkpoints,
    evidence,
  }
}
export type Journey = ReturnType<typeof evaluateRoute>
export function compare(a: Journey, b: Journey) {
  return (
    +(a.status !== 'OK') - +(b.status !== 'OK') ||
    a.flagged - b.flagged ||
    Number(a.score) - Number(b.score) ||
    a.minutes - b.minutes ||
    a.start.localeCompare(b.start) ||
    a.km - b.km
  )
}
export function explainDecision(a: Journey, b?: Journey) {
  if (!b) return ['Manual review required. No departure has a complete, unflagged forecast.']
  const delay = (Date.parse(b.start) - Date.parse(a.start)) / minute,
    extra = b.minutes - a.minutes
  const durationDifference =
    Math.abs(extra) < 1
      ? Math.max(1, Math.round(Math.abs(extra) * 60)) + ' sec'
      : Number(Math.abs(extra).toFixed(1)) + ' min'
  const when = delay ? 'Leave ' + delay + ' min later.' : 'Keep your departure time.'
  if (a.id === b.id) return ['Keep your original plan. No other eligible option ranks higher.']
  const change =
    a.flagged === b.flagged
      ? 'Flagged travel stays at ' + Math.round(b.flagged) + ' min.'
      : 'Flagged travel drops from ' + Math.round(a.flagged) + ' to ' + Math.round(b.flagged) + ' min.'
  return [
    when,
    a.score == null ? 'The original forecast is incomplete.' : change,
    extra
      ? 'The trip takes ' + durationDifference + (extra > 0 ? ' longer.' : ' less.')
      : 'Journey duration stays the same.',
  ]
}
export const diffPlans = (a: { recommendedId: string | null; status: string }, b: typeof a) =>
  a.status !== b.status || a.recommendedId !== b.recommendedId
export function envelope<T extends { id: string; status: string }>(
  meta: Provider,
  baseline: T,
  candidates: T[],
  winner: T | undefined,
  reasons: string[],
  tradeOffs: string[] = [],
  warnings: string[] = [],
) {
  const unknown = candidates.filter((c) => c.status === 'INSUFFICIENT_DATA').length
  return {
    ...meta,
    baseline,
    candidates,
    policyVersion: policy.version,
    units,
    status: winner ? 'OK' : 'REVIEW_REQUIRED',
    recommendedId: winner?.id ?? null,
    reasons,
    tradeOffs,
    warnings,
    coverage: { unknown, total: candidates.length },
  }
}
export function rankJourneys(input: Road, available: Route[], grid: Grid, meta: Provider, p = policy) {
  const routes = eligibleRoadRoutes(available)
  const start = Date.parse(input.departure),
    last = Date.parse(input.latestDeparture)
  const candidates: (Journey & { extraMinutes: number })[] = []
  for (let t = start; t <= Math.min(last, start + 180 * minute); t += 30 * minute) {
    for (const r of routes) {
      candidates.push({
        ...evaluateRoute(r, t, grid, 'road', p),
        minutes: r.minutes,
        extraMinutes: r.minutes - routes[0].minutes,
      })
    }
  }
  const baseline = candidates[0]
  const valid = candidates.filter((c) => c.status === 'OK').sort(compare)
  const winner = valid[0],
    requested = valid.find((c) => c.start === iso(start))
  const tied =
    routes.length > 1 &&
    winner?.id === baseline.id &&
    candidates
      .slice(1, routes.length)
      .every(
        (c) =>
          c.score !== null &&
          baseline.score !== null &&
          Math.abs(c.score - baseline.score) < 1e-9 &&
          c.minVisibility === baseline.minVisibility,
      )
  return {
    ...envelope(
      meta,
      baseline,
      candidates,
      winner,
      explainDecision(baseline, winner),
      tied ? ['The model cannot distinguish the routes. Prefer the shorter journey.'] : [],
      [
        'Travel time held constant across scenarios',
        ...(routes.some((r) => r.estimated) ? ['Distance-proportional ETA estimates'] : []),
        ...(routes.some((r) => r.coarse) ? ['Coarse sampling over 20 km'] : []),
      ],
    ),
    routes,
    maxRouteDetourMinutes,
    requestedId: requested?.id ?? null,
  }
}
export type RoadResult = ReturnType<typeof rankJourneys>
import type { Outdoor } from '../../shared/dataModels'
export function rankActivityWindows(body: Outdoor, s: Series | undefined, meta: Provider, p = policy) {
  const start = Date.parse(body.windowStart),
    end = Date.parse(body.windowEnd),
    original = Date.parse(body.desiredStart),
    d = body.durationMin * minute
  function evaluate(t: number) {
    const evidence = intervals(t, t + d, s, s, 'outdoor', p)
    const result = summarize(evidence, p.hardMin)
    if (t + d > end) {
      result.status = 'EXCLUDED'
      result.reason = 'Activity ends outside the window'
    }
    return {
      ...result,
      id: iso(t),
      start: iso(t),
      end: iso(t + d),
      points: windowPoints(evidence),
      evidence,
    }
  }
  const baseline = evaluate(original),
    times = new Set<number>()
  for (let t = start; t + d <= end; t += 15 * minute) times.add(t)
  if (original + d <= end) times.add(original)
  const candidates = [...times].sort((a, b) => a - b).map(evaluate)
  const valid = candidates
    .filter((c) => c.status === 'OK' && Date.parse(c.start) >= Date.parse(meta.generatedAt))
    .sort((a, b) => a.score! - b.score! || a.start.localeCompare(b.start))
  const best = valid[0]
  const shift = best ? (Date.parse(best.start) - original) / minute : 0
  const reasons = best
    ? explainOutdoor(baseline, best, best.score === valid[1]?.score)
    : [
        times.size
          ? 'Manual review required. Check forecast gaps and flags.'
          : 'No full activity fits in this window.',
      ]
  return {
    ...envelope(
      meta,
      baseline,
      candidates,
      best,
      reasons,
      shift ? [`Start ${Math.abs(shift)} minutes ${shift > 0 ? 'later' : 'earlier'}.`] : [],
      ['Regional hourly model · 15-minute start choices'],
    ),
    weights: factorWeights('outdoor', p),
    visibilityFlag: p.flag,
  }
}
export type AirResult = ReturnType<typeof rankActivityWindows>
