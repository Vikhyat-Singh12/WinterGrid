import { ui } from '../uiText'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  displayName,
  getCognitoPasswordIssue,
  getCognitoPasswordRules,
} from '../../shared/authValidation'
import * as auth from './cognitoClient'
import { AuthFormSkeleton, Label } from '../components/SharedUI'
import { PasswordChecklist, PasswordInput } from './AuthFields'

const steps = ['Sign in', 'Create account', 'Verify email', 'Recover password', 'Set new password']

function safeNext(search: string) {
  const dest = new URLSearchParams(search).get('next')
  return dest?.startsWith('/app/') ? dest : '/app'
}

function isAlreadySignedInError(err: unknown) {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'UserAlreadyAuthenticatedException'
  )
}

async function signInWithRetry(username: string, password: string) {
  try {
    return await auth.signIn({ username, password })
  } catch (err) {
    if (isAlreadySignedInError(err)) {
      await auth.signOut()
      return await auth.signIn({ username, password })
    }
    throw err
  }
}

export default function CognitoSignIn() {
  const navigate = useNavigate()
  const routerLocation = useLocation()
  const [checkingSession, setCheckingSession] = useState(auth.configured),
    [step, set] = useState(0),
    [name, setName] = useState(''),
    [email, change] = useState(''),
    [password, setPassword] = useState(''),
    [message, tell] = useState(''),
    [busy, wait] = useState(false)

  useEffect(() => {
    if (!auth.configured) return
    let active = true
    auth
      .fetchAuthSession()
      .then((session) => {
        if (!active) return
        const token = session.tokens?.accessToken
        const exp = token?.payload?.exp
        if (token && (typeof exp !== 'number' || exp * 1000 > Date.now())) {
          navigate(safeNext(routerLocation.search), { replace: true })
          return
        }
        setCheckingSession(false)
      })
      .catch(() => {
        if (active) setCheckingSession(false)
      })
    return () => {
      active = false
    }
  }, [navigate, routerLocation.search])

  if (!auth.configured) return <p role="alert">{ui.cognitoIsNotConfiguredUseThe}</p>
  if (checkingSession) return <AuthFormSkeleton />

  const isRegister = step === 1
  const isResetPassword = step === 4
  const showPassword = step !== 2 && step !== 3
  const showChecklist = isRegister || isResetPassword
  const passwordRules = getCognitoPasswordRules(password)
  const passwordIssue = showChecklist ? getCognitoPasswordIssue(password) : null
  const parsedName = isRegister ? displayName.safeParse(name) : null
  const nameIssue = isRegister && name.length > 0 && !parsedName?.success
    ? parsedName?.error.issues[0]?.message
    : null
  const trimmedEmail = email.trim()
  const submitBlocked =
    busy ||
    (isRegister && (!parsedName?.success || !trimmedEmail || !!passwordIssue)) ||
    (isResetPassword && (!trimmedEmail || !!passwordIssue))

  function goToStep(next: number, notice = '') {
    set(next)
    setPassword('')
    tell(notice)
  }

  return (
    <form
      className="stack"
      noValidate={isRegister || isResetPassword}
      onSubmit={async (e) => {
        e.preventDefault()
        tell('')
        const fd = new FormData(e.currentTarget),
          username = trimmedEmail,
          confirmationCode = String(fd.get('code') || '').trim()
        if (isRegister) {
          const validName = displayName.safeParse(name)
          if (!validName.success) {
            tell(validName.error.issues[0]?.message || 'Enter a display name.')
            return
          }
          if (!username || !e.currentTarget.querySelector<HTMLInputElement>('input[type="email"]')?.checkValidity()) {
            tell('Enter a valid email address.')
            return
          }
          if (passwordIssue) {
            tell(passwordIssue)
            return
          }
        }
        if (isResetPassword) {
          if (!username) {
            tell('Enter your email address.')
            return
          }
          if (!confirmationCode) {
            tell('Enter the verification code sent to your email.')
            return
          }
          if (passwordIssue) {
            tell(passwordIssue)
            return
          }
        }
        wait(true)
        try {
          if (step === 0) {
            const res = await signInWithRetry(username, password)
            if (res.isSignedIn) {
              setPassword('')
              location.assign(safeNext(routerLocation.search))
            } else if (res.nextStep.signInStep === 'CONFIRM_SIGN_UP') {
              await auth.resendSignUpCode({ username })
              goToStep(2)
            } else if (res.nextStep.signInStep === 'RESET_PASSWORD') {
              await auth.resetPassword({ username })
              goToStep(4)
            } else tell('Additional verification required. Contact your administrator.')
          }
          if (step === 1) {
            const cleanName = displayName.parse(name)
            await auth.signUp({
              username,
              password,
              options: { userAttributes: { email: username, name: cleanName } },
            })
            goToStep(2, 'Verification code sent. Check your email.')
          }
          if (step === 2) {
            await auth.confirmSignUp({ username, confirmationCode })
            goToStep(0, 'Email verified. Sign in to continue.')
          }
          if (step === 3) {
            await auth.resetPassword({ username })
            goToStep(4, 'Verification code sent. Check your email.')
          }
          if (step === 4) {
            await auth.confirmResetPassword({ username, confirmationCode, newPassword: password })
            goToStep(0, 'Password updated.')
          }
        } catch (err) {
          tell(err instanceof Error ? err.message : 'Unable to sign in.')
        } finally {
          wait(false)
        }
      }}
    >
      {isRegister && (
        <>
          <Label title={ui.displayName}>
            <input
              name="name"
              required
              maxLength={50}
              autoComplete="name"
              placeholder="How should we greet you?"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={!!nameIssue || undefined}
            />
          </Label>
          {nameIssue && (
            <small className="field-error" role="alert">
              {nameIssue}
            </small>
          )}
        </>
      )}
      <Label title={ui.email}>
        <input
          required
          type="email"
          autoComplete="email"
          placeholder={isRegister ? 'Enter a real email (verification code required)' : undefined}
          value={email}
          onChange={(e) => change(e.target.value)}
        />
      </Label>
      {(step === 2 || step === 4) && (
        <Label title={ui.verificationCode}>
          <input name="code" required autoComplete="one-time-code" />
        </Label>
      )}
      {showPassword && (
        <>
          <Label title={ui.password}>
            <PasswordInput
              key={step}
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              maxLength={256}
              autoComplete={step ? 'new-password' : 'current-password'}
              describedBy={showChecklist ? 'cognito-password-rules' : undefined}
              invalid={showChecklist && password.length > 0 && !!passwordIssue}
            />
          </Label>
          {showChecklist && (
            <>
              <PasswordChecklist id="cognito-password-rules" rules={passwordRules} />
              {password.length > 0 && /^\s|\s$/.test(password) && (
                <small className="field-error" role="alert">
                  Do not start or end the password with a space.
                </small>
              )}
            </>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      <button disabled={submitBlocked}>{steps[step]}</button>
      {step !== 0 ? (
        <button type="button" className="sub" onClick={() => goToStep(0)}>
          {ui.backToSignIn}
        </button>
      ) : (
        [1, 3].map((n) => (
          <button type="button" className="sub" key={n} onClick={() => goToStep(n)}>
            {steps[n]}
          </button>
        ))
      )}
    </form>
  )
}
