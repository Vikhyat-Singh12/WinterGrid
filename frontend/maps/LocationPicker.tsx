import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { MapPin, LocateFixed, X, Search, Check, ChevronDown } from 'lucide-react'
import { point, key, type Point, type Place } from '../../shared/dataModels'
import { places, coords } from '../../shared/demoUsersAndPlaces'
import { useDeviceLocation } from './useDeviceLocation'
import { api, demo } from '../apiClient'
import { Label, State } from '../components/SharedUI'
const OpenStreetMap = lazy(() => import('./OpenStreetMap'))
type Props = {
  displayName?: string
  title: string
  value?: Point
  deviceSelected?: boolean
  onChange: (p: Point, source: 'manual' | 'device', name?: string) => void
}
const names = new Map<string, string>()
export function placeName(p: Point) {
  return names.get(key(p)) ?? (demo ? places.find((v) => key(v) === key(p))?.name : undefined) ?? key(p)
}
export function LocationPicker({ title, value, onChange, displayName, deviceSelected }: Props) {
  const [open, setOpen] = useState(false)
  if (demo)
    return (
      <Label title={title}>
        <select
          value={value ? key(value) : ''}
          onChange={(e) => {
            const p = places.find((v) => key(v) === e.target.value)
            if (p) onChange(coords(p), 'manual', p.name)
          }}
        >
          {!value && <option value="">Choose a demo point</option>}
          {value && !places.some((v) => key(v) === key(value)) && (
            <option value={key(value)}>{key(value)}</option>
          )}
          {places.map((v) => (
            <option key={key(v)} value={key(v)}>
              {v.name}
            </option>
          ))}
        </select>
      </Label>
    )
  const text = value ? displayName || placeName(value) : 'Search or pin'
  return (
    <div className="place">
      <span className="field-title">{title}</span>
      <button
        type="button"
        className="sub place-trigger"
        aria-label={title + ' · ' + text}
        title={text}
        onClick={() => setOpen(true)}
      >
        <MapPin />
        <span>{text}</span>
        <ChevronDown />
      </button>
      {open &&
        createPortal(
          <LocationDialog
            title={title}
            displayName={displayName}
            deviceSelected={deviceSelected}
            value={value}
            onChange={onChange}
            close={() => setOpen(false)}
          />,
          document.body,
        )}
    </div>
  )
}
function LocationDialog({
  title,
  value,
  displayName,
  deviceSelected,
  onChange,
  close,
}: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, search] = useState(''),
    [term, debounce] = useState(''),
    [selection, select] = useState<Point | undefined>(value),
    [name, label] = useState(value ? displayName || placeName(value) : ''),
    [fromDevice, setFromDevice] = useState(!!deviceSelected),
    [inputError, fail] = useState('')
  const { locate, cancel, progress, error: deviceError } = useDeviceLocation()
  const error = inputError || deviceError
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => {
      d.close()
    }
  }, [])
  useEffect(() => {
    const t = setTimeout(() => debounce(query.trim()), 450)
    return () => clearTimeout(t)
  }, [query])
  const pair = query.trim().match(/^([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)$/)
  const result = useQuery({
    queryKey: ['places', term],
    queryFn: ({ signal }) =>
      api<Place[]>('/places?q=' + encodeURIComponent(term), 'GET', undefined, signal),
    enabled: term.length >= 2 && !pair && term === query.trim() && !/^[-+.\d,\s]+$/.test(term),
    staleTime: 300000,
  })
  function choose(p: Point, description = '', device = false) {
    cancel()
    setFromDevice(device)
    fail('')
    search('')
    debounce('')
    select({ lat: p.lat, lon: p.lon })
    label(description || key(p))
  }
  function useCurrentPosition() {
    fail('')
    locate((p) => choose({ lat: +p.lat.toFixed(5), lon: +p.lon.toFixed(5) }, 'Current location', true))
  }
  return (
    <dialog aria-label={'Choose ' + title} className="location-dialog" ref={dialog} onCancel={close}>
      <div className="stack">
        <div className="row">
          <h2>
            <MapPin />
            {title}
          </h2>
          <button type="button" className="sub icon" aria-label="Close picker" onClick={close}>
            <X />
          </button>
        </div>
        <p className="small">
          Search public places or enter latitude, longitude. Selecting your position requests browser
          permission. Live providers receive search text, map views and selected points.
        </p>
        <div className="picker-search">
          <div>
            <Search />
            <input
              aria-label="Search public places"
              placeholder="Place name or latitude, longitude"
              autoFocus
              value={query}
              onChange={(e) => {
                cancel()
                search(e.target.value)
                fail('')
              }}
              maxLength={120}
            />
          </div>

          <button type="button" className="sub" disabled={!!progress} onClick={useCurrentPosition}>
            <LocateFixed />
            <span aria-live="polite">{progress || 'Use my location'}</span>
          </button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {pair ? (
          <button
            type="button"
            className="sub"
            onClick={() => {
              const p = point.safeParse({ lat: Number(pair[1]), lon: Number(pair[2]) })
              if (p.success) choose(p.data)
              else fail('Latitude must be within ±90 and longitude within ±180.')
            }}
          >
            Use coordinates
          </button>
        ) : (
          query.trim().length >= 2 && (
            <div className="results">
              {term !== query.trim() || result.isFetching ? (
                <small role="status">Searching…</small>
              ) : result.error ? (
                <State error={result.error} retry={result.refetch} />
              ) : !result.data?.length ? (
                <p>No match. Try a different name or drop a pin.</p>
              ) : (
                result.data.map((p) => (
                  <button
                    type="button"
                    className="search-result"
                    key={key(p) + p.name}
                    onClick={() => choose(p, p.name)}
                  >
                    <MapPin />
                    {p.name}
                  </button>
                ))
              )}
            </div>
          )
        )}
        <Suspense fallback={<State />}>
          <OpenStreetMap point={selection} onPick={(p) => choose(p)} />
        </Suspense>
        <small>
          Click to place a pin, drag to adjust, or focus the map and press Enter at its centre.
        </small>
        <div className="row confirm-point">
          <div>
            {selection ? (
              <>
                <b>{name}</b>
                {name !== key(selection) && <small>{key(selection)}</small>}
              </>
            ) : (
              <p>Choose a point to continue.</p>
            )}
          </div>
          <button
            type="button"
            disabled={!selection || !!query.trim() || !!progress}
            onClick={() => {
              if (selection) {
                names.set(key(selection), name)
                onChange(
                  selection,
                  fromDevice ? 'device' : 'manual',
                  name === key(selection) ? undefined : name,
                )
                close()
              }
            }}
          >
            <Check />
            Use this point
          </button>
        </div>
      </div>
    </dialog>
  )
}
