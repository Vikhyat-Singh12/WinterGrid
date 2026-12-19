import { key, minute, iso, ist, type Point, type Road, type Scenario } from '../../shared/dataModels'
import { sampleRoute, distance, type Route, type Series, type Grid } from '../planning/forecastRanking'
import { clock, date } from '../../shared/demoUsersAndPlaces'
export function synthetic({ origin: a, destination: b }: Road): Route[] {
  const examples = [
    {
      id: 'A',
      sign: 1,
      stops: ['Chinhat Crossing', 'Market Road'],
      legs: [10, 10, 40],
      factor: 1.19,
      longFactor: 1.12,
    },
    {
      id: 'B',
      sign: -1,
      stops: ['Canal Bridge', 'Orchard Road'],
      legs: [16, 22, 30],
      factor: 1.39,
      longFactor: 1.21,
    },
    {
      id: 'C',
      sign: 0,
      stops: ['Central Square', 'Station Road'],
      legs: [22, 25, 28],
      factor: 1.48,
      longFactor: 1.29,
    },
  ]
  return examples.map(({ id, sign, stops, legs, factor, longFactor }) => {
    const mid = (f: number) => ({
      lat: a.lat + (b.lat - a.lat) * f + sign * (b.lon - a.lon) * 0.18,
      lon: a.lon + (b.lon - a.lon) * f - sign * (b.lat - a.lat) * 0.18,
    })
    if (distance(a, b) > 42) {
      const km = distance(a, b) * longFactor
      return sampleRoute(id, [a, mid(0.31), mid(0.62), b], Math.ceil(km * 1.4), km)
    }
    const points = [
      { ...a, name: 'Start' },
      { ...mid(0.31), name: stops[0] },
      { ...mid(0.62), name: stops[1] },
      { ...b, name: 'Finish' },
    ]
    const shape = points.slice(1).map((v, k) => [points[k], v])
    return {
      id,
      minutes: legs.reduce((total, leg) => total + leg, 0),
      legs,
      points,
      shape,
      km: distance(a, b) * factor,
    }
  })
}
export function simulated(
  point: Point,
  scenario: Scenario = 'Winter morning',
  tag = 'activity',
): Series {
  const missing = scenario === 'Disconnected provider'
  const hours = Array.from({ length: 72 }, (_, i) => {
    const t = clock() + i * 60 * minute,
      h = (i + 18) % 24
    const fog = tag === 'A1' && h === 6
    const clear = scenario === 'Clear weather'
    const visibility = missing
      ? null
      : scenario === 'No feasible window'
        ? 150
        : clear
          ? 5000
          : scenario === 'Same grid'
            ? 1200
            : fog
              ? 150
              : tag.startsWith('B') || tag.startsWith('C')
                ? 1200
                : h >= 7
                  ? 1800
                  : 1200
    return {
      validAt: iso(t),
      visibility,
      temperature: 10,
      humidity: 86,
      dew: 8,
      code: visibility === 150 ? 45 : 1,
      wind: 6,
      precipitation: 0,
      pm10: 30,
      pm25: missing ? null : tag === 'activity' ? ({ 7: 100, 8: 40, 9: 80 }[h] ?? 85) : 40,
    }
  })
  return {
    point: { lat: point.lat, lon: point.lon },
    source: 'WinterGrid simulation',
    quality: missing ? 'missing' : 'fresh',
    fetchedAt: iso(clock()),
    airFetchedAt: iso(clock()),
    weatherPoint: { lat: point.lat, lon: point.lon },
    hours,
  }
}
export function roadGrid(routes: Route[], scenario?: Scenario): Grid {
  const grid: Grid = {}
  for (const r of routes) r.points.forEach((p, i) => (grid[key(p)] ??= simulated(p, scenario, r.id + i)))
  return grid
}
export const trip: Road = {
  origin: { lat: 26.859, lon: 81.01 },
  destination: { lat: 26.93, lon: 81.195 },
  mode: 'CAR',
  departure: ist(date, '06:00'),
  latestDeparture: ist(date, '06:00'),
}
