import { useQueryClient } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { displayName, getLocalPasswordRules } from '../../shared/authValidation'
import { Label, State } from '../components/SharedUI'
import { PasswordChecklist, PasswordInput } from './AuthFields'
import { startSession, demoAvailable } from '../apiClient'
// Keep a guest comparison mounted and out of URLs and browser storage during sign-in.
export function GuestSignIn() {
  const dialog = useRef<HTMLDialogElement>(null)
  const client = useQueryClient()
  const [open, show] = useState(false)
  useEffect(() => {
    if (open) dialog.current?.showModal()
  }, [open])
  return (
    <>
      <button type="button" className="sub" onClick={() => show(true)}>
        Sign in to save
      </button>
      {open &&
        createPortal(
          <dialog
            aria-label="Sign in to save"
            className="location-dialog auth-dialog"
            ref={dialog}
            onClose={() => show(false)}
          >
            <LocalSignIn
              onSignedIn={async () => {
                dialog.current?.close()
                client.removeQueries({ type: 'inactive' })
                await client.invalidateQueries({ queryKey: ['/me'] })
              }}
            />
            <button type="button" className="sub" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </dialog>,
          document.body,
        )}
    </>
  )
}
export function LocalSignIn({ onSignedIn }: { onSignedIn?: () => Promise<void> }) {
  const q = new URLSearchParams(location.search),
    next = q.get('next')
  const [create, set] = useState(q.has('register')),
    [name, setName] = useState(''),
    [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [busy, wait] = useState(false),
    [error, fail] = useState<Error | null>(null)
  const safe = next?.startsWith('/app/') ? next : undefined
  const localRules = getLocalPasswordRules(password)
  const parsedName = create ? displayName.safeParse(name) : null
  const nameIssue = create && name.length > 0 && !parsedName?.success
    ? parsedName?.error.issues[0]?.message
    : null
  const validUsername = /^[a-zA-Z0-9._-]{3,48}$/.test(username.trim())
  const passwordValid = localRules.every((r) => r.met)
  const submitBlocked = busy || (create && (!parsedName?.success || !validUsername || !passwordValid))
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        if (create) {
          const validName = displayName.safeParse(name)
          if (!validName.success) {
            fail(Error(validName.error.issues[0]?.message || 'Enter a display name.'))
            return
          }
          if (!validUsername) {
            fail(Error('Use 3–48 letters, digits, dots, underscores or hyphens.'))
            return
          }
          if (!passwordValid) {
            fail(Error('Use a password of 10 to 128 characters.'))
            return
          }
        }
        wait(true)
        fail(null)
        try {
          const payload = create
            ? { action: 'register', name: displayName.parse(name), username: username.trim(), password }
            : { action: 'login', username: username.trim(), password }
          await startSession(payload)
          setPassword('')
          if (onSignedIn) return await onSignedIn()
          // Re-enter the app to clear the preceding tab identity and query cache.
          location.assign(safe || '/app')
        } catch (err) {
          fail(err as Error)
          wait(false)
        }
      }}
    >
      <div className="row">
        <span className="pill good">Live data</span>
        <small>Private to this computer</small>
      </div>
      <h2>{create ? 'Create local account' : 'Sign in locally'}</h2>
      {create && (
        <>
          <Label title="Display name">
            <input
              required
              maxLength={50}
              name="name"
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
      <Label title="Username">
        <input
          required
          minLength={3}
          maxLength={48}
          autoComplete="username"
          name="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </Label>
      <Label title="Password">
        <PasswordInput
          key={create ? 'register' : 'login'}
          name="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={10}
          maxLength={128}
          autoComplete={create ? 'new-password' : 'current-password'}
          placeholder="10 to 128 characters"
          describedBy={create ? 'local-password-rules' : undefined}
          invalid={create && password.length > 0 && !passwordValid}
        />
      </Label>
      {create && <PasswordChecklist id="local-password-rules" rules={localRules} />}
      {error && <State error={error} />}
      <button disabled={submitBlocked}>
        {create ? 'Create account' : 'Sign in'}
        <ArrowRight />
      </button>
      <button
        type="button"
        className="sub"
        onClick={() => {
          set(!create)
          setPassword('')
          fail(null)
        }}
      >
        {create ? 'Use an existing account' : 'Create local account'}
      </button>
      {onSignedIn ? null : (
        <button
          type="button"
          className="sub"
          disabled={busy}
          onClick={async () => {
            try {
              await startSession({ action: 'guest' })
              location.assign(safe || '/app/travel')
            } catch (e) {
              fail(e as Error)
            }
          }}
        >
          Continue as guest
        </button>
      )}
      {!onSignedIn && demoAvailable && (
        <a className="textlink" href="/auth?demo=1">
          Try demo with simulated data
        </a>
      )}
    </form>
  )
}
