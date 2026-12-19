import type { Series } from '../backend/planning/forecastRanking'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { cases, type Scenario, type Profile, type Point, type Mode } from '../shared/dataModels'
import { AuthRequiredError, authRedirectUrl } from './auth/authError'
export type Me = Profile & {
  now: number
  dataMode: Mode
  scheduler?: boolean
  emailAlertsAvailable?: boolean
}
export const loopback =
  import.meta.env.VITE_APP_MODE !== 'aws' && ['127.0.0.1', 'localhost'].includes(location.hostname)
export const demoAvailable = import.meta.env.DEV && loopback
export const demo = demoAvailable && sessionStorage.getItem('wintergridDemoProfile') === 'traveller'
export function scenario() {
  return (sessionStorage.getItem('simulation') || cases[0]) as Scenario
}
const base = import.meta.env.VITE_API_BASE_URL || '/api/v1'
async function request<T>(
  path: string,
  method: string,
  authorization: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(base + path, {
    method,
    signal,
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      authorization,
      'content-type': 'application/json',
      ...(demo && authorization.startsWith('Demo ') ? { 'x-simulation': scenario() } : {}),
    },
  })
  const data = await res.json().catch(() => {
    throw Error('The API did not respond. Check the local server and retry.')
  })
  if (!res.ok) {
    if (res.status === 401 && path !== '/session') {
      if (loopback) sessionStorage.removeItem('liveSession')
      if (!(path === '/me' && method === 'GET')) {
        location.replace(authRedirectUrl(location.pathname))
      }
      throw new AuthRequiredError(
        (data.message || 'Sign in required') + (data.requestId ? ' · ' + data.requestId.slice(0, 8) : ''),
      )
    }
    throw Error(
      (data.message || 'Request failed') + (data.requestId ? ' · ' + data.requestId.slice(0, 8) : ''),
    )
  }
  return data
}
export async function startSession(input: Record<string, unknown>) {
  const data = await request<{ token: string }>('/session', 'POST', '', input)
  sessionStorage.removeItem('wintergridDemoProfile')
  sessionStorage.removeItem('simulation')
  sessionStorage.setItem('liveSession', data.token)
  return data.token
}
let starting: Promise<string> | undefined
async function authorization(redirectOnMissing = true) {
  if (!loopback) return (await import('./auth/cognitoClient')).bearer(redirectOnMissing)
  if (demo) return 'Demo ' + sessionStorage.wintergridDemoProfile
  const token =
    sessionStorage.liveSession ||
    (await (starting ??= startSession({ action: 'guest' }).finally(() => {
      starting = undefined
    })))
  return 'Bearer ' + token
}
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const redirectOnMissing = !(path === '/me' && method === 'GET')
  return request<T>(path, method, await authorization(redirectOnMissing), body, signal)
}
export function useGet<T>(path: string, enabled = true) {
  return useQuery({
    queryKey: [path],
    queryFn: ({ signal }) => api<T>(path, 'GET', undefined, signal),
    enabled,
    refetchInterval: path === '/plans' || path === '/alerts' ? 60000 : false,
  })
}
export function useForecast(p?: Point) {
  return useGet<Series>('/forecast?lat=' + p?.lat + '&lon=' + p?.lon, !!p)
}
export const useMe = () => useGet<Me>('/me').data!
export const fmt = (n?: number | null) =>
  n == null ? '—' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(n)

export function useApiMutation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({
      path,
      method = 'POST',
      body = {},
    }: {
      path: string
      method?: string
      body?: unknown
    }) => api(path, method, body),
    onSuccess: () => client.invalidateQueries(),
  })
}
