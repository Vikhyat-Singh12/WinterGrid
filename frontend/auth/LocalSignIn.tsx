import { useQueryClient } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Label, State } from '../components/SharedUI'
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
    [busy, wait] = useState(false),
    [error, fail] = useState<Error | null>(null)
  const safe = next?.startsWith('/app/') ? next : undefined
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        const fields = Object.fromEntries(new FormData(e.currentTarget))
        wait(true)
        fail(null)
        try {
          await startSession({ ...fields, action: create ? 'register' : 'login' })
          if (onSignedIn) return await onSignedIn()
          // Re-enter the app to clear the preceding tab identity and query cache.
          location.assign(safe || '/app')
        } catch (e) {
          fail(e as Error)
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
        <Label title="Display name">
          <input required maxLength={50} name="name" autoComplete="nickname" />
        </Label>
      )}
      <Label title="Username">
        <input required minLength={3} maxLength={48} autoComplete="username" name="username" />
      </Label>
      <Label title="Password">
        <input
          required
          minLength={10}
          maxLength={128}
          type="password"
          name="password"
          autoComplete={create ? 'new-password' : 'current-password'}
          placeholder="At least 10 characters"
        />
      </Label>
      {error && <State error={error} />}
      <button disabled={busy}>
        {create ? 'Create account' : 'Sign in'}
        <ArrowRight />
      </button>
      <button
        type="button"
        className="sub"
        onClick={() => {
          set(!create)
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
