import { z } from 'zod'
import { displayName } from './authValidation'
export const modeSchema = z.enum(['live', 'demo', 'aws'])
export type Mode = z.infer<typeof modeSchema>
export const point = z.strictObject({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
})
export type Point = z.infer<typeof point>
export type Place = Point & { name: string }
export const roles = z.literal('GENERAL_USER')
export type Role = z.infer<typeof roles>
export const cases = [
  'Winter morning',
  'Clear weather',
  'Same grid',
  'Disconnected provider',
  'No feasible window',
] as const
export type Scenario = (typeof cases)[number]
export const instant = z.iso.datetime({ offset: true })
export const minutes = (min: number, max: number) => z.int().min(min).max(max)
const roadFields = z
  .strictObject({
    origin: point,
    destination: point,
    mode: z.literal('CAR'),
    departure: instant,
    latestDeparture: instant,
  })
  .refine(
    (r) => r.origin.lon !== r.destination.lon || r.origin.lat !== r.destination.lat,
    'Choose two different places.',
  )
  .refine(
    (r) =>
      Date.parse(r.latestDeparture) >= Date.parse(r.departure) &&
      Date.parse(r.latestDeparture) - Date.parse(r.departure) <= 10800000,
    'Check your times. Allow up to three hours between departures.',
  )
// Accept older clients and saved plans without reapplying their retired limits.
export const road = z.preprocess((input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input
  const fields: Record<string, unknown> = { ...input }
  delete fields.maxExtraTravelMin
  delete fields.arrivalDeadline
  return fields
}, roadFields)
export type Road = z.infer<typeof road>
export type Clock = () => number
export type Identity = { guest?: boolean; sub: string; name: string; role: Role }
export type Provider = { dataMode: Mode; provider: string; generatedAt: string }
export type Health = { status: 'ok'; version: string }
export const health: Health = { status: 'ok', version: '1.0.0' }
export const forecastDays = 5
export const minute = 60000
export const iso = (t: number) => new Date(t).toISOString()
export const ist = (date: string, time: string) => date + 'T' + time + ':00+05:30'
export const localDate = (t: number) => iso(t + 330 * minute).slice(0, 10)
export const hm = (t: number | string) =>
  iso((typeof t === 'string' ? Date.parse(t) : t) + 330 * minute).slice(11, 16)
export const geo = (p: Point): [number, number] => [p.lon, p.lat]
export const key = (p: Point) => p.lat.toFixed(5) + ',' + p.lon.toFixed(5)
export const outdoorLabel = 'Outdoor activities'
export const activities = ['Walking', 'Running', 'Cycling', 'Sports', 'Outdoor event'] as const
export const outdoor = z
  .strictObject({
    location: point,
    activity: z.enum([outdoorLabel, ...activities]),
    windowStart: instant,
    windowEnd: instant,
    desiredStart: instant,
    durationMin: minutes(5, 360),
  })
  .refine(
    (a) =>
      Date.parse(a.windowStart) <= Date.parse(a.desiredStart) &&
      Date.parse(a.desiredStart) < Date.parse(a.windowEnd) &&
      Date.parse(a.windowEnd) - Date.parse(a.windowStart) <= 24 * 60 * minute,
    'Choose a desired start inside a window of up to 24 hours.',
  )
export type Outdoor = z.infer<typeof outdoor>
export const visit = z.strictObject({
  name: z.string().trim().min(1).max(160),
  location: point,
  durationMin: minutes(1, 1440),
  outdoor: z.boolean(),
  opensAt: instant.optional(),
  closesAt: instant.optional(),
  appointment: instant.optional(),
})
export const tripInput = z
  .strictObject({
    origin: point,
    originName: z.string().trim().min(1).max(160).optional(),
    departure: instant,
    flexibilityMin: minutes(0, 180).default(0),
    returnBy: instant,
    returnToStart: z.boolean(),
    stops: visit.array().min(1).max(5),
  })
  .refine((t) => Date.parse(t.returnBy) > Date.parse(t.departure), 'Set a deadline after departure.')
  .refine(
    (t) => new Set([t.origin, ...t.stops.map((s) => s.location)].map(key)).size === t.stops.length + 1,
    'Select distinct places for the start and all visits.',
  )
  .refine(
    (t) =>
      t.stops.every((s) => !s.opensAt || !s.closesAt || Date.parse(s.opensAt) < Date.parse(s.closesAt)),
    'Each closing time must follow its opening time.',
  )
export type Trip = z.infer<typeof tripInput>
export type Visit = z.infer<typeof visit>
export const planData = z.strictObject({
  title: z.string().trim().min(1).max(70),
  input: z.union([road, outdoor, tripInput]),
  alerts: z.boolean(),
})
export type PlanData = z.infer<typeof planData>
export const monitorAction = z.strictObject({
  action: z.enum(['enable', 'pause', 'resume', 'disable', 'accept', 'reject']),
  revision: z.int().positive(),
})
export type WatchAction = z.infer<typeof monitorAction>['action']
export type Reading = {
  weather?: string[]
  label: string
  visibility: number | null
  pm25: number | null
  pm10: number | null
  temperature: number | null
  precipitation: number | null
  wind: number | null
  stale?: boolean
}
export type Monitoring = {
  state: 'active' | 'off' | 'paused' | 'completed'
  lastChecked?: string
  nextCheck?: string
  finish?: string
  failure?: string
  previous?: Reading[]
  current: Reading[]
  changes: string[]
  proposal?: { input: PlanData['input']; summary: string }
  rejected?: string
}
export type Plan = PlanData & {
  id: string
  revision: number
  generatedAt: string
  status: string
  recommendedId: string | null
  summary: string
  start: string
  policyVersion: string
  watch?: Monitoring
  lastAlert?: number
}
export type Alert = {
  details?: string[]
  id: string
  title: string
  at: string
  read: boolean
  to: string
  delivery: 'IN_APP' | 'QUEUED' | 'ATTEMPTED' | 'FAILED' | 'CONFIRMED'
}
export const forecastLocation = z.strictObject({
  point,
  name: z.string().trim().max(512).optional(),
})
export type ForecastLocation = z.infer<typeof forecastLocation>
export const emailStatuses = [
  'OFF',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'UNSUBSCRIBED',
  'FAILED',
] as const
export type EmailStatus = (typeof emailStatuses)[number]
export const preferences = z.strictObject({
  name: displayName.optional(),
  forecastLocation: forecastLocation.nullable().optional(),
  location: point.optional(),
  alerts: z.boolean().optional(),
  emailOptIn: z.boolean().optional(),
})
export type Profile = Identity &
  z.infer<typeof preferences> & {
    emailStatus?: EmailStatus
    emailTopicArn?: string
    emailHash?: string
    emailConfirmSentAt?: number
    emailLastSyncedAt?: number
  }
