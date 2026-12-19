import type { APIGatewayProxyEventV2WithJWTAuthorizer as Event } from 'aws-lambda'
import type { Profile } from '../../shared/dataModels'
import { profileKey, store } from '../database/dataStore'
import { check } from '../httpErrors'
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
