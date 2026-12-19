import { Amplify } from 'aws-amplify'
import { fetchAuthSession } from 'aws-amplify/auth'
import { AuthRequiredError, authRedirectUrl } from './authError'
export {
  fetchAuthSession,
  signIn,
  signUp,
  confirmSignUp,
  resetPassword,
  confirmResetPassword,
  signOut,
  resendSignUpCode,
} from 'aws-amplify/auth'
export const configured =
  import.meta.env.VITE_APP_MODE === 'aws' &&
  import.meta.env.VITE_USER_POOL_ID &&
  import.meta.env.VITE_CLIENT_ID
if (configured)
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: import.meta.env.VITE_USER_POOL_ID,
        userPoolClientId: import.meta.env.VITE_CLIENT_ID,
      },
    },
  })
export async function bearer(redirectOnMissing = true) {
  const token = configured && (await fetchAuthSession()).tokens?.accessToken
  if (!token) {
    if (redirectOnMissing) location.replace(authRedirectUrl(location.pathname))
    throw new AuthRequiredError()
  }
  return 'Bearer ' + token.toString()
}
