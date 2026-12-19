import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { directory, profileKey, userKey } from '../backend/database/dataStore'

import { z } from 'zod'
import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { LocalDatabase } from '../backend/database/sqliteDatabase'
import { handle } from '../backend/apiRoutes'
const db = new LocalDatabase(':memory:')

async function call(path: string, auth = '', body?: object, method = body ? 'POST' : 'GET') {
  return handle(
    {
      path: '/api/v1' + path,
      method,
      headers: { 'content-type': 'application/json', authorization: auth },
      body: JSON.stringify(body) || '',
      query: new URLSearchParams(),
    },
    db,
  )
}
it('starts unseeded and isolates resets from live sessions', async () => {
  const credentials = { username: randomUUID(), password: randomUUID() }
  const session = await call('/session', '', { action: 'register', name: 'Tester', ...credentials })
  expect(session.status).toBe(200)
  const auth = 'Bearer ' + (session.data as { token: string }).token
  expect((await call('/me', auth)).data).toMatchObject({ role: 'GENERAL_USER', dataMode: 'live' })
  expect((await call('/plans', auth)).data).toEqual([])
  expect((await call('/demo/reset', '', {})).status).toBe(200)
  expect((await call('/me', auth)).data).toMatchObject({ role: 'GENERAL_USER', dataMode: 'live' })
  await call('/session', auth, undefined, 'DELETE')
  expect((await call('/me', auth)).status).toBe(401)
  expect((await call('/session', '', { ...credentials, action: 'login' })).status).toBe(200)
})

it('persists local records across restarts, expires sessions and rolls back conflicts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wg-db-')),
    file = join(dir, 'test.sqlite')
  let live = new LocalDatabase(file)
  try {
    const a = directory('test', 'a'),
      b = directory('test', 'b')
    await live.commit([
      { ...a, version: 0, value: { saved: true } },
      { ...b, value: { expired: true }, ttl: 1 },
    ])
    live.close()
    live = new LocalDatabase(file)
    expect((await live.get(a))?.value).toEqual({ saved: true })
    expect(await live.get(b)).toBeUndefined()
    await expect(
      live.commit([
        { ...b, value: 'cancelled' },
        { ...a, version: 0, value: { saved: false } },
      ]),
    ).rejects.toThrow('Updated elsewhere')
    expect(await live.get(b)).toBeUndefined()
    expect((await live.get(a))?.version).toBe(1)
  } finally {
    live.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
it('keeps anonymous planning separate from permanent profiles', async () => {
  const guest = await call('/session', '', { action: 'guest' })
  const auth = 'Bearer ' + (guest.data as { token: string }).token
  expect((await call('/me', auth)).data).toMatchObject({ guest: true, dataMode: 'live' })
  expect((await call('/plans', auth, {})).status).toBe(403)
  expect((await call('/me', auth, { alerts: true }, 'PATCH')).status).toBe(403)
})

it('remembers a forecast point for the correct account independently of its default trip location', async () => {
  const credentials = { username: randomUUID(), password: randomUUID() }
  const session = await call('/session', '', { action: 'register', name: 'Traveller', ...credentials })
  const auth = 'Bearer ' + (session.data as { token: string }).token
  const location = { lat: 19.08, lon: 72.88 }
  const forecastLocation = { point: { lat: 12.974, lon: 77.598 }, name: 'Bengaluru' }
  expect((await call('/me', auth, { location }, 'PATCH')).status).toBe(200)
  expect((await call('/me', auth, { forecastLocation }, 'PATCH')).status).toBe(200)
  await call('/session', auth, undefined, 'DELETE')
  const other = await call('/session', '', {
    action: 'register',
    name: 'Another traveller',
    username: randomUUID(),
    password: randomUUID(),
  })
  expect(
    (await call('/me', 'Bearer ' + (other.data as { token: string }).token)).data,
  ).not.toHaveProperty('forecastLocation')
  const login = await call('/session', '', { action: 'login', ...credentials })
  const token = 'Bearer ' + (login.data as { token: string }).token
  expect(
    (await call('/me', token, { forecastLocation: { point: { lat: 100, lon: 16 } } }, 'PATCH')).status,
  ).toBe(400)
  expect((await call('/me', token)).data).toMatchObject({ location, forecastLocation })
  expect((await call('/me', token, { forecastLocation: null }, 'PATCH')).data).toMatchObject({
    location,
    forecastLocation: null,
  })
})

it('projects older profiles without exposing or erasing retired data', async () => {
  const r = await call('/session', '', {
    action: 'register',
    username: randomUUID(),
    password: randomUUID(),
    name: 'Existing',
  })
  const auth = 'Bearer ' + (r.data as { token: string }).token
  const { sub } = z.object({ sub: z.string() }).parse((await call('/me', auth)).data)
  const k = profileKey(sub)
  await db.commit([
    { ...k, value: { sub, name: 'Existing', role: 'LEGACY', archivedMetadata: true } },
    { table: 'Notices', pk: userKey(sub), sk: 'ALERT#old', value: { id: 'old', to: '/archived' } },
  ])
  expect((await call('/me', auth)).data).toMatchObject({ role: 'GENERAL_USER' })
  expect((await call('/me', auth, { alerts: false }, 'PATCH')).data).not.toHaveProperty(
    'archivedMetadata',
  )
  expect((await db.get(k))?.value).toMatchObject({ archivedMetadata: true, alerts: false })
  expect((await call('/alerts', auth)).data).toEqual([])
  expect((await call('/alerts/old', auth)).status).toBe(404)
  expect(await db.list('Notices', userKey(sub), 'ALERT#')).toHaveLength(1)
})
