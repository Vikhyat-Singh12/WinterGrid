import { analyzeTrip } from './services/tripShield'
import { tripInput } from '../shared/dataModels'
import { personal } from './services/savedPlansAndAlerts'
import { resetDemoData } from './demo/demoAccounts'
import {
  updateProfile,
  personalProfile,
  syncOwnProfile,
  createSession,
  localSubject,
} from './services/accounts'
import { emailAllowedForUser } from './aws/snsNotifications'
import { store, profileKey, withStore, Memory, type Repository } from './database/dataStore'
import { point, outdoor, type Profile, health, road, cases, modeSchema } from '../shared/dataModels'
import { clock } from '../shared/demoUsersAndPlaces'
import {
  analyzeRoad,
  analyzeOutdoor,
  forecast,
  search,
  publicLocation,
} from './services/tripAndActivityAnalysis'
import { check, failure, Problem, type RequestData, type Context } from './httpErrors'
export const mode = modeSchema.parse(process.env.APP_MODE || 'live')
const ephemeralLive = new Memory()
let demoReady: Promise<void> | undefined
const buildPath = '/api/v1'
async function dispatch(req: RequestData, mode: 'demo' | 'live' | 'aws') {
  const { method, path, headers } = req
  check(path.startsWith(buildPath + '/'), 404, 'Unknown endpoint')
  const action = method + ' ' + path.slice(buildPath.length)
  if (action === 'GET /health') return health
  check(req.body.length <= 64000 && Buffer.byteLength(req.body) <= 64000, 400, 'Body too large')
  if (req.body) check(headers['content-type']?.startsWith('application/json'), 400, 'Expected JSON')
  const body: unknown = req.body ? JSON.parse(req.body) : {}
  if (mode === 'demo') {
    if (action === 'POST /demo/reset') demoReady = resetDemoData()
    await (demoReady ??= resetDemoData())
  }
  if (action === 'POST /demo/reset' && mode === 'demo') {
    return { ok: true }
  }
  const now = mode === 'demo' ? clock() : Date.now()
  if (mode === 'live' && action === 'POST /session') return createSession(body, now)
  const sub =
    mode === 'aws'
      ? req.subject
      : mode === 'live'
        ? await localSubject(headers.authorization, now, action === 'DELETE /session')
        : headers.authorization?.match(/^Demo ([\w-]+)$/)?.[1]
  if (sub && mode === 'live' && action === 'DELETE /session') return { ok: true }
  const stored = sub && (await store.get<Profile>(profileKey(sub)))?.value
  check(stored, 401, 'Sign in to continue.')
  const user = personalProfile(stored)
  const c: Context = {
    user,
    now,
    mode,
    accessToken: mode === 'aws' ? req.accessToken : undefined,
    scenario: mode === 'demo' ? cases.find((v) => v === headers['x-simulation']) || cases[0] : undefined,
  }
  if (user.guest && ['POST /plans', 'PATCH /me'].includes(action))
    throw new Problem(403, 'Create a local account to save plans.')
  if (action === 'GET /me') {
    const profile = mode === 'aws' ? await syncOwnProfile(c, stored) : user
    return {
      ...profile,
      dataMode: mode,
      now: c.now,
      scheduler: mode === 'live' || (mode === 'aws' && process.env.ENABLE_SCHEDULER === 'true'),
      emailAlertsAvailable: mode === 'aws' && emailAllowedForUser(user.sub),
    }
  }
  if (action === 'PATCH /me') return updateProfile(c, body)
  if (action === 'GET /places') return search(req.query.get('q') || '', c)
  if (action === 'GET /forecast' || action === 'GET /locality') {
    check(req.query.get('lat')?.trim() && req.query.get('lon')?.trim())
    const location = point.parse({
      lat: Number(req.query.get('lat')),
      lon: Number(req.query.get('lon')),
    })
    if (action === 'GET /locality') {
      check(mode !== 'demo', 400, 'Place lookup is unavailable in the offline demo.')
      return publicLocation.locality(location)
    }
    return forecast(location, c, req.query.get('current') === '1')
  }
  if (action === 'POST /analyze/trip') return analyzeTrip(tripInput.parse(body), c)
  if (action === 'POST /analyze/outdoor') return analyzeOutdoor(outdoor.parse(body), c)
  if (/^\/api\/v1\/(plans|alerts)/.test(path))
    return personal(c, method, path.slice(buildPath.length), body)
  if (action === 'POST /analyze/road') return analyzeRoad(road.parse(body), c)
  throw new Problem(404, 'Not found')
}
export async function handle(req: RequestData, liveDB?: Repository) {
  const requestId = crypto.randomUUID(),
    start = Date.now()
  try {
    const demo =
      mode !== 'aws' &&
      (req.headers.authorization?.startsWith('Demo ') || req.path === '/api/v1/demo/reset')
    const data =
      mode === 'aws'
        ? await dispatch(req, 'aws')
        : demo
          ? await dispatch(req, 'demo')
          : await withStore(liveDB ?? ephemeralLive, () => dispatch(req, 'live'))
    return { status: 200, data, requestId }
  } catch (e) {
    return { ...failure(e, requestId), requestId }
  } finally {
    if (!process.env.VITEST)
      console.info(JSON.stringify({ requestId, method: req.method, ms: Date.now() - start }))
  }
}
import type { APIGatewayProxyEventV2WithJWTAuthorizer as Event } from 'aws-lambda'
import { Dynamo } from './aws/dynamoDatabase'
import { setStore } from './database/dataStore'
import { subject, provisionUser } from './aws/cognitoAuth'
export async function handler(event: Event) {
  if (
    mode !== 'aws' ||
    process.env.DEMO_AUTH ||
    !['osrm', 'amazon'].includes(process.env.ROUTE_PROVIDER ?? '') ||
    process.env.FORECAST_PROVIDER !== 'open-meteo'
  )
    throw Error('Invalid deployed configuration')
  // API Gateway applies the configured origin allowlist to this empty response.
  const method = event.requestContext.http.method
  if (method === 'OPTIONS') return { statusCode: 204, body: '' }
  setStore(new Dynamo())
  try {
    const path = event.rawPath
    const sub = method === 'GET' && path === '/api/v1/health' ? undefined : subject(event)
    const rawAuth = event.headers.authorization || event.headers.Authorization
    const accessToken = sub && rawAuth?.startsWith('Bearer ') ? rawAuth.slice(7).trim() : undefined
    if (sub) await provisionUser(sub, accessToken)
    const r = await handle({
      path,
      method,
      subject: sub,
      accessToken,
      query: new URLSearchParams(event.rawQueryString),
      headers: event.headers,
      body: event.isBase64Encoded
        ? Buffer.from(event.body || '', 'base64').toString()
        : event.body || '',
    })
    return {
      statusCode: r.status,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-request-id': r.requestId,
      },
      body: JSON.stringify(r.data),
    }
  } catch (e) {
    const r = failure(e, crypto.randomUUID())
    return { statusCode: r.status, body: JSON.stringify(r.data) }
  }
}
