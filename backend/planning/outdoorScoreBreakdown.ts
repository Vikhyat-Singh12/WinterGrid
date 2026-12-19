import type { FactorPoints, Measures } from './scoringPolicy'

// The worse of the two particle measures (or wind and precipitation) can
// change by hour. Average actual points after those comparisons, never before.
export function windowPoints(
  parts: { minutes: number; points?: FactorPoints | null }[],
): FactorPoints | null {
  const sum = { visibility: 0, particles: 0, cold: 0, weather: 0 }
  let minutes = 0
  for (const { points, minutes: duration } of parts) {
    if (!points) return null
    minutes += duration
    sum.visibility += points.visibility * duration
    sum.particles += points.particles * duration
    sum.cold += points.cold * duration
    sum.weather += points.weather * duration
  }
  if (!minutes) return null
  return {
    visibility: sum.visibility / minutes,
    particles: sum.particles / minutes,
    cold: sum.cold / minutes,
    weather: sum.weather / minutes,
  }
}

type WindowScore = Measures & {
  id: string
  score: number | null
  status: string
  reason: string
  points: FactorPoints | null
}

const labels = {
  particles: 'particles',
  cold: 'temperature',
  visibility: 'visibility',
  weather: 'wind and precipitation',
}
// Averages can move differently from capped hourly scores. Describe a
// direction only when the readings also support it.
function improvement(key: keyof FactorPoints, a: WindowScore, b: WindowScore) {
  switch (key) {
    case 'particles':
      return b.pm25! <= a.pm25! && b.pm10! <= a.pm10!
        ? 'lower particle levels'
        : 'changes in particle levels'
    case 'cold':
      return b.temperature! > a.temperature! ? 'warmer temperatures' : 'temperature changes'
    case 'visibility':
      return b.visibility! > a.visibility! ? 'better visibility' : 'visibility changes'
    case 'weather':
      if (b.wind! < a.wind! && b.precipitation === a.precipitation) return 'lighter winds'
      if (b.precipitation! < a.precipitation! && b.wind === a.wind) return 'lower precipitation chances'
      return 'changes in wind and precipitation'
  }
}
const join = new Intl.ListFormat('en', { type: 'conjunction' })
const pointsText = (n: number) =>
  n < 0.05 ? 'less than 0.1 point' : n.toFixed(1) + (n.toFixed(1) === '1.0' ? ' point' : ' points')
export function explainOutdoor(original: WindowScore, suggested: WindowScore, tied: boolean) {
  const reasons: string[] = []
  const a = original.points,
    b = suggested.points
  if (original.status !== 'OK' || !a || !b) {
    reasons.push('The original time could not be recommended. ' + original.reason + '.')
  } else if (original.id === suggested.id) {
    reasons.push('Your chosen time already has the lowest eligible score.')
  } else {
    const rising = [
      ['PM2.5', original.pm25, suggested.pm25],
      ['PM10', original.pm10, suggested.pm10],
    ] as const
    const higher = rising
      .filter(([, before, after]) => before !== null && after !== null && after - before > 1e-9)
      .map(([name]) => name)
    if (higher.length)
      reasons.push(
        join.format(higher) + (higher.length === 1 ? ' is' : ' are') + ' higher at the suggested time.',
      )
    if (original.score !== suggested.score) {
      const changes = (Object.keys(labels) as (keyof FactorPoints)[]).map((k) => ({
        key: k,
        delta: b[k] - a[k],
      }))
      const lower = changes.filter((c) => c.delta < -1e-9),
        higherCost = changes.filter((c) => c.delta > 1e-9)
      const gains = join.format(lower.map((c) => improvement(c.key, original, suggested)))
      const costs = join.format(higherCost.map((c) => labels[c.key]))
      const amount = (items: typeof changes) =>
        pointsText(items.reduce((s, c) => s + Math.abs(c.delta), 0))
      if (lower.length) {
        reasons.push(
          gains[0].toUpperCase() +
            gains.slice(1) +
            (gains === 'better visibility' ? ' reduces' : ' reduce') +
            ' the score by ' +
            amount(lower) +
            (higherCost.length ? ', outweighing ' + amount(higherCost) + ' added by ' + costs : '') +
            '.',
        )
      }
    }
  }
  if (tied) reasons.push('Several windows share the lowest score. The earliest one is shown.')
  return reasons
}
