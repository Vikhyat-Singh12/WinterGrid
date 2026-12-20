import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Sun,
  Moon,
  LocateFixed,
  RefreshCw,
} from 'lucide-react'
import type { Series } from '../../backend/planning/forecastRanking'
import {
  forecastLocation,
  type ForecastLocation,
  hm,
  key,
  localDate,
  minute,
  type Point,
} from '../../shared/dataModels'
import { places, coords } from '../../shared/demoUsersAndPlaces'
import { api, demo, fmt, useGet, useMe, type Me } from '../apiClient'
import { Heading, State, WeatherCardSkeleton } from './SharedUI'
import { LocationPicker, placeName } from '../maps/LocationPicker'
import { ui } from '../uiText'
import { useDeviceLocation } from '../maps/useDeviceLocation'

function weather(code: number | null, daylight?: boolean | null) {
  if (code == null) return { Icon: Cloud, label: 'Condition unavailable' }
  if (code <= 1)
    return {
      Icon: daylight == null ? Cloud : daylight ? Sun : Moon,
      label: code === 0 ? 'Clear sky' : 'Mainly clear',
    }
  if (code <= 3) return { Icon: Cloud, label: code === 2 ? 'Partly cloudy' : 'Overcast' }
  if (code === 45 || code === 48) return { Icon: CloudFog, label: code === 45 ? 'Fog' : 'Rime fog' }
  if (code >= 95) return { Icon: CloudLightning, label: 'Thunderstorm' }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { Icon: CloudSnow, label: 'Snow' }
  if (code >= 51 && code <= 82)
    return { Icon: CloudRain, label: code < 60 ? 'Drizzle' : code >= 80 ? 'Rain showers' : 'Rain' }
  return { Icon: Cloud, label: 'Weather code ' + code }
}
const value = (n: number | null, unit: string) => (n == null ? 'Unavailable' : fmt(n) + unit)

// Signed-in forecasts belong to the account. Guest and demo selections stay
// in the current tab and cannot update a live profile.
function readTabSelection(key: string) {
  try {
    const parsed = forecastLocation.safeParse(JSON.parse(sessionStorage.getItem(key) || 'null'))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
function weatherPoint(p: Point) {
  return { lat: +p.lat.toFixed(4), lon: +p.lon.toFixed(4) }
}

function useForecastLocation(me: Me) {
  const client = useQueryClient()
  const tabKey = demo || me.guest ? 'wintergrid:forecast:' + me.dataMode + ':' + me.sub : undefined
  const [manual, setManual] = useState<ForecastLocation | null>(() =>
    tabKey ? readTabSelection(tabKey) : (me.forecastLocation ?? null),
  )
  const [device, setDevice] = useState<Point | undefined>(undefined)
  const [requestOnOpen] = useState(!demo && !me.guest && !manual)
  const { locate, cancel, progress, error } = useDeviceLocation()
  const save = useMutation({
    scope: { id: 'forecast-location:' + me.sub },
    mutationFn: async (choice: ForecastLocation | null) => {
      if (tabKey) {
        if (choice) sessionStorage.setItem(tabKey, JSON.stringify(choice))
        else sessionStorage.removeItem(tabKey)
        return
      }
      await api('/me', 'PATCH', { forecastLocation: choice })
      await client.cancelQueries({ queryKey: ['/me'] })
      client.setQueryData<Me>(['/me'], (previous) =>
        previous?.sub === me.sub ? { ...previous, forecastLocation: choice } : previous,
      )
    },
  })

  useEffect(() => {
    if (requestOnOpen) locate((p) => setDevice(weatherPoint(p)))
  }, [requestOnOpen, locate])

  function choose(p: Point, source: 'manual' | 'device', name?: string) {
    cancel()
    if (source === 'device') {
      setDevice(weatherPoint(p))
      if (manual || save.isError) save.mutate(null)
      setManual(null)
    } else {
      const choice = { point: p, name: name?.slice(0, 512) }
      setDevice(undefined)
      setManual(choice)
      save.mutate(choice)
    }
  }
  const fallback = demo ? me.location || coords(places[0]) : me.guest || error ? me.location : undefined
  return {
    place: manual?.point ?? device ?? fallback,
    manual,
    device,
    save,
    choose,
    locate,
    progress,
    error,
  }
}

export function HomeWeather() {
  const me = useMe()
  const {
    place,
    manual,
    device,
    save,
    choose,
    locate,
    progress,
    error: problem,
  } = useForecastLocation(me)
  const [hour, setHour] = useState('')
  const [now, tick] = useState(() => (demo ? me.now : Date.now()))
  useEffect(() => {
    if (demo) return
    const timer = setInterval(() => tick(Date.now()), minute)
    return () => clearInterval(timer)
  }, [])
  const label = device
    ? 'Current location'
    : manual
      ? manual.name || key(manual.point)
      : place
        ? placeName(place)
        : ''
  const lookup = !!place && !demo && (label === key(place) || label === 'Current location')
  const location = useGet<{ name: string }>(
    '/locality?lat=' + place?.lat.toFixed(2) + '&lon=' + place?.lon.toFixed(2),
    lookup,
  )
  const title = lookup
    ? location.data?.name ||
      (label === 'Current location' ? label : 'Selected location') + ' · ' + key(place!)
    : label
  const forecast = useQuery({
    queryKey: ['homeWeather', me.sub, place, demo],
    queryFn: ({ signal }) =>
      api<Series>(
        '/forecast?current=1&lat=' + place!.lat + '&lon=' + place!.lon,
        'GET',
        undefined,
        signal,
      ),
    enabled: !!place,
    refetchInterval: demo ? false : 10 * minute,
  })
  const data = forecast.data
  const upcoming = data?.hours.filter((h) => Date.parse(h.validAt) > now).slice(0, 5) ?? []
  const selected = upcoming.find((h) => h.validAt === hour)
  const current = data?.current
  const present = demo
    ? data?.hours.find((h) => Date.parse(h.validAt) <= now && Date.parse(h.validAt) + 60 * minute > now)
    : current
  const reading = selected ?? present
  const { Icon, label: condition } = weather(reading?.code ?? null, reading?.daylight)
  const stamp = (time?: string) =>
    time
      ? (localDate(Date.parse(time)) === localDate(now) ? '' : localDate(Date.parse(time)) + ' ') +
        hm(time)
      : 'unavailable'
  const metrics = reading
    ? [
        ['Visibility', value(reading.visibility, ' m')],
        ['Humidity', value(reading.humidity, '%')],
        ['Wind speed', value(reading.wind, ' km/h')],
        ['Dew point', value(reading.dew, '°C')],
        ['Precipitation chance', value(reading.precipitation, '%')],
        ['PM2.5', value(reading.pm25, ' µg/m³')],
        ['PM10', value(reading.pm10, ' µg/m³')],
        ['Weather code', value(reading.code, '')],
      ]
    : []
  const stale = data?.quality === 'stale'
  return (
    <>
      <Heading
        title={'Hello, ' + (me.name.trim().split(/\s+/)[0] || 'traveller')}
        desc={ui.yourWinterOutlookAndUpcomingPlans}
        action={
          <LocationPicker
            title="Forecast location"
            displayName={title}
            value={place}
            deviceSelected={!!device}
            onChange={(p, source, name) => {
              choose(p, source, name)
              setHour('')
            }}
          />
        }
      />
      <section className="card home-weather" aria-label="Local weather">
        <div className="row weather-heading">
          <h2>{title || 'Your local weather'}</h2>
          <div className="actions">
            {!demo && !progress && (
              <button
                className="textlink"
                onClick={() => {
                  locate((p) => {
                    choose(p, 'device')
                    setHour('')
                  })
                }}
              >
                <LocateFixed />
                My location
              </button>
            )}
            {place && (
              <button
                className="sub icon"
                aria-label="Refresh forecast"
                disabled={forecast.isFetching}
                onClick={() => forecast.refetch()}
              >
                <RefreshCw />
              </button>
            )}
          </div>
        </div>
        {progress && (
          <p role="status">
            {progress === 'Locating…' ? 'Finding your location…' : progress} Allow browser location
            access or choose a forecast location above.
          </p>
        )}
        {save.isPending && (
          <p role="status" className="small">
            Saving forecast preference…
          </p>
        )}
        {save.isError ? (
          <p className="error" role="alert">
            Could not save the forecast preference.{' '}
            <button className="sub" onClick={() => save.mutate(manual)}>
              Retry save
            </button>
          </p>
        ) : (
          manual &&
          !save.isPending && (
            <p className="small">
              {demo || me.guest ? 'Saved in this tab.' : 'Saved for your account.'}
            </p>
          )
        )}
        {problem && (
          <p role="status">
            {problem} {place ? 'Keeping your selected location.' : 'You can also search or pin a place.'}
          </p>
        )}
        {!progress && !problem && !place && <p>Select a forecast location or use My location.</p>}
        {place &&
          (forecast.error ? (
            <State error={forecast.error} retry={forecast.refetch} />
          ) : !data ? (
            <WeatherCardSkeleton bare />
          ) : (
            <>
              {stale && <p role="alert">Latest update unavailable. Showing cached readings.</p>}
              <div className="weather-details" aria-live="polite">
                {reading ? (
                  <>
                    <div className="weather-main">
                      <span className="eyebrow">
                        {selected
                          ? 'Forecast · ' + stamp(selected.validAt) + ' IST'
                          : demo
                            ? 'Demo weather'
                            : stale
                              ? 'Cached conditions'
                              : 'Current conditions'}
                      </span>
                      <strong>
                        <Icon />
                        {value(reading.temperature, '°C')}
                      </strong>
                      <b>{condition}</b>
                    </div>
                    <dl>
                      {metrics.map(([name, v]) => (
                        <div key={name}>
                          <dt>{name}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </>
                ) : (
                  <p>Current readings are unavailable. Choose a forecast hour below.</p>
                )}
              </div>
              <p className="small">
                {data.source} · {data.quality}
                {!demo &&
                  !selected &&
                  ' · Weather ' +
                    stamp(current?.weatherAt) +
                    ' · Air quality ' +
                    stamp(current?.airAt) +
                    ' IST'}
              </p>
              <div className="row weather-heading">
                <h2>{ui.nextFewHours} · IST</h2>
                <Link className="textlink" to="/app/air">
                  {ui.planActivity}
                </Link>
              </div>
              <div className="weather-hours">
                <button className="sub" aria-pressed={!selected} onClick={() => setHour('')}>
                  {stale ? 'Latest' : 'Now'}
                </button>
                {upcoming.map((h) => {
                  const { Icon: Symbol, label } = weather(h.code, h.daylight)
                  return (
                    <button
                      key={h.validAt}
                      className="sub"
                      aria-pressed={selected === h}
                      onClick={() => setHour(h.validAt)}
                    >
                      <b>{hm(h.validAt)}</b>
                      <Symbol aria-label={label} />
                      {value(h.temperature, '°C')}
                      <small>{value(h.visibility, ' m')}</small>
                      <small>PM2.5 · {value(h.pm25, ' µg/m³')}</small>
                    </button>
                  )
                })}
              </div>
              {!upcoming.length && <p>Hourly forecast unavailable.</p>}
            </>
          ))}
      </section>
    </>
  )
}
