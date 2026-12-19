import { z } from 'zod'
import { key, iso, minute, forecastDays, type Point } from '../../shared/dataModels'
import { type Series, type Grid, type Hour } from '../planning/forecastRanking'
import { store, type Key } from '../database/dataStore'
import { check, Problem } from '../httpErrors'
const fields = {
  weather:
    'temperature_2m,relative_humidity_2m,dew_point_2m,visibility,weather_code,wind_speed_10m,precipitation_probability',
  air: 'pm2_5,pm10',
}
const urls = {
  weather: 'https://api.open-meteo.com/v1/forecast',
  air: 'https://air-quality-api.open-meteo.com/v1/air-quality',
}
type Kind = keyof typeof fields
const raw = z.object({
  latitude: z.number(),
  longitude: z.number(),
  current: z.record(z.string(), z.number().nullable()).optional(),
  hourly: z.record(z.string(), z.array(z.number().nullable())),
})
type Raw = z.infer<typeof raw>
type Cache = { raw: Raw; at: number }
type Entry = Cache & { stale: boolean }
export interface ForecastSource {
  grid(points: Point[], now: number): Promise<Grid>
}
export async function request(url: URL, send = fetch, timeout = 3500) {
  for (let n = 0; n < 3; n++) {
    let res: Response
    try {
      res = await send(url, { signal: AbortSignal.timeout(timeout), redirect: 'error' })
    } catch {
      if (n === 2) break
      await wait(150 * 2 ** n)
      continue
    }
    if (res.ok) return await res.json()
    if (res.status === 429) {
      const retry = res.headers.get('retry-after')
      const ms = retry
        ? Number.isFinite(+retry)
          ? Number(retry) * 1000
          : Date.parse(retry) - Date.now()
        : 1000
      if (n || ms > 1500 || !Number.isFinite(ms))
        throw new Problem(429, 'Forecast request limit reached.')
      await wait(Math.max(ms, 100))
      continue
    }
    if (res.status < 500) break
    await wait(150 * 2 ** n)
  }
  throw new Problem(503, 'Forecast provider unavailable.')
}
const wait = (n: number) => new Promise((resolve) => setTimeout(resolve, n))
const cacheKey = (kind: Kind, p: Point, current: boolean): Key => ({
  table: 'Forecasts',
  pk: 'OM#' + kind + '#' + key(p),
  sk:
    (current ? 'current-hourly-daylight#' : '') + fields[kind] + '#GMT#' + forecastDays + 'd#kmh#metric',
})
export class OpenMeteo implements ForecastSource {
  constructor(private send = fetch) {}
  async load(kind: Kind, points: Point[], now: number, current = false) {
    const ttl = current
      ? 10 * minute
      : Number(kind === 'air' ? process.env.AIR_TTL_MIN || 90 : process.env.WEATHER_TTL_MIN || 30) *
        minute
    const out: Record<string, Entry> = {},
      need: Point[] = []
    await Promise.all(
      points.map(async (p) => {
        const saved = (await store.get<Cache>(cacheKey(kind, p, current)))?.value
        if (saved && now - saved.at < 86400000) out[key(p)] = { ...saved, stale: now - saved.at >= ttl }
        if (!out[key(p)] || out[key(p)].stale) need.push(p)
      }),
    )
    for (let i = 0; i < need.length; i += 12) {
      const batch = need.slice(i, i + 12)
      const url = new URL(urls[kind])
      url.search = new URLSearchParams({
        latitude: batch.map((p) => p.lat.toFixed(5)).join(','),
        longitude: batch.map((p) => p.lon.toFixed(5)).join(','),
        hourly: fields[kind] + (current && kind === 'weather' ? ',is_day' : ''),
        ...(current ? { current: fields[kind] + (kind === 'weather' ? ',is_day' : '') } : {}),
        timezone: 'GMT',
        timeformat: 'unixtime',
        forecast_days: String(forecastDays),
        ...(kind === 'weather' ? { wind_speed_unit: 'kmh' } : {}),
      }).toString()
      try {
        const data = await request(url, this.send)
        const rows = raw.array().parse(Array.isArray(data) ? data : [data])
        check(rows.length === batch.length, 503, 'Incomplete forecast batch')
        await store.commit(
          batch.map((p, j) => {
            const value = { raw: rows[j], at: now }
            out[key(p)] = { ...value, stale: false }
            return { ...cacheKey(kind, p, current), value, ttl: Math.floor(now / 1000) + 86400 }
          }),
        )
      } catch (e) {
        console.warn(JSON.stringify({ event: 'forecast_failure', kind }))
        if (e instanceof Problem && e.status === 429 && !Object.keys(out).length) throw e
        break
      }
    }
    if (!process.env.VITEST)
      console.info(JSON.stringify({ kind, cacheHits: points.length - need.length }))
    return out
  }
  async grid(points: Point[], now: number, current = false): Promise<Grid> {
    const unique = [...new Map(points.map((p) => [key(p), { lat: p.lat, lon: p.lon }])).values()]
    const [weather, air] = await Promise.all([
      this.load('weather', unique, now, current),
      this.load('air', unique, now, current),
    ])
    check(Object.keys(weather).length + Object.keys(air).length, 503, 'Forecast provider unavailable.')
    return Object.fromEntries(
      unique.map((p) => [key(p), normalize(p, weather[key(p)], air[key(p)], now)]),
    )
  }
}
export function normalize(
  point: Point,
  w: Entry | undefined,
  a: Entry | undefined,
  now: number,
): Series {
  const wh = w?.raw.hourly,
    ah = a?.raw.hourly
  const hours: Hour[] = [...new Set([...(wh?.time || []), ...(ah?.time || [])])]
    .filter((t): t is number => t !== null)
    .sort((x, y) => x - y)
    .map((t) => {
      const i = wh?.time?.indexOf(t) ?? -1,
        j = ah?.time?.indexOf(t) ?? -1
      return {
        validAt: iso(t * 1000),
        ...(wh?.is_day ? { daylight: wh.is_day[i] == null ? null : wh.is_day[i] === 1 } : {}),
        temperature: wh?.temperature_2m?.[i] ?? null,
        humidity: wh?.relative_humidity_2m?.[i] ?? null,
        dew: wh?.dew_point_2m?.[i] ?? null,
        visibility: wh?.visibility?.[i] ?? null,
        code: wh?.weather_code?.[i] ?? null,
        wind: wh?.wind_speed_10m?.[i] ?? null,
        precipitation: wh?.precipitation_probability?.[i] ?? null,
        pm25: ah?.pm2_5?.[j] ?? null,
        pm10: ah?.pm10?.[j] ?? null,
      }
    })
  const weather = w?.raw.current,
    air = a?.raw.current
  const current =
    !weather && !air
      ? undefined
      : {
          weatherAt: weather?.time != null ? iso(weather.time * 1000) : undefined,
          airAt: air?.time != null ? iso(air.time * 1000) : undefined,
          daylight: weather?.is_day == null ? null : weather.is_day === 1,
          temperature: weather?.temperature_2m ?? null,
          humidity: weather?.relative_humidity_2m ?? null,
          dew: weather?.dew_point_2m ?? null,
          visibility: weather?.visibility ?? null,
          wind: weather?.wind_speed_10m ?? null,
          precipitation: weather?.precipitation_probability ?? null,
          code: weather?.weather_code ?? null,
          pm25: air?.pm2_5 ?? null,
          pm10: air?.pm10 ?? null,
        }
  const returned = (e?: Entry) => (e ? { lat: e.raw.latitude, lon: e.raw.longitude } : undefined)
  return {
    point,
    current,
    weatherPoint: returned(w),
    airPoint: returned(a),
    source: 'Open-Meteo · CAMS',
    fetchedAt: iso(w?.at ?? a?.at ?? now),
    airFetchedAt: a ? iso(a.at) : undefined,
    quality:
      w?.stale || a?.stale
        ? 'stale'
        : !hours.length
          ? 'missing'
          : hours.some((h) => Object.values(h).includes(null))
            ? 'partial'
            : 'fresh',
    hours,
  }
}
