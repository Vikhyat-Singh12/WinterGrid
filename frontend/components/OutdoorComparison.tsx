import { ArrowRight, CloudRain, Eye, Thermometer, Wind, Waves, Blend } from 'lucide-react'
import { hm } from '../../shared/dataModels'
import type { AirResult, Measures } from '../../backend/planning/forecastRanking'
import { Status } from './SharedUI'
import { fmt } from '../apiClient'
import { copy } from '../uiText'

type Window = AirResult['baseline']
const measures = [
  ['pm25', 'PM2.5', Waves],
  ['pm10', 'PM10', Blend],
  ['temperature', 'Temperature', Thermometer],
  ['visibility', 'Visibility', Eye],
  ['wind', 'Wind speed', Wind],
  ['precipitation', 'Precipitation chance', CloudRain],
] as const
const points = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
const factors = [
  ['particles', 'Particles'],
  ['cold', 'Cold'],
  ['visibility', 'Visibility'],
  ['weather', 'Wind & precipitation'],
] as const

function Measurements({ data, units }: { data: Measures; units: AirResult['units'] }) {
  return (
    <dl className="air-measures">
      {measures.map(([key, label, Icon]) => (
        <div key={key}>
          <dt>
            <Icon aria-hidden />
            {label}
          </dt>
          <dd>
            {fmt(data[key])} <small>{units[key]}</small>
          </dd>
        </div>
      ))}
    </dl>
  )
}

function WindowCard({
  value: c,
  units,
  suggested = false,
}: {
  value: Window
  units: AirResult['units']
  suggested?: boolean
}) {
  return (
    <section className={'card air-window' + (suggested ? ' air-suggested' : '')}>
      <div className="row">
        <h2>
          {suggested ? 'Suggested' : 'Original'} · {hm(c.start)}–{hm(c.end)}
        </h2>
        <Status value={c.status} />
      </div>
      <div className="air-score">
        <b>{fmt(c.score)}</b> <span>Concern score / 100</span>
      </div>
      {c.status !== 'OK' && <p className="small">{c.reason}</p>}
      <Measurements data={c} units={units} />
      <details>
        <summary>Hourly forecast details</summary>
        {c.evidence.map((x) => (
          <div className="air-hour" key={x.from}>
            <h3>
              {hm(x.from)}–{hm(x.to)} · {fmt(x.minutes)} min
            </h3>
            <small>
              {x.hours[0] ? hm(x.hours[0]) + ' IST forecast' : 'Forecast unavailable'} · Score{' '}
              {fmt(x.score)}
              {x.stale ? ' · Stale' : ''}
            </small>
            <Measurements data={x} units={units} />
          </div>
        ))}
      </details>
    </section>
  )
}

function Breakdown({ result: r, best }: { result: AirResult; best?: Window }) {
  const original = r.baseline.points,
    suggested = best?.points
  return (
    <section className="card air-breakdown">
      <h2>How the score is calculated</h2>
      <p className="small">
        {copy.experimental}.{' '}
        {original && suggested
          ? 'Original → suggested. '
          : original
            ? 'Original time. '
            : suggested
              ? 'Suggested time. '
              : ''}
        Each forecast hour counts in proportion to the minutes it covers.
      </p>
      <div className="air-factors">
        {factors.map(([key, title]) => {
          const delta = original && suggested ? suggested[key] - original[key] : null
          return (
            <div key={key}>
              <span>
                {title} · {fmt(r.weights[key])}%
              </span>
              <div>
                {original && <b>{points.format(original[key])}</b>}
                {original && suggested && <ArrowRight aria-label="to" />}
                {suggested && <b>{points.format(suggested[key])}</b>}
                <small>{original || suggested ? 'pts' : 'Unavailable'}</small>
                {delta != null && Math.abs(delta) > 1e-9 && (
                  <span className={'pill ' + (delta < 0 ? 'good' : 'warn')}>
                    {delta < 0 ? '−' : '+'}
                    {Math.abs(delta) < 0.005 ? '<0.01' : points.format(Math.abs(delta))}
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <p className="small">
        Each hour uses the higher relative score of PM2.5 or PM10, and of wind speed or precipitation
        chance. Visibility below {fmt(r.visibilityFlag)} m at any point flags the window for review.
        Point changes use unrounded values.
      </p>
    </section>
  )
}

export function OutdoorComparison({ result: r, title }: { result: AirResult; title: string }) {
  const best = r.candidates.find((c) => c.id === r.recommendedId)
  return (
    <>
      <section className={'result air-result ' + (!best ? 'review' : '')} aria-live="polite">
        <div>
          <span className="eyebrow">
            {copy.guidance} · {hm(r.generatedAt)} IST
          </span>
          <h2>{best ? title + ' · ' + hm(best.start) + '–' + hm(best.end) : copy.review}</h2>
          <p>
            {r.reasons.join(' ')} {r.tradeOffs.join(' ')}
          </p>
        </div>
        {best && r.baseline.status === 'OK' && (
          <div className="air-total">
            <small>Score · lower is better</small>
            <strong>
              {fmt(r.baseline.score)} <ArrowRight aria-label="to" /> {fmt(best.score)}
            </strong>
          </div>
        )}
      </section>
      <div className={best ? 'pair air-pair' : 'air-pair'}>
        <WindowCard value={r.baseline} units={r.units} />
        {best && <WindowCard value={best} units={r.units} suggested />}
      </div>
      <Breakdown result={r} best={best} />
    </>
  )
}

export function CompleteWindows({ result: r }: { result: AirResult }) {
  return (
    <details className="air-list">
      <summary>All {r.candidates.length} complete windows</summary>
      {r.candidates.length > 0 && (
        <>
          <p className="small">
            Forecast averages for each window · Times in IST · Lower scores are better.
          </p>
          <div className="scroll">
            <table aria-label="Complete outdoor windows">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  {measures.map(([key, label]) => (
                    <th key={key} scope="col">
                      {label}
                      <small>{r.units[key]}</small>
                    </th>
                  ))}
                  <th scope="col">Score</th>
                  <th scope="col">Assessment</th>
                </tr>
              </thead>
              <tbody>
                {r.candidates.map((c) => (
                  <tr key={c.id} className={c.id === r.recommendedId ? 'chosen' : ''}>
                    <th scope="row">
                      {hm(c.start)}–{hm(c.end)}
                      {c.id === r.baseline.id && <small>Original</small>}
                      {c.id === r.recommendedId && <small>Suggested</small>}
                    </th>
                    {measures.map(([key, label]) => (
                      <td key={key}>
                        <span className="air-mobile">{label}</span>
                        {fmt(c[key])}
                        <span className="air-mobile"> {r.units[key]}</span>
                      </td>
                    ))}
                    <td className="air-list-score">
                      <span className="air-mobile">Score </span>
                      <b>{fmt(c.score)}</b>
                    </td>
                    <td className="air-reason">{c.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </details>
  )
}
