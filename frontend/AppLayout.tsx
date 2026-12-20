import { ui } from './uiText'
import { Outlet, NavLink, Link, Navigate, useLocation } from 'react-router-dom'
import {
  Route,
  Bookmark,
  Wind,
  Menu,
  Snowflake,
  Bell,
  MapPinned,
  Radar,
  LayoutGrid,
  UserRound,
  LogOut,
  ArrowRight,
  X,
  RotateCcw,
} from 'lucide-react'
import { cases } from '../shared/dataModels'
import { people } from '../shared/demoUsersAndPlaces'
import { LocalSignIn } from './auth/LocalSignIn'
import { loopback, demo, demoAvailable, scenario, useGet, type Me, api } from './apiClient'
import { authRedirectUrl, isAuthRequiredError } from './auth/authError'
import { AppShellSkeleton, AuthFormSkeleton, State } from './components/SharedUI'
import { WinterLandscape } from './components/WinterLandscape'
import { lazy, Suspense, useState } from 'react'
const CognitoSignIn = lazy(() => import('./auth/CognitoSignIn'))
export function Brand() {
  return (
    <a className="brand" href="/">
      <i>
        <Snowflake />
      </i>
      WinterGrid
    </a>
  )
}
export async function signOut() {
  if (!loopback) await (await import('./auth/cognitoClient')).signOut()
  else if (!demo && sessionStorage.liveSession) {
    await api('/session', 'DELETE').catch(() => undefined)
    sessionStorage.removeItem('liveSession')
  }
  sessionStorage.removeItem('wintergridDemoProfile')
  sessionStorage.removeItem('simulation')
  location.assign('/auth')
}
export function SignInPage() {
  const next = new URLSearchParams(location.search).get('next')
  return (
    <div className="auth">
      <div className="authart">
        <WinterLandscape />
      </div>
      <section className="card stack">
        <Brand />
        <h1>{ui.welcomeToWinterGrid}</h1>
        {demoAvailable && new URLSearchParams(location.search).get('demo') === '1' ? (
          <>
            <p>
              <span className="pill warn">{ui.demoData}</span> Explore a simulated forecast.
            </p>
            {people.slice(0, 1).map((p) => (
              <button
                className="option"
                key={p.sub}
                onClick={() => {
                  sessionStorage.wintergridDemoProfile = p.sub
                  location.assign(next?.startsWith('/app/') ? next : '/app')
                }}
              >
                <span className="row">
                  <b>{ui.traveller}</b>
                  <ArrowRight />
                </span>
                {p.name}
              </button>
            ))}

            <a className="textlink" href="/auth">
              Use live data
            </a>
          </>
        ) : loopback ? (
          <LocalSignIn />
        ) : (
          <Suspense fallback={<AuthFormSkeleton />}>
            <CognitoSignIn />
          </Suspense>
        )}
      </section>
    </div>
  )
}
export function AppLayout() {
  const [open, toggle] = useState(false)
  const routerLocation = useLocation()
  const { data, error, refetch } = useGet<Me>('/me')
  if (isAuthRequiredError(error)) {
    return <Navigate to={authRedirectUrl(routerLocation.pathname)} replace />
  }
  if (!data) return error ? <State error={error} retry={refetch} /> : <AppShellSkeleton />
  const items: [string, string, typeof Menu][] = [
    ['/app', ui.overview, LayoutGrid],
    ['/app/travel', ui.fogGuard, Route],
    ['/app/air', ui.smogSense, Wind],
    ['/app/trip', 'TripShield', MapPinned],
    ['/app/watch', 'JourneyWatch', Radar],
    ['/app/plans', ui.savedPlans, Bookmark],
  ]
  return (
    <div className="shell">
      <aside className={open ? 'open' : ''}>
        <Brand />
        <nav onClick={() => toggle(false)}>
          <span className="eyebrow">{ui.personal}</span>
          {items.map(([to, name, I]) => (
            <NavLink key={to} to={to} end>
              <I />
              {name}
            </NavLink>
          ))}
          <span className="eyebrow">{ui.account}</span>
          <NavLink to="/app/alerts">
            <Bell />
            {ui.alerts}
          </NavLink>
          <NavLink to="/app/profile">
            <UserRound />
            {ui.profile}
          </NavLink>
        </nav>
        <div className="account">
          <b>{data.name}</b>
          <small>{data.guest ? 'Temporary session' : ui.traveller}</small>
          <button onClick={signOut}>
            <LogOut />
            {ui.signOut}
          </button>
        </div>
      </aside>
      <main>
        <header>
          <button
            className="menu sub"
            aria-expanded={open}
            aria-label={ui.menu}
            onClick={() => toggle(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
          {!demo && (
            <>
              <span className="pill good">
                <span className="dot" />
                Live mode
              </span>
              {data.guest && (
                <a className="textlink" href="/auth">
                  Sign in
                </a>
              )}
            </>
          )}
          {demo && (
            <>
              <span className="pill warn">{ui.demoData}</span>
              <small className="simlabel">{ui.simulation}</small>
              {
                <select
                  aria-label={ui.simulation}
                  value={scenario()}
                  onChange={(e) => {
                    sessionStorage.simulation = e.target.value
                    location.reload()
                  }}
                >
                  {cases.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              }
              <button
                className="sub icon"
                title={ui.resetSimulationAndDemoData}
                aria-label={ui.resetDemo}
                onClick={async () => {
                  if (confirm('Reset all demo accounts and saved plans?')) {
                    await api('/demo/reset', 'POST', {})
                    sessionStorage.removeItem('simulation')
                    location.reload()
                  }
                }}
              >
                <RotateCcw />
              </button>
            </>
          )}
          {demo && (
            <button className="sub leave-demo" onClick={signOut}>
              Exit demo
            </button>
          )}
          <span className="push">{ui.indiaIST}</span>
          <Link aria-label={ui.inbox} to="/app/alerts">
            <Bell />
          </Link>
          <Link className="avatar" aria-label={ui.account} to="/app/profile">
            {data.name
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .map((x) => x[0])
              .join('')
              .slice(0, 2)
              .toUpperCase()}
          </Link>
        </header>
        <div className="content">
          <Outlet />
          <small className="credit">
            {!demo && (
              <>
                Routing by <a href="https://project-osrm.org/">OSRM</a> · Search by{' '}
                <a href="https://photon.komoot.io/">Photon</a> · ©{' '}
                <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> ·{' '}
              </>
            )}
            Weather by <a href="https://open-meteo.com/">{ui.openMeteo}</a> · Air quality by CAMS via
            Open-Meteo · Experimental planning guidance
          </small>
        </div>
      </main>
    </div>
  )
}
