export const policy = {
  version: 'experimental-1',
  flag: 500,
  hardMin: 0,
  visibility: 2000,
  pm25: 150,
  pm10: 300,
  cold: 15,
  wind: 60,
  weights: { road: [65, 5, 10, 20], outdoor: [10, 60, 20, 10] },
}
export type Use = keyof typeof policy.weights
export type Measures = {
  visibility: number | null
  pm25: number | null
  pm10: number | null
  temperature: number | null
  wind: number | null
  precipitation: number | null
}
const clamp = (n: number) => Math.min(100, Math.max(0, n))
function byFactor([visibility, particles, cold, weather]: number[]) {
  return { visibility, particles, cold, weather }
}
export type FactorPoints = ReturnType<typeof byFactor>
export function factorWeights(use: Use, p = policy) {
  const weights = p.weights[use]
  const total = weights.reduce((a, b) => a + b)
  return byFactor(weights.map((w) => (100 * w) / total))
}

export function scoreDetails(m: Measures, use: Use, p = policy) {
  const { visibility, pm25, pm10, temperature, wind, precipitation } = m
  if (
    visibility == null ||
    pm25 == null ||
    pm10 == null ||
    temperature == null ||
    wind == null ||
    precipitation == null
  )
    return null
  const components = [
    100 * (1 - visibility / p.visibility),
    Math.max((100 * pm25) / p.pm25, (100 * pm10) / p.pm10),
    (100 * (p.cold - temperature)) / p.cold,
    Math.max(precipitation, (100 * wind) / p.wind),
  ]
  const weights = p.weights[use]
  const total = weights.reduce((a, b) => a + b)
  const weighted = weights.map((w, i) => w * clamp(components[i]))
  return {
    score: weighted.reduce((a, b) => a + b) / total,
    points: byFactor(weighted.map((n) => n / total)),
  }
}

export function score(m: Measures, use: Use, p = policy) {
  return scoreDetails(m, use, p)?.score ?? null
}
