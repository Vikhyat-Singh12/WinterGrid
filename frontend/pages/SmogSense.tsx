import { copy, ui } from '../uiText'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useQuery } from '@tanstack/react-query'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { hm, localDate, outdoorLabel, ist, outdoor, type Point } from '../../shared/dataModels'
import type { AirResult } from '../../backend/planning/forecastRanking'
import { places, coords } from '../../shared/demoUsersAndPlaces'
import { Heading, Guidance, Label, State } from '../components/SharedUI'
import { api, demo, loopback, useMe, useForecast } from '../apiClient'
import { LocationPicker } from '../maps/LocationPicker'
import { GuestSignIn } from '../auth/LocalSignIn'
import { SavePlan, usePlanToEdit } from './SavedPlans'
import { OutdoorComparison, CompleteWindows } from '../components/OutdoorComparison'
import '../styles/smogSense.css'

function Charts({ point }: { point: Point }) {
  const q = useForecast(point),
    me = useMe()
  if (!q.data || q.error) return <State error={q.error} retry={q.refetch} />
  const hours = q.data.hours.filter((h) => Date.parse(h.validAt) + 3600000 > me.now).slice(0, 24)
  return (
    <section className="card">
      <h2>{ui.next24HoursIST}</h2>
      <p>
        {q.data.source} · {q.data.quality} · weather age{' '}
        {q.data.weatherPoint
          ? Math.max(0, Math.round((me.now - Date.parse(q.data.fetchedAt)) / 60000)) + ' min'
          : 'unavailable'}{' '}
        · air age{' '}
        {q.data.airFetchedAt
          ? Math.max(0, Math.round((me.now - Date.parse(q.data.airFetchedAt)) / 60000)) + ' min'
          : 'unavailable'}
        . Regional CAMS resolution in India is about 45 km. Values are concentrations.
      </p>
      <div className="charts">
        {[
          ['pm25', 'PM2.5 · µg/m³'],
          ['pm10', 'PM10 · µg/m³'],
          ['temperature', 'Temperature · °C'],
          ['visibility', 'Visibility · m'],
        ].map(([k, title], i) => (
          <div key={k}>
            <h3>{title}</h3>
            <ResponsiveContainer width="100%" height={170}>
              <AreaChart data={hours} margin={{ top: 12, right: 14 }}>
                <CartesianGrid vertical={false} stroke="#dfe9eb" />
                <XAxis dataKey="validAt" tickFormatter={hm} minTickGap={25} fontSize={11} />
                <YAxis fontSize={11} width={42} />
                <Tooltip labelFormatter={(t) => hm(String(t))} />
                <Area
                  isAnimationActive={false}
                  type="stepAfter"
                  dataKey={k}
                  name={title}
                  strokeWidth={2.5}
                  stroke={i % 2 ? '#4578b6' : '#009282'}
                  fill={i % 2 ? '#dfedfc' : '#d6f3eb'}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ))}
      </div>
    </section>
  )
}
export function SmogSense() {
  const me = useMe(),
    edit = usePlanToEdit()?.input,
    p = edit && 'windowStart' in edit ? edit : undefined
  const [location, set] = useState(p?.location || me.location || (demo ? coords(places[0]) : undefined))
  const { register, watch } = useForm({
    defaultValues: {
      activity: outdoorLabel,
      day: p ? localDate(Date.parse(p.windowStart)) : localDate(me.now + 86400000),
      start: p ? hm(p.windowStart) : '06:00',
      end: p ? hm(p.windowEnd) : '10:00',
      desired: p ? hm(p.desiredStart) : '07:45',
      duration: p?.durationMin || 45,
    },
  })
  const f = watch()
  const input = outdoor.safeParse({
    location,
    activity: f.activity,
    windowStart: ist(f.day, f.start),
    windowEnd: ist(f.day, f.end),
    desiredStart: ist(f.day, f.desired),
    durationMin: f.duration,
  })
  const {
    data: r,
    error,
    refetch,
  } = useQuery({
    queryKey: ['outdoor', input.data],
    queryFn: ({ signal }) => api<AirResult>('/analyze/outdoor', 'POST', input.data, signal),
    enabled: input.success,
  })
  return (
    <>
      <Heading
        title={copy.air}
        desc={ui.findALowerConcernTimeOutdoors}
        action={
          loopback && me.guest ? (
            <GuestSignIn />
          ) : !error && input.data && r ? (
            <SavePlan key={JSON.stringify(input.data)} input={input.data} />
          ) : null
        }
      />
      <div className="card formgrid air-form">
        <LocationPicker title={ui.location} value={location} onChange={set} />

        <Label title={ui.date}>
          <input type="date" {...register('day')} />
        </Label>
        <Label title={ui.windowStarts}>
          <input type="time" {...register('start')} />
        </Label>
        <Label title={ui.finishBy}>
          <input type="time" {...register('end')} />
        </Label>
        <Label title={ui.desiredStart}>
          <input type="time" {...register('desired')} />
        </Label>
        <Label title={ui.durationMin}>
          <input type="number" {...register('duration', { valueAsNumber: true })} />
        </Label>
      </div>
      {!location ? (
        <div className="empty-location">
          <div>
            <h2>Select a location</h2>
            <p>
              Choose an outdoor location above to compare live air and weather forecasts. All times are
              IST.
            </p>
          </div>
        </div>
      ) : !input.success ? (
        <div className="error">{input.error.issues[0].message}</div>
      ) : !r || error ? (
        <State error={error} retry={refetch} />
      ) : (
        <>
          <OutdoorComparison result={r} title={outdoorLabel} />

          <section className="card">
            <CompleteWindows result={r} />
            <Guidance result={r} />
          </section>
        </>
      )}
      {location && <Charts point={location} />}
    </>
  )
}
