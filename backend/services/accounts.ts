import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { DEFAULT_DISPLAY_NAME, displayName } from '../../shared/authValidation'
import { preferences, type Profile } from '../../shared/dataModels'
import { store, directory, profileKey, type Change } from '../database/dataStore'
import { check, type Context } from '../httpErrors'
import {
  getCognitoDisplayName,
  getCognitoVerifiedEmail,
  updateCognitoDisplayName,
} from '../aws/cognitoAuth'
import {
  disableEmailAlerts,
  emailAllowedForUser,
  enableEmailAlerts,
  syncEmailSubscription,
} from '../aws/snsNotifications'
const derive = promisify(scrypt)
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const loginKey = (name: string) => directory('LOGIN#' + digest(name.toLowerCase()), 'HASH')
const sessionKey = (token: string) => directory('SESSION#' + digest(token), 'SESSION')
const account = z.strictObject({
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{3,48}$/, 'Use 3–48 letters, digits, dots, underscores or hyphens.'),
  password: z.string().min(10).max(128),
})
export const localSession = z.discriminatedUnion('action', [
  account.extend({ action: z.literal('register'), name: displayName }),
  account.extend({ action: z.literal('login') }),
  z.strictObject({ action: z.literal('guest') }),
])
type Credential = { salt: string; hash: string; sub: string }
type Session = { sub: string; expires: number }
export async function createSession(body: unknown, now: number) {
  const input = localSession.parse(body),
    changes: Change[] = []
  let sub: string = crypto.randomUUID()
  const expires = now + 12 * 3600000,
    ttl = Math.ceil(expires / 1000)
  if (input.action !== 'guest') {
    const key = loginKey(input.username)
    const saved = (await store.get<Credential>(key))?.value
    const salt = saved?.salt ?? randomBytes(16).toString('hex')
    const hash = (await derive(input.password, salt, 64)) as Buffer
    if (input.action === 'login') {
      check(
        saved && timingSafeEqual(hash, Buffer.from(saved.hash, 'hex')),
        401,
        'Check the local username and password.',
      )
      sub = saved.sub
    } else {
      check(!saved, 409, 'Choose another username or sign in.')
      changes.push({ ...key, value: { salt, hash: hash.toString('hex'), sub }, version: 0 })
    }
  }
  if (input.action !== 'login') {
    const guest = input.action === 'guest'
    const user: Profile = { sub, name: guest ? 'Guest' : input.name, role: 'GENERAL_USER', guest }
    changes.push({ ...profileKey(sub), value: user, version: 0, ttl: guest ? ttl : undefined })
  }
  const token = randomBytes(32).toString('hex')
  await store.commit([...changes, { ...sessionKey(token), value: { sub, expires }, ttl, version: 0 }])
  return { token, expires }
}
export async function localSubject(auth: string | undefined, now: number, logout = false) {
  const token = auth?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
  if (!token) return
  const k = sessionKey(token),
    row = await store.get<Session>(k)
  if (!row || row.value.expires <= now) return
  if (logout) await store.commit([{ ...k, version: row.version }])
  return row.value.sub
}
// Project supported fields without destroying older metadata on disk.
export function personalProfile(p: Profile): Profile {
  const { sub, name, guest, emailStatus } = p
  return {
    sub,
    name,
    guest,
    ...preferences.strip().parse(p),
    ...(emailStatus ? { emailStatus } : {}),
    role: 'GENERAL_USER',
  }
}
export async function syncOwnProfile(c: Context, current: Profile): Promise<Profile> {
  if (c.mode !== 'aws') return personalProfile(current)
  const patch: Partial<Profile> = {}
  // Hydrate only the default placeholder; never overwrite a personalized display name.
  if (current.name === DEFAULT_DISPLAY_NAME) {
    const cognitoName = await getCognitoDisplayName(c.accessToken)
    if (cognitoName && cognitoName !== DEFAULT_DISPLAY_NAME) patch.name = cognitoName
  }
  const emailPatch = await syncEmailSubscription(c.user.sub, current, c.now)
  if (emailPatch) Object.assign(patch, emailPatch)
  if (!Object.keys(patch).length) return personalProfile(current)
  const row = await store.get<Profile>(profileKey(c.user.sub))
  if (!row) return personalProfile(current)
  if (patch.name && row.value.name !== DEFAULT_DISPLAY_NAME) delete patch.name
  if (!Object.keys(patch).length) return personalProfile(row.value)
  const next = { ...row.value, ...patch }
  try {
    await store.commit([{ ...row, value: next }])
    return personalProfile(next)
  } catch {
    return personalProfile(current)
  }
}
export async function updateProfile(c: Context, body: unknown) {
  const row = await store.get<Profile>(profileKey(c.user.sub))
  check(row, 404, 'Profile missing')
  const patch = preferences.parse(body)
  let emailPatch: Partial<Profile> = {}
  if (c.mode === 'aws' && patch.emailOptIn !== undefined) {
    if (patch.emailOptIn) {
      const { email, verified } = await getCognitoVerifiedEmail(c.accessToken)
      emailPatch = await enableEmailAlerts(c.user.sub, email, verified, c.now, row.value)
    } else if (row.value.emailOptIn || row.value.emailTopicArn || row.value.emailStatus !== 'OFF') {
      emailPatch = await disableEmailAlerts(c.user.sub, row.value)
    }
  }
  const value = { ...row.value, ...patch, ...emailPatch }
  await store.commit([{ ...row, value }])
  if (c.mode === 'aws' && patch.name !== undefined && patch.name !== row.value.name) {
    const synced = await updateCognitoDisplayName(c.accessToken, patch.name)
    if (!synced) console.warn(JSON.stringify({ event: 'cognito_name_sync_deferred' }))
  }
  return {
    ...personalProfile(value),
    emailAlertsAvailable: c.mode === 'aws' && emailAllowedForUser(c.user.sub),
  }
}
