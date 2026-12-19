import { z } from 'zod'
import type { APIGatewayProxyEventV2WithJWTAuthorizer as Event } from 'aws-lambda'
import type { Profile } from '../../shared/dataModels'
import { profileKey, store } from '../database/dataStore'
import { check, Problem } from '../httpErrors'

const cognitoUser = z.object({
  UserAttributes: z.array(z.object({ Name: z.string(), Value: z.string().optional() })).default([]),
})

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

/**
 * Retrieves the signed-in user's email and email_verified flag directly from
 * Cognito using their own access token (no AdminGetUser IAM privilege required).
 */
export async function getCognitoVerifiedEmail(
  accessToken: string | undefined,
  send = fetch,
): Promise<{ email: string; verified: boolean }> {
  check(accessToken, 401, 'Sign in again to manage email notifications.')
  const region = process.env.ISSUER?.match(/^https:\/\/cognito-idp\.([a-z0-9-]+)\.amazonaws\.com\//)?.[1]
  if (!region) throw new Problem(503, 'Email verification service is not configured.')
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
    throw new Problem(503, 'Could not verify your account email right now. Try again.')
  }
  check(res.status !== 401 && res.status !== 400, 401, 'Sign in again to verify your email address.')
  check(res.ok, 503, 'Could not verify your account email right now. Try again.')
  const parsed = cognitoUser.safeParse(await res.json().catch(() => null))
  check(parsed.success, 503, 'Could not verify your account email right now. Try again.')
  const attrs = new Map(parsed.data.UserAttributes.map((a) => [a.Name, a.Value ?? '']))
  const email = (attrs.get('email') || '').trim().toLowerCase()
  check(email && z.email().safeParse(email).success, 400, 'No valid account email found.')
  return { email, verified: attrs.get('email_verified') === 'true' }
}

export async function provisionUser(sub: string) {
  const k = profileKey(sub)
  if (!(await store.get(k))) {
    const value: Profile = { sub, name: 'WinterGrid member', role: 'GENERAL_USER' }
    try {
      await store.commit([{ ...k, version: 0, value }])
    } catch (e) {
      if (!(await store.get(k))) throw e
    }
  }
}
