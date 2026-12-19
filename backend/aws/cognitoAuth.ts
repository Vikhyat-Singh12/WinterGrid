import { z } from 'zod'
import type { APIGatewayProxyEventV2WithJWTAuthorizer as Event } from 'aws-lambda'
import { DEFAULT_DISPLAY_NAME, displayName } from '../../shared/authValidation'
import type { Profile } from '../../shared/dataModels'
import { profileKey, store } from '../database/dataStore'
import { check, Problem } from '../httpErrors'

const cognitoUser = z.object({
  UserAttributes: z.array(z.object({ Name: z.string(), Value: z.string().optional() })).default([]),
})

function cognitoRegion() {
  return process.env.ISSUER?.match(/^https:\/\/cognito-idp\.([a-z0-9-]+)\.amazonaws\.com\//)?.[1]
}

export function subject(event: Event) {
  const claims = event.requestContext.authorizer?.jwt?.claims
  check(
    claims &&
      claims.token_use === 'access' &&
      claims.iss === process.env.ISSUER &&
      claims.client_id === process.env.CLIENT_ID &&
      typeof claims.sub === 'string' &&
      String(claims.scope).split(' ').includes('aws.cognito.signin.user.admin'),
    401,
    'Invalid access token',
  )
  return claims.sub
}

async function getCognitoAttributes(
  accessToken: string | undefined,
  send = fetch,
): Promise<Map<string, string>> {
  check(accessToken, 401, 'Sign in again to continue.')
  const region = cognitoRegion()
  if (!region) throw new Problem(503, 'Identity service is not configured.')
  let res: Response
  try {
    res = await send(`https://cognito-idp.${region}.amazonaws.com/`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-amz-json-1.1',
        'x-amz-target': 'AWSCognitoIdentityProviderService.GetUser',
      },
      body: JSON.stringify({ AccessToken: accessToken }),
      signal: AbortSignal.timeout(4000),
      redirect: 'error',
    })
  } catch {
    throw new Problem(503, 'Could not reach the identity service right now. Try again.')
  }
  check(res.status !== 401 && res.status !== 400, 401, 'Sign in again to verify your account.')
  check(res.ok, 503, 'Could not reach the identity service right now. Try again.')
  const parsed = cognitoUser.safeParse(await res.json().catch(() => null))
  check(parsed.success, 503, 'Could not read account attributes right now. Try again.')
  return new Map(parsed.data.UserAttributes.map((a) => [a.Name, a.Value ?? '']))
}

/**
 * Retrieves the signed-in user's email and email_verified flag directly from
 * Cognito using their own access token (no AdminGetUser IAM privilege required).
 */
export async function getCognitoVerifiedEmail(
  accessToken: string | undefined,
  send = fetch,
): Promise<{ email: string; verified: boolean }> {
  const attrs = await getCognitoAttributes(accessToken, send)
  const email = (attrs.get('email') || '').trim().toLowerCase()
  check(email && z.email().safeParse(email).success, 400, 'No valid account email found.')
  return { email, verified: attrs.get('email_verified') === 'true' }
}

/**
 * Best-effort read of the signed-in user's Cognito `name` attribute.
 * Returns undefined on missing/invalid values or transient identity errors.
 */
export async function getCognitoDisplayName(
  accessToken: string | undefined,
  send = fetch,
): Promise<string | undefined> {
  if (!accessToken || !cognitoRegion()) return undefined
  try {
    const attrs = await getCognitoAttributes(accessToken, send)
    const parsed = displayName.safeParse(attrs.get('name'))
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

/**
 * Best-effort sync of the user's updated display name to Cognito `name` using
 * their own access token (no AdminUpdateUserAttributes IAM privilege required).
 */
export async function updateCognitoDisplayName(
  accessToken: string | undefined,
  name: string,
  send = fetch,
): Promise<boolean> {
  const parsed = displayName.safeParse(name)
  const region = cognitoRegion()
  if (!accessToken || !region || !parsed.success) return false
  try {
    const res = await send(`https://cognito-idp.${region}.amazonaws.com/`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-amz-json-1.1',
        'x-amz-target': 'AWSCognitoIdentityProviderService.UpdateUserAttributes',
      },
      body: JSON.stringify({
        AccessToken: accessToken,
        UserAttributes: [{ Name: 'name', Value: parsed.data }],
      }),
      signal: AbortSignal.timeout(4000),
      redirect: 'error',
    })
    return res.ok
  } catch {
    return false
  }
}

export async function provisionUser(sub: string, accessToken?: string, send = fetch) {
  const k = profileKey(sub)
  if (!(await store.get(k))) {
    const cognitoName = await getCognitoDisplayName(accessToken, send)
    const value: Profile = {
      sub,
      name: cognitoName || DEFAULT_DISPLAY_NAME,
      role: 'GENERAL_USER',
    }
    try {
      await store.commit([{ ...k, version: 0, value }])
    } catch (e) {
      if (!(await store.get(k))) throw e
    }
  }
}
