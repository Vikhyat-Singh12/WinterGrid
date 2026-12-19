import { expect, it } from 'vitest'
import { iso, minute, type Outdoor, outdoor, outdoorLabel } from '../shared/dataModels'
import { rankActivityWindows, type Hour, type Series } from '../backend/planning/forecastRanking'

const t = Date.parse('2026-12-19T07:00:00+05:30')
const at = (minutes: number) => iso(t + minutes * minute)
const input: Outdoor = {
  activity: outdoorLabel,
  location: { lat: 32.24, lon: 77.19 },
  windowStart: at(0),
  desiredStart: at(0),
  windowEnd: at(105),
  durationMin: 45,
}
const meta = { provider: 'test', generatedAt: at(-30), dataMode: 'demo' as const }
const hour: Hour = {
  validAt: at(0),
  pm25: 12.1,
  pm10: 19.1,
  temperature: 3,
  visibility: 3000,
  wind: 0,
  precipitation: 0,
  humidity: 50,
  dew: 0,
  code: 0,
}
function series(next: Partial<Hour>): Series {
  return {
    source: 'test',
    point: input.location,
    quality: 'fresh',
    fetchedAt: at(-30),
    hours: [hour, { ...hour, validAt: at(60), ...next }],
  }
}
it('explains higher PM2.5 and PM10 when lower cold concern wins, keeping existing labels valid', () => {
  expect(outdoor.parse(input).activity).toEqual('Outdoor activities')
  expect(outdoor.parse({ ...input, activity: 'Walking' }).activity).toEqual('Walking')
  const result = rankActivityWindows(input, series({ pm25: 15.4, pm10: 23.6, temperature: 8.7 }), meta)
  const best = result.candidates.find((c) => c.id === result.recommendedId)!
  expect(best.start).toBe(at(60))
  expect(result.baseline.score?.toFixed(1)).toBe('20.8')
  expect(best.score?.toFixed(1)).toBe('14.6')
  expect(result.reasons.join(' ')).toMatch(
    /PM2.5 and PM10 are higher.*Warmer temperatures.*7.6 points.*1.3 points.*particles/,
  )
  expect(result.weights).toEqual({ particles: 60, cold: 20, weather: 10, visibility: 10 })
  for (const c of [result.baseline, ...result.candidates]) {
    expect(Object.values(c.points!).reduce((s, n) => s + n, 0)).toBeCloseTo(c.score!, 10)
  }
})
it('averages all six measurements by overlap and scores the dominant pollutant and weather input hour by hour', () => {
  const forecast = series({
    pm25: 1,
    pm10: 180,
    temperature: 12,
    visibility: 900,
    wind: 0,
    precipitation: 60,
  })
  Object.assign(forecast.hours[0], { wind: 18, pm25: 75, pm10: 12 })
  const result = rankActivityWindows({ ...input, desiredStart: at(30) }, forecast, meta)
  const c = result.baseline
  expect(c.evidence.map((x) => x.minutes)).toEqual([30, 15])
  expect(c).toMatchObject({
    temperature: 6,
    visibility: 2300,
    minVisibility: 900,
    wind: 12,
    precipitation: 20,
    pm10: 68,
  })
  expect(c.pm25).toBeCloseTo(151 / 3)
  expect(c.points?.particles).toBeCloseTo(32)
  expect(c.points?.weather).toBeCloseTo(4)
  expect(c.points?.visibility).toBeCloseTo(5.5 / 3)
})
it('withholds comparisons for stale or incomplete inputs and distinguishes tied windows', () => {
  const s = series({})
  expect(rankActivityWindows(input, s, meta).reasons.join(' ')).toMatch(/earliest/)
  s.hours[0].wind = null
  const missing = rankActivityWindows(input, s, meta)
  expect(missing.baseline.points).toBeNull()
  expect(missing.baseline.wind).toBeNull()
  expect(missing.reasons.join(' ')).toContain('Missing forecast inputs')
  const stale = rankActivityWindows(input, { ...s, quality: 'stale' }, meta)
  expect(stale.recommendedId).toBeNull()
  expect(stale.candidates.every((c) => c.score === null && c.points === null)).toBe(true)
})
