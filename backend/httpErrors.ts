import { ZodError } from 'zod'
import type { Identity, Mode, Scenario } from '../shared/dataModels'
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export function check(condition: unknown, status = 400, msg = 'Invalid request'): asserts condition {
  if (!condition) throw new Problem(status, msg)
}
export type Context = {
  user: Identity
  mode: Mode
  scenario?: Scenario
  now: number
  accessToken?: string
}
export type RequestData = {
  method: string
  path: string
  headers: Record<string, string | undefined>
  body: string
  subject?: string
  accessToken?: string
  query: URLSearchParams
}
export function failure(err: unknown, requestId: string) {
  const status =
    err instanceof Problem
      ? err.status
      : err instanceof ZodError || err instanceof SyntaxError
        ? 400
        : 503
  const message =
    err instanceof Problem
      ? err.message
      : err instanceof ZodError
        ? err.issues[0].path.join('.') + ' ' + err.issues[0].message
        : status === 400
          ? 'Invalid JSON'
          : 'Service unavailable. Try again shortly.'
  return { status, data: { message, requestId } }
}
