import { copy, driveDifference, ui } from '../uiText'
import { lazy, Suspense, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useQuery } from '@tanstack/react-query'
import { MapPin, Clock3, Route as RouteIcon, ArrowRight } from 'lucide-react'
import { LocationPicker } from '../maps/LocationPicker'
import { GuestSignIn } from '../auth/LocalSignIn'
import { SavePlan, usePlanToEdit } from './SavedPlans'
import { hm, ist, localDate, minute, road, type Road } from '../../shared/dataModels'
import type { Journey, RoadResult } from '../../backend/planning/forecastRanking'
import { coords, places } from '../../shared/demoUsersAndPlaces'
import { api, demo, loopback, fmt, useMe } from '../apiClient'
import { Heading, Label, Guidance, Status, State } from '../components/SharedUI'
import { DemoRouteDiagram } from '../maps/DemoRouteDiagram'
const OpenStreetMap = lazy(() => import('../maps/OpenStreetMap'))
const AmazonRouteMap = lazy(() => import('../maps/AmazonRouteMap'))
export function FogGuard() {
  const me = useMe(),
    edit = usePlanToEdit()?.input,
    p = edit && 'mode' in edit ? edit : undefined
  const [origin, from] = useState(p?.origin || me.location || (demo ? coords(places[0]) : undefined)),
    [destination, to] = useState(p?.destination || (demo ? coords(places[1]) : undefined))
  const [initialDeparture] = useState(
    () => Math.ceil((me.now + 15 * minute) / (30 * minute)) * 30 * minute,
  )
  const { register, watch, reset, setValue, getFieldState } = useForm({
    defaultValues: {
      day: p
        ? localDate(Date.parse(p.departure))
        : localDate(demo ? me.now + 86400000 : initialDeparture),
      start: p ? hm(p.departure) : demo ? '06:00' : hm(initialDeparture),
      latest: p ? hm(p.latestDeparture) : demo ? '06:00' : hm(initialDeparture + 60 * minute),
    },
  })
  const f = watch()
  const travelDay = (t: string) =>
    t < f.start && f.day && Number.isFinite(Date.parse(ist(f.day, '00:00')))
      ? localDate(Date.parse(ist(f.day, '00:00')) + 86400000)
      : f.day
  const input = road.safeParse({
    origin,
    destination,
    mode: 'CAR',
    departure: ist(f.day, f.start),
    latestDeparture: ist(travelDay(f.latest), f.latest),
  })
  const { data, error, refetch } = useQuery({
    queryKey: ['road', input.data],
    queryFn: ({ signal }) => api<RoadResult>('/analyze/road', 'POST', input.data, signal),
    enabled: input.success,
  })
  return (
    <>
      <Heading
        title={copy.travel}
        desc={ui.compareRoutesByTheForecastAt}
        action={
          <div className="actions">
            {loopback && me.guest && <GuestSignIn />}
            <button
              className="sub"
              onClick={() => {
                reset()
                from(p?.origin || me.location || (demo ? coords(places[0]) : undefined))
                to(p?.destination || (demo ? coords(places[1]) : undefined))
              }}
            >
              {ui.reset}
            </button>
            {!error && data && input.data && !me.guest && (
              <SavePlan key={JSON.stringify(input.data)} input={input.data} />
            )}
          </div>
        }
      />
      <div className="card formgrid travelgrid">
        <LocationPicker title={ui.from} value={origin} onChange={from} />
        <LocationPicker title={ui.to} value={destination} onChange={to} />
        <Label title={ui.travelDate}>
          <input type="date" {...register('day')} />
        </Label>
        <Label title={ui.departAt}>
          <input
            type="time"
            {...register('start', {
              onChange: (e) => {
                const start = Date.parse(ist(f.day, e.target.value))
                if (!p && !demo && !getFieldState('latest').isDirty && Number.isFinite(start))
                  setValue('latest', hm(start + 60 * minute))
              },
            })}
          />
        </Label>
        <Label title={ui.leaveBy}>
          <input type="time" {...register('latest')} />
        </Label>
      </div>
      {input.success && travelDay(f.latest) !== f.day && (
        <p>Departure window ends on {travelDay(f.latest)} IST.</p>
      )}
      {!origin || !destination ? (
        <div className="empty-location">
          <MapPin />
          <div>
            <h2>Choose your route</h2>
            <p>
              Use From and To to search for places, share your position or select pins. The comparison
              starts when both points are set. Times are in IST.
            </p>
          </div>
        </div>
      ) : !input.success ? (
        <div className="error" role="alert">
          {input.error.issues[0].message}
        </div>
      ) : data && !error ? (
        <Comparison key={JSON.stringify(input.data)} r={data} input={input.data} />
      ) : (
        <State error={error} retry={refetch} />
      )}
    </>
  )
}
function Comparison({ r, input }: { r: RoadResult; input: Road }) {
  const best = r.candidates.find((c) => c.id === r.recommendedId)
  const requested = r.candidates.find((c) => c.id === r.requestedId)
  const [sel, select] = useState<Journey>(best || r.baseline)
  const active = r.candidates.find((j) => j.id === sel.id) || r.baseline
  const options = r.candidates.filter((c) => c.start === active.start)
  return (
    <>
      <section className={'result ' + (!best ? 'review' : '')} aria-live="polite">
        <div>
          <span className="eyebrow">
            {copy.guidance} · {hm(r.generatedAt)} IST
          </span>
          <h2>{best ? 'Route ' + best.route + ' at ' + hm(best.start) : copy.review}</h2>
          <p>
            {r.reasons.join(' ')} {r.tradeOffs}
          </p>
          {input.latestDeparture !== input.departure && (
            <p>
              At {hm(input.departure)} · {requested ? 'Route ' + requested.route : 'Review required'}
            </p>
          )}
        </div>
        {best && (
          <strong className="drive-arrival">
            <Clock3 /> {fmt(best.minutes)} min ({driveDifference(best.extraMinutes)}) <ArrowRight />{' '}
            {hm(best.end)} IST
          </strong>
        )}
      </section>
      <section className="drive-comparison" aria-label="Routes by driving time">
        <div className="row">
          <h2>{options.length === 1 ? '1 available route' : options.length + ' routes'}</h2>
          <span className="small">
            {options.length === 1 ? 'No other distinct route found within ' : 'Fastest first · Up to '}
            {r.maxRouteDetourMinutes} min extra driving
          </span>
        </div>
        <div className="drive-list">
          {options.map((option) => (
            <button
              type="button"
              className="option"
              key={option.route}
              aria-pressed={option.id === active.id}
              onClick={() => select(option)}
            >
              <span className="row">
                <b>Route {option.route}</b>
                <small>{fmt(option.km)} km</small>
              </span>
              <span className="drive-time">
                {fmt(option.minutes)} min
                <span className={option.extraMinutes === 0 ? 'fastest' : ''}>
                  ({driveDifference(option.extraMinutes)})
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>
      <div className="split">
        <div className="card">
          <h2>
            <RouteIcon /> {ui.routeOverview}
          </h2>
          <details open className="map">
            <summary>{ui.mapCrossings}</summary>
            {r.dataMode === 'live' || r.provider.includes('OSRM') ? (
              <Suspense fallback={<State />}>
                <OpenStreetMap comparison={{ r, active, select }} />
              </Suspense>
            ) : r.dataMode === 'aws' ? (
              <Suspense fallback={<State />}>
                <AmazonRouteMap r={r} active={active} select={select} />
              </Suspense>
            ) : (
              <DemoRouteDiagram options={options} active={active} select={select} />
            )}
          </details>
          <Guidance result={r} />
        </div>
        <section className="card">
          <h2>{ui.compareDepartures}</h2>
          <p className="small">{copy.experimental} · visibility carries 65%.</p>
          <div className="options">
            {r.candidates.map((c) => (
              <button
                key={c.id}
                className={'option ' + (active.id === c.id ? 'selected' : '')}
                onClick={() => select(c)}
                aria-pressed={active.id === c.id}
              >
                <div className="row">
                  <b>
                    {c.route} · {hm(c.start)} → {hm(c.end)}
                  </b>
                  <Status value={c.status} />
                </div>
                <span>
                  {fmt(c.minutes)} min ({driveDifference(c.extraMinutes)}) · {fmt(c.km)} km
                </span>
                <span className="small">
                  {c.score == null ? 'Incomplete coverage' : fmt(c.flagged) + ' min flagged'} · Min
                  visibility {fmt(c.minVisibility)}&nbsp;m
                </span>
                <small>
                  {c === best ? 'Recommended · ' : c.id === r.baseline.id ? 'Original · ' : ''}
                  {c.reason} · Score {fmt(c.score)}
                </small>
              </button>
            ))}
          </div>
        </section>
      </div>
      <section className="card">
        <h2>Route {active.route} · Passing times</h2>
        <p className="small drive-caption">
          {fmt(active.minutes)} min ({driveDifference(active.extraMinutes)}) · {fmt(active.km)} km
          {r.routes.find((route) => route.id === active.route)?.viaPoint &&
            ' · Routed through an intermediate point to explore another road'}
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Checkpoint',
                  'ETA (IST)',
                  'Forecast hour',
                  'Visibility',
                  'Temp',
                  'Humidity',
                  'PM2.5 / PM10',
                  'Condition',
                  'Source · age',
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {active.checkpoints.map((p, i) => (
                <tr key={i}>
                  <td>{p.name}</td>
                  <td>
                    {localDate(Date.parse(p.arrival)) !== localDate(Date.parse(active.start))
                      ? localDate(Date.parse(p.arrival)) + ' '
                      : ''}
                    {hm(p.arrival)}
                  </td>
                  <td>{p.hour ? hm(p.hour.validAt) : '—'}</td>
                  <td>{fmt(p.hour?.visibility)} m</td>
                  <td>{fmt(p.hour?.temperature)} °C</td>
                  <td>{fmt(p.hour?.humidity)}%</td>
                  <td>
                    {fmt(p.hour?.pm25)} / {fmt(p.hour?.pm10)} µg/m³
                  </td>
                  <td>{p.condition}</td>
                  <td>
                    {p.source} · Weather{' '}
                    {p.fetchedAt
                      ? Math.round((Date.parse(r.generatedAt) - Date.parse(p.fetchedAt)) / 60000) +
                        ' min'
                      : '—'}{' '}
                    · Air{' '}
                    {p.airFetchedAt
                      ? Math.round((Date.parse(r.generatedAt) - Date.parse(p.airFetchedAt)) / 60000) +
                        ' min'
                      : r.dataMode === 'demo'
                        ? '0 min'
                        : '—'}{' '}
                    · {p.quality}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details>
          <summary>{ui.segmentEvidence}</summary>
          {active.evidence.map((x) => (
            <p key={x.from}>
              {hm(x.from)}–{hm(x.to)} · Forecast {x.hours.map((t) => (t ? hm(t) : '—')).join(', ')} ·{' '}
              {fmt(x.visibility)} m · {x.flag ? 'Flagged' : x.score == null ? 'Unknown' : 'No flag'}
            </p>
          ))}
        </details>
      </section>
    </>
  )
}
