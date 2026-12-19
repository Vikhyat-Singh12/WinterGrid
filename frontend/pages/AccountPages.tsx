import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { localDate, hm, type Alert } from '../../shared/dataModels'
import { places, coords } from '../../shared/demoUsersAndPlaces'
import { ui } from '../uiText'
import { signOut } from '../AppLayout'
import { useMe, demo, useGet, useApiMutation } from '../apiClient'
import { State, Heading } from '../components/SharedUI'
import { LocationPicker } from '../maps/LocationPicker'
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
                {localDate(Date.parse(x.at))} · {hm(x.at)} IST · {x.read ? 'Read' : 'Unread'} · In app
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
  const [location, set] = useState(me.location || (demo ? coords(places[0]) : undefined))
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
            const fd = new FormData(e.currentTarget)
            a.mutate({
              path: '/me',
              method: 'PATCH',
              body: { location, alerts: fd.has('alerts'), emailOptIn: fd.has('email') },
            })
          }}
        >
          <label className="check">
            <input name="alerts" type="checkbox" defaultChecked={me.alerts !== false} />
            Allow alerts for opted-in plans
          </label>
          <label className="check">
            <input name="email" type="checkbox" defaultChecked={me.emailOptIn} />
            Email opt-in · disabled unless configured for confirmed testers
          </label>
          <div className="actions">
            <button>{ui.savePreferences}</button>
            {a.isSuccess && 'Saved'}
          </div>
        </form>
        {a.error && <State error={a.error} />}
      </section>
    </>
  )
}
