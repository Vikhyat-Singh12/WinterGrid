import { type ReactNode } from 'react'
import { AlertTriangle, Info, RefreshCw } from 'lucide-react'
import { hm, type Provider } from '../../shared/dataModels'
import { isAuthRequiredError } from '../auth/authError'
import { copy } from '../uiText'
export function State({ error, retry }: { error?: Error | null; retry?: () => unknown }) {
  return error && !isAuthRequiredError(error) ? (
    <div className="error" role="alert">
      <AlertTriangle size={18} />
      {error.message}
      {retry && (
        <button type="button" className="sub" onClick={retry}>
          <RefreshCw />
          {copy.retry}
        </button>
      )}
    </div>
  ) : (
    <div className="card stack skel-card" role="status" aria-busy="true" aria-label="Loading…">
      <span className="sr-only">Loading…</span>
      <span className="skel" style={{ width: '38%', height: 20 }} />
      <span className="skel" style={{ width: '82%', height: 14 }} />
      <span className="skel" style={{ width: '64%', height: 14 }} />
      <div className="skel-row">
        <span className="skel skel-pill" style={{ width: 96, height: 28 }} />
        <span className="skel skel-pill" style={{ width: 120, height: 28 }} />
      </div>
    </div>
  )
}

export function AuthFormSkeleton() {
  return (
    <div className="stack skel-auth" role="status" aria-busy="true" aria-label="Loading…">
      <span className="sr-only">Loading…</span>
      <div className="skel-field">
        <span className="skel" style={{ width: 52, height: 13 }} />
        <span className="skel" style={{ width: '100%', height: 43, borderRadius: 10 }} />
      </div>
      <div className="skel-field">
        <span className="skel" style={{ width: 68, height: 13 }} />
        <span className="skel" style={{ width: '100%', height: 43, borderRadius: 10 }} />
      </div>
      <span className="skel skel-btn-primary" style={{ width: '100%', height: 42, borderRadius: 11 }} />
      <span className="skel" style={{ width: '100%', height: 42, borderRadius: 11 }} />
      <span className="skel" style={{ width: '100%', height: 42, borderRadius: 11 }} />
    </div>
  )
}

export function WeatherCardSkeleton({ bare = false }: { bare?: boolean }) {
  const body = (
    <>
      <div className="weather-details">
        <div className="weather-main skel-weather-main">
          <span className="skel skel-teal skel-pill" style={{ width: 116, height: 12 }} />
          <span className="skel skel-teal" style={{ width: '62%', height: 36 }} />
          <span className="skel skel-teal" style={{ width: '48%', height: 14 }} />
        </div>
        <div className="skel-weather-metrics">
          {Array.from({ length: 8 }, (_, i) => (
            <div className="skel-metric" key={i}>
              <span className="skel" style={{ width: '64%', height: 12 }} />
              <span className="skel" style={{ width: '48%', height: 18 }} />
            </div>
          ))}
        </div>
      </div>
      <span className="skel" style={{ width: '42%', minWidth: 160, maxWidth: '100%', height: 13 }} />
      <div className="weather-hours">
        {Array.from({ length: 6 }, (_, i) => (
          <span className="skel skel-hour" key={i} />
        ))}
      </div>
    </>
  )
  return bare ? (
    <div className="stack" role="status" aria-busy="true" aria-label="Loading forecast…">
      <span className="sr-only">Loading forecast…</span>
      {body}
    </div>
  ) : (
    <section className="card home-weather stack" aria-hidden="true">
      <div className="row weather-heading">
        <span className="skel" style={{ width: 190, maxWidth: '60%', height: 22 }} />
        <span className="skel skel-pill" style={{ width: 96, height: 28 }} />
      </div>
      {body}
    </section>
  )
}

export function AppShellSkeleton() {
  return (
    <div className="shell skeleton-shell" role="status" aria-busy="true" aria-label="Loading…">
      <span className="sr-only">Loading…</span>
      <aside aria-hidden="true">
        <div className="skel-brand">
          <span className="skel skel-brand-mark" />
          <span className="skel skel-dark" style={{ width: 108, height: 20 }} />
        </div>
        <div className="skel-nav">
          <span className="skel skel-dark" style={{ width: 72, height: 11, marginLeft: 16 }} />
          {Array.from({ length: 6 }, (_, i) => (
            <span className="skel skel-dark skel-nav-item" key={i} />
          ))}
          <span
            className="skel skel-dark skel-nav-group"
            style={{ width: 64, height: 11, marginLeft: 16 }}
          />
          {Array.from({ length: 2 }, (_, i) => (
            <span className="skel skel-dark skel-nav-item" key={i} />
          ))}
        </div>
        <div className="skel-account">
          <span className="skel skel-dark" style={{ width: '68%', height: 15 }} />
          <span className="skel skel-dark" style={{ width: '48%', height: 12 }} />
          <span className="skel skel-dark" style={{ width: '56%', height: 18, marginTop: 8 }} />
        </div>
      </aside>
      <main aria-hidden="true">
        <header>
          <span className="skel skel-menu" />
          <span className="skel skel-pill" style={{ width: 92, height: 28 }} />
          <span className="skel skel-header-label push" style={{ width: 76, height: 14 }} />
          <span className="skel skel-circle push-mobile" style={{ width: 28, height: 28 }} />
          <span className="skel skel-circle skel-avatar" style={{ width: 36, height: 36 }} />
        </header>
        <div className="content">
          <div className="skel-heading">
            <div className="skel-heading-text">
              <span className="skel" style={{ width: 'min(260px, 72%)', height: 32 }} />
              <span className="skel" style={{ width: 'min(360px, 92%)', height: 15 }} />
            </div>
            <span className="skel skel-picker" />
          </div>
          <WeatherCardSkeleton />
          <div className="skel-hero">
            <span className="skel skel-teal" style={{ width: 160, height: 12 }} />
            <span className="skel skel-teal" style={{ width: 'min(340px, 85%)', height: 30 }} />
            <span className="skel skel-teal" style={{ width: 'min(380px, 95%)', height: 14 }} />
            <span className="skel skel-teal" style={{ width: 144, height: 42, borderRadius: 11, marginTop: 6 }} />
          </div>
          <div className="stats">
            {Array.from({ length: 3 }, (_, i) => (
              <div className="card stack skel-card" key={i}>
                <div className="skel-row">
                  <span className="skel" style={{ width: 22, height: 22, borderRadius: 6 }} />
                  <span className="skel" style={{ width: '54%', height: 20 }} />
                </div>
                <span className="skel" style={{ width: '80%', height: 14 }} />
                <span className="skel" style={{ width: '60%', height: 14 }} />
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  )
}
export function Guidance({ result: r }: { result: Provider & { warnings?: string[] } }) {
  return (
    <footer className="guidance">
      <Info size={16} />
      <span>
        <b>
          {copy.guidance} · {hm(r.generatedAt)} IST
        </b>{' '}
        · {r.provider} · {r.warnings?.join(' · ')}. {copy.advice}
      </span>
    </footer>
  )
}
export function Label({ children, title }: { children: ReactNode; title: string }) {
  return (
    <label>
      <span>{title}</span>
      {children}
    </label>
  )
}
export function Heading({ title, desc, action }: { title: string; desc: string; action?: ReactNode }) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        <p>{desc}</p>
      </div>
      {action}
    </div>
  )
}
export function Status({ value }: { value: string }) {
  return (
    <span
      className={
        'pill ' +
        (value === 'OK'
          ? 'good'
          : value === 'INSUFFICIENT_DATA' || value === 'EXCLUDED'
            ? 'neutral'
            : 'warn')
      }
    >
      {(
        { OK: 'Lower concern', REVIEW_REQUIRED: 'Review', INSUFFICIENT_DATA: 'Unknown' } as Record<
          string,
          string
        >
      )[value] || value.replaceAll('_', ' ')}
    </span>
  )
}
