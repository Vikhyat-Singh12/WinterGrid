import { useEffect, useRef, useState } from 'react'
import { demo } from '../apiClient'
import { driveDifference } from '../uiText'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { hm, type Point } from '../../shared/dataModels'
import type { Journey, RoadResult } from '../../backend/planning/forecastRanking'
const latlng = (p: Point): L.LatLngTuple => [p.lat, p.lon]
type Comparison = { r: RoadResult; active: Journey; select: (j: Journey) => void }
type TripMap = { shape: Point[][]; stops: { point: Point; name: string }[] }
type MapProps = { trip?: TripMap; point?: Point; onPick?: (p: Point) => void; comparison?: Comparison }
export default function OpenStreetMap({ point, onPick, comparison, trip }: MapProps) {
  const ref = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null)
  const [error, fail] = useState(false)
  const choose = useRef(onPick)
  choose.current = onPick
  useEffect(() => {
    const el = ref.current!
    const m = L.map(el, { attributionControl: true, scrollWheelZoom: true, worldCopyJump: true })
    map.current = m
    m.attributionControl.setPrefix(false)
    if (!demo)
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      })
        .on('tileerror', () => fail(true))
        .addTo(m)
    if (!comparison && !point && !trip) m.fitWorld()
    if (choose.current) {
      const pick = (pos: L.LatLng) => {
        if (m.getZoom() >= 10) fromMap.current = true
        const wrapped = pos.wrap()
        choose.current?.({ lat: +wrapped.lat.toFixed(6), lon: +wrapped.lng.toFixed(6) })
      }
      m.on('click', (e) => pick(e.latlng))
      m.on('keydown', (e) => {
        if (e.originalEvent.key === 'Enter') {
          e.originalEvent.preventDefault()
          pick(m.getCenter())
        }
      })
    }
    const resize = new ResizeObserver(() => m.invalidateSize())
    resize.observe(el)
    return () => {
      resize.disconnect()
      m.remove()
      map.current = null
    }
  }, [])
  useEffect(() => {
    const m = map.current
    if (!m || !trip) return
    const group = L.layerGroup().addTo(m)
    const bounds = L.latLngBounds([])
    trip.shape.forEach((line, i) => {
      const path = L.polyline(line.map(latlng), {
        color: i % 2 ? '#2263a0' : '#007970',
        weight: 5,
        opacity: 0.85,
      }).addTo(group)
      bounds.extend(path.getBounds())
    })
    trip.stops.forEach(({ point, name }, i) => {
      const label = document.createElement('span')
      label.textContent = name
      L.marker(latlng(point), {
        alt: name,
        icon: L.divIcon({ className: 'trip-pin', html: i ? String(i) : 'S', iconSize: [30, 30] }),
      })
        .bindTooltip(label)
        .addTo(group)
      bounds.extend(latlng(point))
    })
    if (bounds.isValid()) m.fitBounds(bounds, { padding: [34, 34], maxZoom: 15, animate: false })
    return () => {
      group.remove()
    }
  }, [trip])
  const fromMap = useRef(false)
  useEffect(() => {
    const m = map.current
    if (!point || !m || comparison) return
    const p = latlng(point)
    if (!fromMap.current) m.setView(p, Math.max(13, m.getZoom() || 0), { animate: false })
    fromMap.current = false
    const marker = L.marker(p, {
      draggable: true,
      alt: 'Selected location',
      icon: L.divIcon({
        className: 'chosen-pin',
        html: '<i></i>',
        iconSize: [26, 32],
        iconAnchor: [13, 31],
      }),
    }).addTo(m)
    marker.on('dragend', () => {
      const ll = marker.getLatLng().wrap()
      fromMap.current = true
      choose.current?.({ lat: +ll.lat.toFixed(6), lon: +ll.lng.toFixed(6) })
    })
    return () => {
      marker.remove()
    }
  }, [point, comparison])
  const previous = useRef<RoadResult | null>(null)
  useEffect(() => {
    const m = map.current
    if (!m || !comparison) return
    const { r, active, select } = comparison
    const group = L.featureGroup().addTo(m)
    const bounds = L.latLngBounds([])
    for (const route of [...r.routes].sort(
      (a, b) => Number(a.id === active.route) - Number(b.id === active.route),
    )) {
      const option = r.candidates.find((j) => j.start === active.start && j.route === route.id)!
      const selected = active.id === option.id
      route.shape.forEach((line, i) => {
        const section = option.evidence.filter((v) => v.leg === i)
        const unknown = !section.length || section.some((v) => v.score == null),
          flag = section.some((v) => v.flag)
        const path = line.map(latlng)
        path.forEach((p) => bounds.extend(p))
        L.polyline(path, {
          color: 'white',
          weight: selected ? 11 : 8,
          opacity: 0.87,
          interactive: false,
        }).addTo(group)
        L.polyline(path, {
          color: unknown ? '#6a5188' : flag ? '#cf4224' : selected ? '#007970' : '#476693',
          opacity: 1,
          weight: selected ? 7 : 5,
          dashArray: unknown ? '3 9' : flag ? '10 6' : undefined,
        })
          .bindTooltip(
            'Route ' +
              route.id +
              ' · ' +
              Number(option.minutes.toFixed(1)) +
              ' min (' +
              driveDifference(option.extraMinutes) +
              ')',
          )
          .on('click', () => select(option))
          .addTo(group)
      })
      if (selected)
        route.points.forEach((p, i) => {
          const label = document.createElement('strong')
          label.textContent = p.name + ' · ' + hm(active.checkpoints[i].arrival) + ' IST'
          L.circleMarker(latlng(p), {
            radius: i === 0 || i === route.points.length - 1 ? 9 : 5,
            weight: 3,
            color: '#0c283d',
            fillColor: 'white',
            fillOpacity: 1,
          })
            .bindTooltip(label)
            .addTo(group)
        })
    }
    if (previous.current !== r && bounds.isValid()) {
      m.fitBounds(bounds, { padding: [34, 34], maxZoom: 16, animate: false })
      previous.current = r
    }
    return () => {
      group.remove()
    }
  }, [comparison])
  return (
    <div>
      {error && (
        <p role="alert" className="error">
          Some map tiles are unavailable. Use search or coordinates and the route table.
        </p>
      )}
      <div
        className="street-map"
        role="region"
        aria-label={trip ? 'Itinerary map' : onPick ? 'Location map' : 'Road route map'}
        ref={ref}
      />
      {comparison && (
        <div className="legend">
          <span>━ Selected</span>
          <span>┄ Flagged</span>
          <span>··· Missing data</span>
          <a href="https://project-osrm.org/">OSRM routing</a>
        </div>
      )}
    </div>
  )
}
