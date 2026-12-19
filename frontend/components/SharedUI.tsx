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
    <div role="status" className="loading">
      Loading…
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
