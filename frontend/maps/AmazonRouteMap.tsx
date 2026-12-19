import { ui } from '../uiText'
import { useEffect, useRef, useState } from 'react'
import * as maplibre from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { geo } from '../../shared/dataModels'
import type { Journey, RoadResult } from '../../backend/planning/forecastRanking'
export default function AmazonRouteMap({
  r,
  active,
  select,
}: {
  r: RoadResult
  active: Journey
  select: (j: Journey) => void
}) {
  const ref = useRef<HTMLDivElement>(null),
    [error, set] = useState(false)
  useEffect(() => {
    const style = import.meta.env.VITE_MAP_STYLE
    if (!style || !/^https:\/\/maps\.geo\.[a-z0-9-]+\.amazonaws\.com\//.test(style)) {
      set(true)
      return
    }
    let map: maplibre.Map | undefined
    try {
      map = new maplibre.Map({
        container: ref.current!,
        style,
        center: geo(r.routes[0].points[0]),
        zoom: 9,
      })
      map.on('error', () => set(true))
      const bounds = new maplibre.LngLatBounds()
      map.on('load', () => {
        for (const route of [...r.routes].sort(
          (a, b) => Number(a.id === active.route) - Number(b.id === active.route),
        )) {
          const j = r.candidates.find((c) => c.route === route.id && c.start === active.start)!
          const selected = j.id === active.id
          route.shape.forEach((line, i) => {
            const id = route.id + i
            line.forEach((p) => bounds.extend(geo(p)))
            map!.addSource(id, {
              type: 'geojson',
              data: {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: line.map(geo) },
              },
            })
            const flagged = j.evidence.some((e) => e.leg === i && e.flag)
            map!.addLayer({
              id,
              type: 'line',
              source: id,
              paint: {
                'line-color': flagged ? '#ce4528' : selected ? '#008881' : '#657a96',
                'line-width': selected ? 8 : 5,
                'line-dasharray': flagged ? [2, 1] : [1, 0],
              },
            })
            map!.on('click', id, () => select(j))
          })
          if (selected)
            route.points.forEach((p) =>
              new maplibre.Marker({ color: '#10394b', scale: 0.6 })
                .setLngLat(geo(p))
                .setPopup(new maplibre.Popup().setText(p.name))
                .addTo(map!),
            )
        }
        map!.fitBounds(bounds, { padding: 42, duration: 0 })
      })
    } catch {
      set(true)
    }
    return () => {
      map?.remove()
    }
  }, [r, active, select])
  return (
    <>
      {error && <p role="alert">{ui.baseMapUnavailableUseTheRoute}</p>}
      <div ref={ref} style={{ height: error ? 0 : 340 }} />
    </>
  )
}
