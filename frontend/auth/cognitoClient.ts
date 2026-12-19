import { Amplify } from 'aws-amplify'
import { fetchAuthSession } from 'aws-amplify/auth'
export {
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
export async function bearer() {
  const token = configured && (await fetchAuthSession()).tokens?.accessToken
  if (!token) {
    location.replace('/auth?next=' + encodeURIComponent(location.pathname))
    throw Error('Sign in required')
  }
  return 'Bearer ' + token.toString()
}
