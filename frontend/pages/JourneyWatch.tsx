import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Clock3, Radar, RefreshCw, CalendarDays, Bell } from 'lucide-react'
import {
  type Alert,
  type Plan,
  type Reading,
  type WatchAction,
  hm,
  localDate,
} from '../../shared/dataModels'
import { useApiMutation, useGet, useMe, fmt } from '../apiClient'
import { Heading, State } from '../components/SharedUI'
import '../styles/watch.css'

const stamp = (value?: string) =>
  value ? localDate(Date.parse(value)) + ' · ' + hm(value) + ' IST' : '—'
const fields = [
  ['visibility', 'Visibility', 'm'],
  ['pm25', 'PM2.5', 'µg/m³'],
  ['pm10', 'PM10', 'µg/m³'],
  ['precipitation', 'Precipitation', '%'],
  ['temperature', 'Temperature', '°C'],
  ['wind', 'Wind', 'km/h'],
] as const

function ForecastRow({ after, before }: { after: Reading; before?: Reading }) {
  return (
    <div className="watch-reading">
      <h3>
        {after.label} {after.stale && '· Stale'} {after.weather?.join(' · ')}
      </h3>
      <dl>
        {fields.map(([key, label, unit]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              {before && <span>{fmt(before[key])} → </span>}
              {fmt(after[key])} {unit}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
function Monitor({ plan: p, scheduled }: { plan: Plan; scheduled: boolean }) {
  const act = useApiMutation(),
    w = p.watch,
    state = w?.state ?? (p.alerts ? 'active' : 'off')
  const active = state === 'active',
    paused = state === 'paused',
    ended = state === 'completed'
  function change(action: WatchAction) {
    act.mutate({ path: '/plans/' + p.id + '/monitor', body: { action, revision: p.revision } })
  }
  return (
    <section id={p.id} className="card stack monitor" aria-label={p.title}>
      <div className="row">
        <div>
          <span className="eyebrow">
            {'stops' in p.input ? 'TripShield' : 'mode' in p.input ? 'FogGuard' : 'SmogSense'} ·{' '}
            {stamp(p.start)}
          </span>
          <h2>{p.title}</h2>
        </div>
        <span className={'pill ' + (active ? 'good' : paused ? 'warn' : 'neutral')}>
          {active ? 'Monitoring' : paused ? 'Paused' : ended ? 'Complete' : 'Off'}
        </span>
      </div>
      {'stops' in p.input && <p>{p.input.stops.map((s) => s.name).join(' → ')}</p>}
      <div className="watch-schedule">
        <small>
          <Clock3 /> Last checked {stamp(w?.lastChecked ?? p.generatedAt)}
        </small>
        <small>
          <CalendarDays /> Next check {scheduled ? stamp(w?.nextCheck) : 'Manual only'}
        </small>
      </div>
      {w?.failure && (
        <div role="alert" className="error">
          {w.failure} Showing the previous check.
        </div>
      )}
      {w?.changes.length ? (
        <div className="watch-changes">
          <b>Forecast changes</b>
          {w.changes.map((message, i) => (
            <p key={i}>{message}</p>
          ))}
        </div>
      ) : (
        <p>
          {w?.previous && !w.failure ? 'No significant deterioration since the previous check. ' : ''}
          {!w?.proposal && p.summary}
        </p>
      )}
      {w?.proposal && !ended && (
        <div className="proposal stack">
          <b>Proposed schedule</b>
          <h3>{w.proposal.summary}</h3>
          <p>{p.summary} Your saved schedule stays unchanged until you accept.</p>
          <div className="actions">
            <button disabled={act.isPending} onClick={() => change('accept')}>
              Accept changes
            </button>
            <button className="sub" disabled={act.isPending} onClick={() => change('reject')}>
              Reject
            </button>
          </div>
        </div>
      )}
      {w && w.current.length > 0 && (
        <details>
          <summary>
            {w.previous ? 'Previous → latest forecast' : 'Forecast details'} · {w.current.length}{' '}
            readings
          </summary>
          {w.current.map((a, i) => (
            <ForecastRow key={i} after={a} before={w.previous?.find((b) => b.label === a.label)} />
          ))}
        </details>
      )}
      {act.error && <State error={act.error} />}
      {act.isPending && <p role="status">Updating JourneyWatch…</p>}
      <div className="actions">
        {!ended && (
          <>
            <button
              disabled={act.isPending}
              className={active ? 'sub' : ''}
              onClick={() => change(active ? 'pause' : paused ? 'resume' : 'enable')}
            >
              {active ? 'Pause' : paused ? 'Resume' : 'Enable monitoring'}
            </button>
            <button
              className="sub"
              disabled={act.isPending}
              onClick={() => act.mutate({ path: '/plans/' + p.id + '/refresh' })}
            >
              <RefreshCw />
              Refresh now
            </button>
            {(active || paused) && (
              <button disabled={act.isPending} onClick={() => change('disable')}>
                Disable monitoring
              </button>
            )}
          </>
        )}
        <Link
          to={'stops' in p.input ? '/app/trip' : 'mode' in p.input ? '/app/travel' : '/app/air'}
          state={{ plan: p }}
          className="textlink"
        >
          Open &amp; edit
        </Link>
      </div>
    </section>
  )
}
export default function JourneyWatch() {
  const me = useMe(),
    q = useGet<Plan[]>('/plans'),
    notices = useGet<Alert[]>('/alerts')
  const { hash } = useLocation()
  const ready = !!q.data
  useEffect(() => {
    if (ready && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [ready, hash])
  const plans = [...(q.data ?? [])].sort(
    (a, b) => Number(b.alerts) - Number(a.alerts) || a.start.localeCompare(b.start),
  )
  return (
    <>
      <Heading
        title="JourneyWatch"
        desc="Track changes to your journeys and review new schedules."
        action={
          <Link className="sub" to="/app/alerts">
            <Bell />
            Notifications · {notices.data?.filter((a) => !a.read).length ?? 0}
          </Link>
        }
      />
      <div className="result">
        <div>
          <h2>
            <Radar />
            {plans.filter((p) => p.alerts).length} monitored plans
          </h2>
          <p>
            {me.scheduler
              ? 'Checks run every 30 minutes while the backend is running. Trip progress uses scheduled times.'
              : 'Automatic checks are inactive here. Use Refresh now to compare forecasts.'}
          </p>
          {me.alerts === false && <p>Notifications are muted in Profile &amp; Settings.</p>}
        </div>
      </div>
      {!q.data ? (
        <State error={q.error} retry={q.refetch} />
      ) : plans.length ? (
        plans.map((p) => <Monitor key={p.id} plan={p} scheduled={!!me.scheduler} />)
      ) : (
        <section className="card stack">
          <h2>Start with a saved plan</h2>
          <p>Save a drive, activity or itinerary to monitor it here.</p>
          <div className="actions">
            {me.guest && (
              <a href="/auth?next=/app/watch" className="btn">
                Sign in
              </a>
            )}
            <Link className="sub" to="/app/travel">
              FogGuard
            </Link>
            <Link className="sub" to="/app/air">
              SmogSense
            </Link>
            <Link className="sub" to="/app/trip">
              TripShield
            </Link>
          </div>
        </section>
      )}
    </>
  )
}
