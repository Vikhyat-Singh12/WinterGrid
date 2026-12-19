import {
  type Reading,
  type PlanData,
  type Monitoring,
  hm,
  minute,
  iso,
  localDate,
} from '../../shared/dataModels'
import type { Context } from '../httpErrors'
import { analyzeOutdoor, analyzeRoad } from './tripAndActivityAnalysis'
import { analyzeTrip } from './tripShield'
import { summarize, weatherEvents, type Measures } from '../planning/forecastRanking'

function reading(
  label: string,
  m: Measures & { minVisibility?: number | null; weather?: string[]; code?: number | null },
  stale = false,
): Reading {
  const { pm25, pm10, temperature, wind, precipitation } = m
  return {
    label,
    weather: m.weather ?? weatherEvents(m.code),
    visibility: m.minVisibility ?? m.visibility,
    pm25,
    pm10,
    temperature,
    wind,
    precipitation,
    stale,
  }
}
const metrics = [
  ['visibility', 'Visibility', 'm', 500, -1],
  ['pm25', 'PM2.5', 'µg/m³', 10, 1],
  ['pm10', 'PM10', 'µg/m³', 20, 1],
  ['precipitation', 'Precipitation chance', '%', 20, 1],
  ['wind', 'Wind', 'km/h', 15, 1],
  ['temperature', 'Temperature', '°C', 5, -1],
] as const

// Compare the same sections on the saved schedule, not a newly suggested one.
export function compareReadings(previous: Reading[], current: Reading[]) {
  const changes: string[] = []
  for (const after of current) {
    const before = previous.find((p) => p.label === after.label)
    if (!before) continue
    if (after.stale) {
      if (!before.stale) changes.push(after.label + ' · Forecast is stale')
      continue
    }
    const differences = (after.weather ?? [])
      .filter((event) => !before.weather?.includes(event))
      .map((event) => event + ' newly forecast')
    for (const [key, label, unit, threshold, direction] of metrics) {
      const from = before[key],
        to = after[key]
      if (from == null) continue
      if (to == null) {
        differences.push(label + ' unavailable')
        continue
      }
      if (
        (to - from) * direction >= threshold ||
        (key === 'visibility' && from >= 500 && to < 500) ||
        (key === 'temperature' && from > 0 && to <= 0)
      )
        differences.push(
          label + ' ' + Number(from.toFixed(1)) + ' → ' + Number(to.toFixed(1)) + ' ' + unit,
        )
    }
    if (differences.length) changes.push(after.label + ' · ' + differences.join(', '))
  }
  return changes
}
const when = (time: string) => localDate(Date.parse(time)) + ' ' + hm(time) + ' IST'
export async function inspectPlan(input: PlanData['input'], c: Context, refresh = false) {
  const current: Reading[] = []
  let proposal: Monitoring['proposal']
  if ('stops' in input) {
    const r = await analyzeTrip(input, c, refresh)
    for (const s of r.baseline.steps) {
      const label = s.to ? s.to + ' · ' + s.name : 'Return · ' + s.name
      if (Date.parse(s.arrival) > c.now)
        s.sections.forEach((section, i) =>
          current.push(
            reading(
              'To ' + label + ' · section ' + (i + 1),
              section,
              section.reason === 'Stale forecast',
            ),
          ),
        )
      if (Date.parse(s.end) > c.now) {
        if (s.hour) current.push(reading(label + ' · arrival', s.hour, s.stale))
        if (s.activity) current.push(reading(label + ' · outdoors', s.activity, s.stale))
      }
    }
    if (r.best && r.best.id !== r.baseline.id) {
      const best = r.best,
        stops = best.order.map((i) => input.stops[i - 1])
      const remaining = best.steps.filter((s) => s.to && Date.parse(s.start) > c.now)
      const summary =
        (Date.parse(input.departure) <= c.now ? 'Remaining visits' : 'Depart ' + when(best.start)) +
        ' · ' +
        remaining.map((s) => s.name + ' ' + hm(s.visit)).join(' → ') +
        ' · Finish ' +
        when(best.end)
      proposal = {
        input: {
          ...input,
          departure: best.start,
          stops,
          flexibilityMin: Math.max(
            0,
            input.flexibilityMin -
              Math.round((Date.parse(best.start) - Date.parse(input.departure)) / minute),
          ),
        },
        summary,
      }
    }
    return { r, current, proposal, finish: r.baseline.end }
  }
  if ('mode' in input) {
    const r = await analyzeRoad(input, c, refresh)
    const route = r.baseline
    route.checkpoints.slice(1).forEach((stop, i) => {
      const parts = route.evidence.filter((e) => e.leg === i && Date.parse(e.to) > c.now)
      if (parts.length)
        current.push(
          reading(
            route.checkpoints[i].name + ' → ' + stop.name,
            summarize(parts),
            parts.some((p) => p.stale),
          ),
        )
    })
    const best = r.candidates.find((x) => x.id === r.recommendedId)
    if (
      best &&
      Date.parse(best.start) !== Date.parse(input.departure) &&
      Date.parse(input.departure) > c.now
    )
      proposal = {
        input: { ...input, departure: best.start },
        summary: 'Depart ' + when(best.start) + ' · Route ' + best.route + ' · Arrive ' + when(best.end),
      }
    return { r, current, proposal, finish: route.end }
  }
  const r = await analyzeOutdoor(input, c, refresh)
  const best = r.candidates.find((x) => x.id === r.recommendedId)
  current.push(
    reading(
      'Outdoor activity',
      r.baseline,
      r.baseline.evidence.some((e) => e.stale),
    ),
  )
  if (
    best &&
    Date.parse(best.start) !== Date.parse(input.desiredStart) &&
    Date.parse(input.desiredStart) > c.now
  )
    proposal = {
      input: { ...input, desiredStart: best.start },
      summary: 'Start ' + when(best.start) + ' · Finish ' + when(best.end),
    }
  return { r, current, proposal, finish: r.baseline.end }
}
export function nextCheck(now: number, finish: string, active: boolean) {
  return active && Date.parse(finish) > now
    ? iso(Math.min(Date.parse(finish), now + 30 * minute))
    : undefined
}
export function initialWatch(enabled: boolean): Monitoring {
  return { state: enabled ? 'active' : 'off', current: [], changes: [] }
}
