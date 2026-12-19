import { useMemo } from 'react'
import { Clock3, Route, Shuffle } from 'lucide-react'
import { hm, localDate, minute, iso, type Trip } from '../../shared/dataModels'
import type { TripResult, Itinerary } from '../../backend/planning/tripOptimizer'
import { fmt } from '../apiClient'
import OpenStreetMap from '../maps/OpenStreetMap'
import { Guidance } from './SharedUI'

function Comparison({ title, plan, max }: { title: string; plan: Itinerary; max: number }) {
  return (
    <article className="card stack">
      <div className="row">
        <h2>{title}</h2>
        <small>
          {hm(plan.start)} – {hm(plan.end)}
        </small>
      </div>
      <h3>
        {fmt(plan.km)} km · {fmt(plan.minutes)} min driving
      </h3>
      <p>
        {fmt(plan.waiting)} min waiting · {fmt(plan.flagged)} min low visibility
      </p>
      {plan.exposure == null ? (
        <small>Forecast exposure unavailable</small>
      ) : (
        <>
          <div className="exposure-bar">
            <span style={{ width: (100 * plan.exposure) / max + '%' }} />
          </div>
          <b>{fmt(plan.exposure)} weighted min of exposure</b>
        </>
      )}
      {plan.issues.map((issue, i) => (
        <small key={i}>{issue}</small>
      ))}
    </article>
  )
}
const stamp = (v: string) => localDate(Date.parse(v)) + ' · ' + hm(v)
export function TripReport({
  result: r,
  trip,
  simulate,
}: {
  result: TripResult
  trip: Trip
  simulate: (time: string, order?: number[]) => void
}) {
  const plan = r.best ?? r.baseline
  const map = useMemo(
    () => ({
      shape: r.shape,
      stops: [
        { name: trip.originName || 'Start', point: trip.origin },
        ...plan.order.map((i) => ({ name: trip.stops[i - 1].name, point: trip.stops[i - 1].location })),
      ],
    }),
    [r, plan, trip],
  )
  const max = Math.max(1, r.baseline.exposure ?? 0, plan.exposure ?? 0)
  return (
    <>
      <section className={'result ' + (r.best ? '' : 'review')} aria-live="polite">
        <div>
          <span className="eyebrow">
            {r.coverage.feasible} feasible · {r.coverage.total} schedules checked
          </span>
          <h2>
            {r.best
              ? 'Depart at ' + hm(plan.start) + ' IST'
              : r.coverage.feasible
                ? 'Forecast review required'
                : 'No feasible itinerary'}
          </h2>
          <p>{r.reasons.join(' ')}</p>
        </div>
      </section>
      <div className="actions">
        <b>
          <Shuffle className="inline" /> What if
        </b>
        <button className="sub" onClick={() => simulate(iso(Date.parse(trip.departure) + 30 * minute))}>
          Leave 30 min later
        </button>
        {r.best && plan.id !== r.baseline.id && (
          <button onClick={() => simulate(plan.start, plan.order)}>Use suggested schedule</button>
        )}
        <small>
          {r.baseline.issues.length
            ? 'Use a feasible schedule before saving.'
            : 'Save uses the order and departure in the form.'}
        </small>
      </div>
      <div className="pair">
        <Comparison title="Original" plan={r.baseline} max={max} />
        {r.best ? (
          <Comparison title="Optimized" plan={plan} max={max} />
        ) : (
          <div className="card">
            <h2>Review your schedule</h2>
            <p>
              Only the original order is shown. Check constraints, flagged periods and forecast
              availability.
            </p>
          </div>
        )}
      </div>
      <details className="card">
        <summary>How we compare routes · {r.candidates.length} leading orders</summary>
        <p>
          We add each minute of driving and outdoor time multiplied by its FogGuard or SmogSense score
          divided by 100. Lower exposure is better. We exclude missing forecasts and visibility below 500
          m, then add 0.25 per driving minute, 0.1 per kilometre, 0.03 per waiting minute and 0.02 per
          minute of departure delay. Departure choices are 15 minutes apart, including your flexibility
          limit.
        </p>
        {r.candidates.map((c) => (
          <div key={c.id} className="item">
            <b>
              {hm(c.start)} · {c.order.map((i) => trip.stops[i - 1].name).join(' → ')}
            </b>
            <p>
              {fmt(c.km)} km · {fmt(c.minutes)} min driving · {fmt(c.exposure)} weighted min
            </p>
            <button className="textlink" onClick={() => simulate(c.start, c.order)}>
              Preview this order
            </button>
          </div>
        ))}
      </details>
      <div className="split trip-report">
        <section className="card stack">
          <h2>
            <Clock3 />
            {r.best ? 'Suggested' : 'Original'} itinerary
          </h2>
          <small>
            {stamp(plan.start)} IST · Depart from {map.stops[0].name}
          </small>
          {plan.steps.map((s, i) => {
            const h = s.hour
            return (
              <article key={i} className="trip-step">
                <span className="trip-number">{s.to ? i + 1 : 'S'}</span>
                <small>
                  {fmt(s.km)} km · {fmt(s.minutes)} min drive · {fmt(s.drive.minVisibility)} m minimum
                  visibility
                </small>
                <h3>{s.name}</h3>
                <p>
                  {stamp(s.arrival)} · {s.to ? 'Arrive' : 'Return'}
                </p>
                {s.to !== 0 && (
                  <p>
                    {s.activity ? 'Outdoor' : 'Indoor'} visit at {hm(s.visit)} · Leave {stamp(s.end)}
                  </p>
                )}
                {s.stale ? (
                  <small>Stale forecast</small>
                ) : !h ? (
                  <small>Arrival forecast unavailable</small>
                ) : (
                  <div className="trip-weather">
                    <span>{fmt(h.temperature)} °C</span>
                    <span>{fmt(h.visibility)} m visibility</span>
                    <span>{fmt(h.precipitation)}% precipitation</span>
                    <span>PM2.5 {fmt(h.pm25)} µg/m³</span>
                    <span>PM10 {fmt(h.pm10)} µg/m³</span>
                    <span>{fmt(h.wind)} km/h wind</span>
                  </div>
                )}
                {s.activity && (
                  <small>
                    Outdoor score {fmt(s.activity.score)} over {fmt(s.activity.minutes)} min ·{' '}
                    {s.activity.reason}
                  </small>
                )}
              </article>
            )
          })}
        </section>
        <section className="card stack trip-map">
          <h2>
            <Route />
            Route overview
          </h2>
          <OpenStreetMap trip={map} />
          <small>S marks your start. Select a number to identify a visit.</small>
          <Guidance result={r} />
        </section>
      </div>
    </>
  )
}
