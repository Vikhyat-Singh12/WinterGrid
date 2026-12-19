import { ui } from '../uiText'
import { HomeWeather } from '../components/HomeWeather'
import {
  ArrowRight,
  Bell,
  Bookmark,
  CloudFog as Fog,
  MapPinned,
  Radar,
  Route,
  Wind,
  Snowflake,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { localDate, hm, type Plan, type Alert } from '../../shared/dataModels'
import { useMe, demoAvailable, useGet } from '../apiClient'
import { WinterLandscape } from '../components/WinterLandscape'
export function Home() {
  const me = useMe(),
    p = useGet<Plan[]>('/plans'),
    a = useGet<Alert[]>('/alerts')
  const now = me.dataMode === 'demo' ? me.now : Date.now()
  const upcoming =
    p.data
      ?.filter((x) => Date.parse(x.watch?.finish ?? x.start) >= now)
      .sort((a, b) => a.start.localeCompare(b.start)) ?? []
  const recent = a.data?.slice().sort((x, y) => y.at.localeCompare(x.at))[0]
  return (
    <>
      <HomeWeather key={me.sub} />
      <div className="hero">
        <WinterLandscape />
        <div>
          <span className="eyebrow">{ui.fogGuardTravelPlanner}</span>
          <h1>{ui.whenShouldYouLeave}</h1>
          <p>{ui.checkVisibilityAlongTheWayAnd}</p>
          <Link to="/app/travel" className="btn">
            {ui.planATrip}
            <ArrowRight />
          </Link>
        </div>
      </div>
      <div className="actions">
        <Link className="sub" to="/app/trip">
          <MapPinned />
          Plan a multi-stop trip
        </Link>
        <Link className="sub" to="/app/air">
          <Wind />
          Find outdoor time
        </Link>
        <Link className="sub" to="/app/watch">
          <Radar />
          Review forecasts
        </Link>
      </div>
      <div className="stats">
        <Link className="card stack" to="/app/plans">
          <h2>
            <Bookmark />
            Upcoming plans
          </h2>
          {upcoming.length ? (
            upcoming.slice(0, 3).map((x) => (
              <p key={x.id}>
                {x.title} · {localDate(Date.parse(x.start))} {hm(x.start)}
              </p>
            ))
          ) : (
            <p>No upcoming plans</p>
          )}
        </Link>
        <Link className="card stack" to="/app/alerts">
          <h2>
            <Bell />
            {ui.alerts}
          </h2>
          <p>{a.data?.filter((x) => !x.read).length || 0} unread</p>
          {recent && <small>{recent.title}</small>}
        </Link>
        <Link className="card stack" to="/app/watch">
          <h2>
            <Radar />
            JourneyWatch
          </h2>
          <p>{p.data?.filter((x) => x.alerts).length || 0} monitored plans</p>
          {p.data
            ?.filter((x) => x.alerts)
            .slice(0, 3)
            .map((x) => (
              <small key={x.id}>
                {x.title}
                {x.watch?.proposal ? ' · Changes to review' : ''}
              </small>
            ))}
        </Link>
      </div>
    </>
  )
}
export function Landing() {
  return (
    <section className="landing">
      <div className="landwrap">
        <div className="landtop">
          <Link to="/" className="brand">
            <i>
              <Snowflake />
            </i>
            WinterGrid
          </Link>
          <div className="actions">
            <Link to="/auth" className="btn">
              {ui.signIn}
              <ArrowRight />
            </Link>
          </div>
        </div>
        <div className="mast">
          <div>
            <span className="eyebrow">
              <span className="dot" />
              {ui.winterPlanningForIndia}
            </span>
            <h1>
              A clearer start to <em>winter mornings.</em>
            </h1>
            <p>{ui.compareVisibilityAlongYourRouteChoose}</p>
            <div className="actions">
              <Link className="btn" to="/app/travel">
                {ui.planATrip}
                <ArrowRight />
              </Link>
              {demoAvailable && (
                <Link className="sub" to="/auth?demo=1">
                  {ui.tryDemo}
                </Link>
              )}
            </div>
          </div>
          <div className="scene">
            <WinterLandscape cover />
            <div className="sceneTitle">
              <span className="pill good">Live planning</span>
            </div>
            <div className="preview">
              <div className="row">
                <b>
                  <Fog /> Check your commute
                </b>
                <span className="pill good">IST</span>
              </div>
              <div className="row">
                <div>
                  <small>Departure</small>
                  <h2>Origin</h2>
                </div>
                <ArrowRight />
                <div>
                  <small>Arrival</small>
                  <h2>Destination</h2>
                </div>
                <div className="previewIcon">
                  <MapPinned />
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="tiles">
          {[
            {
              I: Route,
              t: 'FogGuard',
              d: 'See where visibility drops along a drive.',
              url: '/app/travel',
            },
            { I: Wind, t: 'SmogSense', d: 'Compare hourly air and weather forecasts.', url: '/app/air' },
            {
              I: MapPinned,
              t: 'TripShield',
              d: 'Find a better order for up to five stops.',
              url: '/app/trip',
            },
            {
              I: Radar,
              t: 'JourneyWatch',
              d: 'Track forecast changes and review alternatives.',
              url: '/app/watch',
            },
          ].map(({ I, t, d, url }) => (
            <Link key={url} to={url}>
              <i>
                <I />
              </i>
              <div>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
              <ArrowRight />
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
