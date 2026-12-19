import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { displayName } from '../../shared/authValidation'
import { localDate, hm, type Alert } from '../../shared/dataModels'
import { places, coords } from '../../shared/demoUsersAndPlaces'
import { ui } from '../uiText'
import { signOut } from '../AppLayout'
import { useMe, demo, useGet, useApiMutation } from '../apiClient'
import { State, Heading } from '../components/SharedUI'
import { LocationPicker } from '../maps/LocationPicker'
const deliveryLabel: Record<Alert['delivery'], string> = {
  IN_APP: 'In app',
  QUEUED: 'In app · Email queued',
  ATTEMPTED: 'In app · Published to SNS (inbox unconfirmed)',
  CONFIRMED: 'In app · Email delivery confirmed',
  FAILED: 'In app · Email failed',
}
const emailStatusText = (available?: boolean, status?: string, optIn?: boolean) => {
  if (!available) return 'Email alerts are currently disabled on this server.'
  if (status === 'CONFIRMED' && optIn)
    return 'Subscription confirmed · Alerts publish to your private SNS topic for your verified account email (inbox delivery is not tracked).'
  if (status === 'PENDING_CONFIRMATION' && optIn)
    return 'Pending confirmation · Click Confirm subscription in the AWS Notifications email before alerts are sent.'
  if (status === 'UNSUBSCRIBED')
    return 'Unsubscribed · Re-enable and save to receive a new confirmation link.'
  if (status === 'FAILED') return 'Email topic check failed · Re-save to retry or check later.'
  return 'Send a confirmation link to your verified account email for significant JourneyWatch updates.'
}
export function Alerts() {
  const q = useGet<Alert[]>('/alerts'),
    a = useApiMutation()
  return (
    <>
      <Heading
        title={ui.alerts}
        desc={'Forecast changes and monitoring history.'}
        action={
          <button className="sub" onClick={() => q.refetch()}>
            {ui.refreshInbox}
          </button>
        }
      />
      {a.error && <State error={a.error} />}
      {!q.data ? (
        <State error={q.error} retry={q.refetch} />
      ) : !q.data.length ? (
        <div className="card">Your inbox is clear.</div>
      ) : (
        [...q.data]
          .sort((a, b) => b.at.localeCompare(a.at))
          .map((x) => (
            <div key={x.id} className="card stack">
              <h2>
                <Bell />
                {x.title}
              </h2>
              <small>
                {localDate(Date.parse(x.at))} · {hm(x.at)} IST · {x.read ? 'Read' : 'Unread'} ·{' '}
                {deliveryLabel[x.delivery]}
              </small>
              {x.details?.slice(1).map((d, i) => (
                <p key={i}>{d}</p>
              ))}
              <div className="actions">
                <Link className="btn" to={x.to}>
                  {ui.viewDetails}
                </Link>
                <button
                  className="sub"
                  onClick={() =>
                    a.mutate({ path: '/alerts/' + x.id, method: 'PATCH', body: { read: !x.read } })
                  }
                >
                  Mark {x.read ? 'unread' : 'read'}
                </button>
              </div>
            </div>
          ))
      )}
    </>
  )
}
export function Profile() {
  const me = useMe(),
    a = useApiMutation()
  const [name, setName] = useState(me.name)
  const [nameError, setNameError] = useState<string | null>(null)
  const [location, set] = useState(me.location || (demo ? coords(places[0]) : undefined))
  const parsedName = displayName.safeParse(name)
  if (me.guest)
    return (
      <section className="card stack">
        <h1>Guest session</h1>
        <p>Sign in or create a local account to save plans and enable JourneyWatch.</p>
        <a className="btn" href="/auth">
          Sign in or register
        </a>
      </section>
    )
  return (
    <>
      <Heading
        title={ui.profile}
        action={
          <button className="sub" onClick={signOut}>
            {ui.signOut}
          </button>
        }
        desc={me.name + ' · Traveller'}
      />
      <section className="card stack">
        <h2>{ui.personalPlanning}</h2>
        <LocationPicker title={ui.defaultLocation} value={location} onChange={set} />
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const check = displayName.safeParse(name)
            if (!check.success) {
              setNameError(check.error.issues[0]?.message || 'Enter a display name.')
              return
            }
            setNameError(null)
            const fd = new FormData(e.currentTarget)
            a.mutate({
              path: '/me',
              method: 'PATCH',
              body: {
                name: check.data,
                location,
                alerts: fd.has('alerts'),
                ...(me.emailAlertsAvailable || me.emailOptIn ? { emailOptIn: fd.has('email') } : {}),
              },
            })
          }}
        >
          <label>
            {ui.displayName}
            <input
              name="name"
              required
              maxLength={50}
              autoComplete="name"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                if (nameError) setNameError(null)
              }}
              aria-invalid={!!nameError || (name.length > 0 && !parsedName.success) || undefined}
            />
          </label>
          {nameError && (
            <small className="field-error" role="alert">
              {nameError}
            </small>
          )}
          <label className="check">
            <input name="alerts" type="checkbox" defaultChecked={me.alerts !== false} />
            Allow alerts for opted-in plans
          </label>
          <label className="check">
            <input
              name="email"
              type="checkbox"
              defaultChecked={me.emailOptIn}
              disabled={!me.emailAlertsAvailable && !me.emailOptIn}
            />
            Email notifications for significant updates
          </label>
          <small>{emailStatusText(me.emailAlertsAvailable, me.emailStatus, me.emailOptIn)}</small>
          <div className="actions">
            <button disabled={a.isPending}>{ui.savePreferences}</button>
            {me.emailAlertsAvailable && me.emailStatus === 'PENDING_CONFIRMATION' && (
              <button
                type="button"
                className="sub"
                disabled={a.isPending}
                onClick={() => a.mutate({ path: '/me', method: 'PATCH', body: { emailOptIn: true } })}
              >
                Resend confirmation
              </button>
            )}
            {a.isSuccess && 'Saved'}
          </div>
        </form>
        {a.error && <State error={a.error} />}
      </section>
    </>
  )
}
