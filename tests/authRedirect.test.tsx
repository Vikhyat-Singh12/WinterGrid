// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthRequiredError, authRedirectUrl } from '../frontend/auth/authError'
import { AuthFormSkeleton, State, WeatherCardSkeleton } from '../frontend/components/SharedUI'

const mockUseGet = vi.fn()
const mockFetchAuthSession = vi.fn()

vi.mock('../frontend/apiClient', () => ({
  loopback: false,
  demo: false,
  demoAvailable: false,
  scenario: () => 'default',
  api: vi.fn(),
  useGet: (...args: unknown[]) => mockUseGet(...args),
}))

vi.mock('aws-amplify', () => ({
  Amplify: { configure: vi.fn() },
}))

vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: (...args: unknown[]) => mockFetchAuthSession(...args),
  signIn: vi.fn(),
  signUp: vi.fn(),
  confirmSignUp: vi.fn(),
  resetPassword: vi.fn(),
  confirmResetPassword: vi.fn(),
  signOut: vi.fn(),
  resendSignUpCode: vi.fn(),
}))

import { AppLayout } from '../frontend/AppLayout'

function AuthProbe() {
  const loc = useLocation()
  return <div data-testid="auth-target">{loc.pathname + loc.search}</div>
}

function renderApp(initialEntry = '/app/travel') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/auth" element={<AuthProbe />} />
          <Route element={<AppLayout />}>
            <Route path="/app" element={<div>Overview</div>} />
            <Route path="/app/travel" element={<div>FogGuard</div>} />
            <Route path="/app/air" element={<div>SmogSense</div>} />
            <Route path="/app/trip" element={<div>TripShield</div>} />
            <Route path="/app/watch" element={<div>JourneyWatch</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('VITE_APP_MODE', 'aws')
  vi.stubEnv('VITE_USER_POOL_ID', 'ap-southeast-2_pool')
  vi.stubEnv('VITE_CLIENT_ID', 'client-id')
})

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

describe('auth redirect handling', () => {
  it('builds safe /auth redirect URLs', () => {
    expect(authRedirectUrl('/app/travel')).toBe('/auth?next=%2Fapp%2Ftravel')
    expect(authRedirectUrl('/app/watch')).toBe('/auth?next=%2Fapp%2Fwatch')
    expect(authRedirectUrl('/app')).toBe('/auth')
    expect(authRedirectUrl('/')).toBe('/auth')
  })

  it('shows app shell skeleton while /me is pending without error banner', () => {
    mockUseGet.mockReturnValue({ data: undefined, error: null, refetch: vi.fn() })
    const view = renderApp('/app/travel')
    const status = screen.getByRole('status')
    expect(status.getAttribute('aria-busy')).toBe('true')
    expect(status.textContent).toContain('Loading')
    expect(view.container.querySelector('.skeleton-shell aside')).not.toBeNull()
    expect(view.container.querySelector('.skeleton-shell .weather-details')).not.toBeNull()
    expect(view.container.querySelectorAll('.skeleton-shell .stats .card')).toHaveLength(3)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('renders structured auth and weather skeletons with accessible status', () => {
    const authView = render(<AuthFormSkeleton />)
    expect(authView.getByRole('status').getAttribute('aria-busy')).toBe('true')
    expect(authView.getByRole('status').textContent).toContain('Loading')
    expect(authView.container.querySelectorAll('.skel-field')).toHaveLength(2)
    expect(authView.queryByRole('alert')).toBeNull()

    cleanup()
    const weatherView = render(<WeatherCardSkeleton bare />)
    expect(weatherView.getByRole('status').getAttribute('aria-busy')).toBe('true')
    expect(weatherView.container.querySelectorAll('.skel-metric')).toHaveLength(8)
    expect(weatherView.container.querySelectorAll('.skel-hour')).toHaveLength(6)
    expect(weatherView.queryByRole('alert')).toBeNull()
  })

  it('redirects cleanly to /auth preserving destination on AuthRequiredError with no alert flash', () => {
    mockUseGet.mockReturnValue({
      data: undefined,
      error: new AuthRequiredError(),
      refetch: vi.fn(),
    })
    renderApp('/app/travel')
    expect(screen.getByTestId('auth-target').textContent).toBe('/auth?next=%2Fapp%2Ftravel')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText('Sign in required')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('redirects even if cached /me data existed when a later refetch hits AuthRequiredError', () => {
    mockUseGet.mockReturnValue({
      data: { name: 'Asha', sub: 'u1', guest: false },
      error: new AuthRequiredError(),
      refetch: vi.fn(),
    })
    renderApp('/app/watch')
    expect(screen.getByTestId('auth-target').textContent).toBe('/auth?next=%2Fapp%2Fwatch')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps showing retryable error banner for genuine network or server failures', () => {
    const refetch = vi.fn()
    mockUseGet.mockReturnValue({
      data: undefined,
      error: new Error('The API did not respond. Check the local server and retry.'),
      refetch,
    })
    renderApp('/app/air')
    expect(screen.getByRole('alert').textContent).toContain('The API did not respond')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('suppresses AuthRequiredError inside State component', () => {
    render(<State error={new AuthRequiredError()} retry={vi.fn()} />)
    expect(screen.getByRole('status').textContent).toContain('Loading')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('cognito bearer skips hard reload when redirectOnMissing is false and throws AuthRequiredError', async () => {
    vi.resetModules()
    mockFetchAuthSession.mockResolvedValue({ tokens: undefined })
    const replace = vi.fn()
    vi.stubGlobal('location', { ...location, pathname: '/app/travel', replace })
    const cognito = await import('../frontend/auth/cognitoClient')
    try {
      await expect(cognito.bearer(false)).rejects.toMatchObject({ authRequired: true })
      expect(replace).not.toHaveBeenCalled()
      await expect(cognito.bearer(true)).rejects.toMatchObject({ authRequired: true })
      expect(replace).toHaveBeenCalledWith('/auth?next=%2Fapp%2Ftravel')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('apiClient treats 401 on GET /me as AuthRequiredError without hard reload, redirects other 401s, and preserves /session errors', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_APP_MODE', 'local')
    const replace = vi.fn()
    vi.stubGlobal('location', { ...location, hostname: 'localhost', pathname: '/app/travel', replace })
    sessionStorage.setItem('liveSession', 'expired-token')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ message: 'Sign in required' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        }),
    )
    const apiClient = await vi.importActual<typeof import('../frontend/apiClient')>(
      '../frontend/apiClient',
    )
    try {
      await expect(apiClient.api('/me', 'GET')).rejects.toMatchObject({ authRequired: true })
      expect(sessionStorage.getItem('liveSession')).toBeNull()
      expect(replace).not.toHaveBeenCalled()

      sessionStorage.setItem('liveSession', 'expired-token')
      await expect(apiClient.api('/plans', 'GET')).rejects.toMatchObject({ authRequired: true })
      expect(sessionStorage.getItem('liveSession')).toBeNull()
      expect(replace).toHaveBeenCalledWith('/auth?next=%2Fapp%2Ftravel')

      await expect(apiClient.startSession({ action: 'login' })).rejects.not.toMatchObject({
        authRequired: true,
      })
      expect(replace).toHaveBeenCalledTimes(1)

      await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(3))
    } finally {
      sessionStorage.removeItem('liveSession')
      vi.unstubAllGlobals()
      fetchSpy.mockRestore()
    }
  })
})
