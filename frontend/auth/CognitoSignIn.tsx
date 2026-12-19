import { ui } from '../uiText'
import { useState } from 'react'
import * as auth from './cognitoClient'
import { Label } from '../components/SharedUI'
const steps = ['Sign in', 'Create account', 'Verify email', 'Recover password', 'Set new password']
export default function CognitoSignIn() {
  const [step, set] = useState(0),
    [email, change] = useState(''),
    [message, tell] = useState(''),
    [busy, wait] = useState(false)
  if (!auth.configured) return <p role="alert">{ui.cognitoIsNotConfiguredUseThe}</p>
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        wait(true)
        tell('')
        const fd = new FormData(e.currentTarget),
          username = email.trim(),
          password = String(fd.get('password')),
          confirmationCode = String(fd.get('code'))
        try {
          if (step === 0) {
            const res = await auth.signIn({ username, password })
            if (res.isSignedIn) {
              const q = new URLSearchParams(location.search),
                dest = q.get('next')
              location.assign(dest?.startsWith('/app/') ? dest : '/app')
            } else if (res.nextStep.signInStep === 'CONFIRM_SIGN_UP') {
              await auth.resendSignUpCode({ username })
              set(2)
            } else if (res.nextStep.signInStep === 'RESET_PASSWORD') {
              await auth.resetPassword({ username })
              set(4)
            } else tell('Additional verification required. Contact your administrator.')
          }
          if (step === 1) {
            await auth.signUp({ username, password, options: { userAttributes: { email: username } } })
            set(2)
          }
          if (step === 2) {
            await auth.confirmSignUp({ username, confirmationCode })
            set(0)
            tell('Email verified. Sign in to continue.')
          }
          if (step === 3) {
            await auth.resetPassword({ username })
            set(4)
          }
          if (step === 4) {
            await auth.confirmResetPassword({ username, confirmationCode, newPassword: password })
            set(0)
            tell('Password updated.')
          }
        } catch (e) {
          tell(e instanceof Error ? e.message : 'Unable to sign in.')
        } finally {
          wait(false)
        }
      }}
    >
      <Label title={ui.email}>
        <input
          required
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => change(e.target.value)}
        />
      </Label>
      {(step === 2 || step === 4) && (
        <Label title={ui.verificationCode}>
          <input name="code" required autoComplete="one-time-code" />
        </Label>
      )}
      {step !== 2 && step !== 3 && (
        <Label title={ui.password}>
          <input
            type="password"
            name="password"
            required
            autoComplete={step ? 'new-password' : 'current-password'}
          />
        </Label>
      )}
      {message && <p role="status">{message}</p>}
      <button disabled={busy}>{steps[step]}</button>
      {step !== 0 ? (
        <button type="button" className="sub" onClick={() => set(0)}>
          {ui.backToSignIn}
        </button>
      ) : (
        [1, 3].map((n) => (
          <button type="button" className="sub" key={n} onClick={() => set(n)}>
            {steps[n]}
          </button>
        ))
      )}
    </form>
  )
}
