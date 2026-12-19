import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, MapPinned, Plus, Trash2 } from 'lucide-react'
import {
  hm,
  localDate,
  key,
  ist,
  minute,
  tripInput,
  type Visit,
  type Point,
} from '../../shared/dataModels'
import { places, coords, date } from '../../shared/demoUsersAndPlaces'
import type { TripResult } from '../../backend/planning/tripOptimizer'
import { LocationPicker } from '../maps/LocationPicker'
import { Heading, Label, State } from '../components/SharedUI'
import { TripReport } from '../components/TripReport'
import { GuestSignIn } from '../auth/LocalSignIn'
import { SavePlan, usePlanToEdit } from './SavedPlans'
import { api, demo, useMe } from '../apiClient'
import '../styles/trip.css'

type Draft = Omit<Visit, 'location'> & { location?: Point; uid: string }
const draft = (visit?: Visit): Draft => ({
  name: '',
  durationMin: 45,
  outdoor: true,
  ...visit,
  uid: crypto.randomUUID(),
})
const local = (v?: string) => (v ? localDate(Date.parse(v)) + 'T' + hm(v) : '')
const instant = (v: string) => (v ? v + ':00+05:30' : undefined)
const at = (ms: number) => local(new Date(ms).toISOString())

export default function TripShield() {
  const me = useMe(),
    initial = usePlanToEdit()?.input
  const saved = initial && 'stops' in initial ? initial : undefined
  const [start, setStart] = useState<Point | undefined>(
    saved?.origin ?? me.location ?? (demo ? coords(places[0]) : undefined),
  )
  const [name, setName] = useState(saved?.originName)
  const [stops, setStops] = useState<Draft[]>(() =>
    saved
      ? saved.stops.map(draft)
      : demo
        ? places.slice(1, 3).map((p) => ({ ...draft(), name: p.name, location: coords(p) }))
        : [draft()],
  )
  const [first] = useState(() =>
    demo
      ? Date.parse(ist(date, '07:00'))
      : Math.ceil((Date.now() + 30 * minute) / (15 * minute)) * 15 * minute,
  )
  const [departure, depart] = useState(local(saved?.departure) || at(first))
  const [returnBy, deadline] = useState(local(saved?.returnBy) || at(first + 10 * 60 * minute))
  const [round, roundTrip] = useState(saved?.returnToStart ?? true)
  const [flex, setFlex] = useState(saved?.flexibilityMin ?? 60)
  const [before, remember] = useState<{ departure: string; stops: Draft[] } | null>(null)
  const patch = (i: number, value: Partial<Draft>) =>
    setStops(stops.map((s, n) => (i === n ? { ...s, ...value } : s)))
  function move(i: number, d: number) {
    const next = stops.slice()
    next.splice(i + d, 0, ...next.splice(i, 1))
    setStops(next)
  }
  const ready = start && stops.every((s) => s.location)
  const parsed = tripInput.safeParse({
    origin: start,
    originName: name,
    departure: instant(departure),
    returnBy: instant(returnBy),
    returnToStart: round,
    flexibilityMin: flex,
    stops: stops.map(({ name, location, durationMin, outdoor, opensAt, closesAt, appointment }) => ({
      name,
      location,
      durationMin,
      outdoor,
      opensAt,
      closesAt,
      appointment,
    })),
  })
  const current = JSON.stringify(parsed.data)
  const [request, send] = useState<string>()
  useEffect(() => {
    const timer = setTimeout(() => send(current), 500)
    return () => clearTimeout(timer)
  }, [current])
  const query = useQuery({
    queryKey: ['trip', current],
    enabled: !!parsed.data && request === current,
    queryFn: ({ signal }) => api<TripResult>('/analyze/trip', 'POST', parsed.data, signal),
  })
  function simulate(time: string, order?: number[]) {
    remember(before ?? { departure, stops })
    depart(time)
    if (order) setStops(order.map((i) => stops[i - 1]))
  }
  return (
    <>
      <Heading
        title="TripShield"
        desc="Plan up to five visits around road conditions, opening hours and air quality."
        action={
          me.guest ? (
            <GuestSignIn />
          ) : parsed.data && query.data && !query.error && !query.data.baseline.issues.length ? (
            <SavePlan key={current} input={parsed.data} />
          ) : null
        }
      />
      <section className="card stack">
        <div className="row">
          <h2>
            <MapPinned />
            Trip details
          </h2>
          <span className="pill neutral">IST</span>
        </div>
        <div className="trip-fields">
          <LocationPicker
            title="Starting point"
            displayName={name}
            value={start}
            onChange={(p, _, label) => {
              setStart(p)
              setName(label?.slice(0, 160))
            }}
          />
          <Label title="Depart at">
            <input type="datetime-local" value={departure} onChange={(e) => depart(e.target.value)} />
          </Label>
          <Label title="Departure flexibility">
            <select value={flex} onChange={(e) => setFlex(+e.target.value)}>
              {[...new Set([0, 30, 60, 120, 180, flex])].map((n) => (
                <option key={n} value={n}>
                  {n ? 'Up to ' + n + ' min later' : 'Exact time'}
                </option>
              ))}
            </select>
          </Label>
          <Label title={round ? 'Return by' : 'Finish by'}>
            <input type="datetime-local" value={returnBy} onChange={(e) => deadline(e.target.value)} />
          </Label>
        </div>
        <label className="check">
          <input type="checkbox" checked={round} onChange={(e) => roundTrip(e.target.checked)} />
          Return to the starting point
        </label>
      </section>
      <section className="card stack trip-editor">
        <div className="row">
          <h2>Destinations</h2>
          <small>{stops.length} of 5</small>
        </div>
        {stops.map((s, i) => (
          <div className="trip-edit" key={s.uid}>
            <span className="trip-number">{i + 1}</span>
            <LocationPicker
              title={'Destination ' + (i + 1)}
              displayName={s.name}
              value={s.location}
              onChange={(location, _, label) =>
                patch(i, { location, name: label?.slice(0, 160) || key(location) })
              }
            />
            <Label title="Visit (min)">
              <input
                type="number"
                min="1"
                max="1440"
                value={s.durationMin || ''}
                onChange={(e) => patch(i, { durationMin: Number(e.target.value) })}
              />
            </Label>
            <Label title="Activity">
              <select
                value={s.outdoor ? 'Outdoor' : 'Indoor'}
                onChange={(e) => patch(i, { outdoor: e.target.value === 'Outdoor' })}
              >
                <option>Outdoor</option>
                <option>Indoor</option>
              </select>
            </Label>
            <div className="actions">
              <button
                className="sub icon"
                aria-label={'Move destination ' + (i + 1) + ' up'}
                disabled={!i}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </button>
              <button
                className="sub icon"
                aria-label={'Move destination ' + (i + 1) + ' down'}
                disabled={i === stops.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </button>
              <button
                className="sub icon"
                aria-label={'Remove destination ' + (i + 1)}
                disabled={stops.length === 1}
                onClick={() => setStops(stops.filter((v) => v !== s))}
              >
                <Trash2 />
              </button>
            </div>
            <details>
              <summary>
                Visiting hours &amp; fixed appointment{' '}
                {s.opensAt || s.closesAt || s.appointment ? '· Set' : '· Optional'}
              </summary>
              <div className="trip-fields">
                {(['opensAt', 'closesAt', 'appointment'] as const).map((k, j) => (
                  <Label key={k} title={['Opens at', 'Closes at', 'Fixed appointment'][j]}>
                    <input
                      type="datetime-local"
                      value={local(s[k])}
                      onChange={(e) => patch(i, { [k]: instant(e.target.value) })}
                    />
                  </Label>
                ))}
              </div>
            </details>
          </div>
        ))}
        <div className="row">
          <button
            className="sub"
            disabled={stops.length >= 5}
            onClick={() => setStops([...stops, draft()])}
          >
            <Plus />
            Add destination
          </button>
          <small>Changes recalculate automatically</small>
        </div>
      </section>
      {before && (
        <div className="actions">
          <b>What-if preview</b>
          <button
            className="sub"
            onClick={() => {
              depart(before.departure)
              setStops(before.stops)
              remember(null)
            }}
          >
            Restore original
          </button>
        </div>
      )}
      {!ready ? (
        <div className="card">
          Choose a starting point and a location for each visit to compare schedules.
        </div>
      ) : !parsed.success ? (
        <div className="error" role="alert">
          {parsed.error.issues[0].message}
        </div>
      ) : !query.data || query.error ? (
        <State error={query.error} retry={query.refetch} />
      ) : (
        <TripReport
          result={query.data}
          trip={parsed.data}
          simulate={(time, order) => simulate(local(time), order)}
        />
      )}
    </>
  )
}
