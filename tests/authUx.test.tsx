// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import {
  displayName,
  getCognitoPasswordIssue,
  getCognitoPasswordRules,
  getLocalPasswordRules,
  hasCognitoSpecialChar,
} from '../shared/authValidation'
import { PasswordChecklist, PasswordInput } from '../frontend/auth/AuthFields'
import { LocalSignIn } from '../frontend/auth/LocalSignIn'

const mockFetchAuthSession = vi.fn<() => Promise<{ tokens?: { accessToken?: { toString: () => string; payload?: { exp?: number } } } }>>(async () => ({}))
const mockSignUp = vi.fn(async () => ({ nextStep: { signUpStep: 'CONFIRM_SIGN_UP' } }))
const mockSignIn = vi.fn(async () => ({ isSignedIn: false, nextStep: { signInStep: 'CONFIRM_SIGN_UP' } }))
const mockSignOut = vi.fn(async () => {})
const mockResetPassword = vi.fn(async () => ({}))
const mockConfirmResetPassword = vi.fn(async () => ({}))
const mockResend = vi.fn(async () => ({}))

vi.mock('../frontend/auth/cognitoClient', () => ({
  configured: true,
  fetchAuthSession: () => mockFetchAuthSession(),
  signUp: (...args: unknown[]) => mockSignUp(...(args as [])),
  signIn: (...args: unknown[]) => mockSignIn(...(args as [])),
  signOut: () => mockSignOut(),
  confirmSignUp: vi.fn(async () => ({})),
  resetPassword: (...args: unknown[]) => mockResetPassword(...(args as [])),
  confirmResetPassword: (...args: unknown[]) => mockConfirmResetPassword(...(args as [])),
  resendSignUpCode: (...args: unknown[]) => mockResend(...(args as [])),
}))

import CognitoSignIn from '../frontend/auth/CognitoSignIn'

function AppTarget() {
  const loc = useLocation()
  return <div data-testid="app-target">{loc.pathname + loc.search}</div>
}

function renderCognito(initialEntry = '/auth') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/auth" element={<CognitoSignIn />} />
        <Route path="/app" element={<AppTarget />} />
        <Route path="/app/*" element={<AppTarget />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  mockFetchAuthSession.mockResolvedValue({})
  mockSignIn.mockResolvedValue({ isSignedIn: false, nextStep: { signInStep: 'CONFIRM_SIGN_UP' } })
  mockSignOut.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('shared auth validation', () => {
  it('validates and trims display names consistently', () => {
    expect(displayName.parse('  Aarav Sharma  ')).toBe('Aarav Sharma')
    expect(displayName.safeParse('   ').success).toBe(false)
    expect(displayName.safeParse('A'.repeat(51)).success).toBe(false)
    expect(displayName.safeParse('Aarav\nSharma').success).toBe(false)
  })

  it('matches the deployed AWS Cognito password policy exactly', () => {
    const weak = getCognitoPasswordRules('short')
    expect(weak.every((r) => !r.met || r.id === 'lower')).toBe(true)
    expect(getCognitoPasswordIssue('WinterGrid12')).toContain('special character')
    expect(getCognitoPasswordIssue('wintergrid12!')).toContain('uppercase')
    expect(getCognitoPasswordIssue('WINTERGRID12!')).toContain('lowercase')
    expect(getCognitoPasswordIssue('WinterGrid!!')).toContain('number')
    expect(getCognitoPasswordIssue('Ab1!short')).toContain('12 characters')
    expect(getCognitoPasswordIssue(' WinterGrid12!')).toContain('start or end')
    expect(getCognitoPasswordIssue('WinterGrid12! ')).toContain('start or end')
    expect(getCognitoPasswordIssue('WinterGrid12!')).toBeNull()
    expect(hasCognitoSpecialChar('WinterGrid 12')).toBe(true)
    expect(hasCognitoSpecialChar('WinterGrid12 ')).toBe(false)
  })

  it('matches the local password policy without adding Cognito complexity rules', () => {
    const met = getLocalPasswordRules('abcdefghij')
    expect(met).toHaveLength(1)
    expect(met[0].met).toBe(true)
    expect(getLocalPasswordRules('short')[0].met).toBe(false)
    expect(getLocalPasswordRules('a'.repeat(129))[0].met).toBe(false)
  })
})

describe('PasswordInput and PasswordChecklist', () => {
  it('toggles visibility without losing value, submitting, or moving focus', () => {
    const onSubmit = vi.fn((e: Event) => e.preventDefault())
    const view = render(
      <form onSubmit={(e) => onSubmit(e.nativeEvent)}>
        <PasswordInput name="password" value="WinterGrid12!" onChange={() => {}} autoComplete="new-password" />
        <PasswordChecklist rules={getCognitoPasswordRules('WinterGrid12!')} />
      </form>,
    )
    const input = view.container.querySelector('input[name="password"]') as HTMLInputElement
    const toggle = view.getByRole('button', { name: 'Show password' })
    expect(input.type).toBe('password')
    expect(toggle.getAttribute('type')).toBe('button')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    const md = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    toggle.dispatchEvent(md)
    expect(md.defaultPrevented).toBe(true)
    fireEvent.click(toggle)
    expect(input.type).toBe('text')
    expect(input.value).toBe('WinterGrid12!')
    expect(view.getByRole('button', { name: 'Hide password' }).getAttribute('aria-pressed')).toBe('true')
    expect(onSubmit).not.toHaveBeenCalled()
    expect(view.container.querySelectorAll('.password-rules li.met')).toHaveLength(5)
  })
})

describe('CognitoSignIn UX', () => {
  it('requires Display name above Email, enforces Cognito password rules, sends name attribute, and shows checklist on reset', async () => {
    const view = renderCognito()
    // Login has show/hide toggle but no registration checklist.
    expect(await view.findByRole('button', { name: 'Show password' })).toBeTruthy()
    expect(view.container.querySelector('.password-rules')).toBeNull()

    // Switch to Create account.
    fireEvent.click(view.getByRole('button', { name: 'Create account' }))
    const labels = [...view.container.querySelectorAll('label')].map((l) => l.textContent?.trim())
    expect(labels[0]).toBe('Display name')
    expect(labels[1]).toBe('Email')
    expect(labels[2]).toBe('Password')

    const submit = view.getByRole('button', { name: 'Create account' }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)

    const nameInput = view.getByLabelText('Display name')
    const emailInput = view.getByLabelText('Email')
    const pwInput = view.container.querySelector('input[name="password"]') as HTMLInputElement

    fireEvent.change(nameInput, { target: { value: '  Vikhyat Singh  ' } })
    fireEvent.change(emailInput, { target: { value: 'test@example.com' } })
    fireEvent.change(pwInput, { target: { value: 'weakpass' } })
    expect(view.container.querySelectorAll('.password-rules li.met')).toHaveLength(1)
    expect(submit.disabled).toBe(true)

    fireEvent.change(pwInput, { target: { value: 'WinterGrid12!' } })
    expect(view.container.querySelectorAll('.password-rules li.met')).toHaveLength(5)
    expect(submit.disabled).toBe(false)

    fireEvent.click(submit)
    await waitFor(() => expect(mockSignUp).toHaveBeenCalledOnce())
    expect(mockSignUp).toHaveBeenCalledWith({
      username: 'test@example.com',
      password: 'WinterGrid12!',
      options: { userAttributes: { email: 'test@example.com', name: 'Vikhyat Singh' } },
    })

    // Return to login and enter password reset flow -> checklist appears on step 4.
    fireEvent.click(view.getByRole('button', { name: 'Back to sign in' }))
    fireEvent.click(view.getByRole('button', { name: 'Recover password' }))
    fireEvent.change(view.getByLabelText('Email'), { target: { value: 'test@example.com' } })
    fireEvent.click(view.getByRole('button', { name: 'Recover password' }))
    await waitFor(() => expect(mockResetPassword).toHaveBeenCalledOnce())
    expect(view.container.querySelectorAll('.password-rules li')).toHaveLength(5)
    expect((view.getByRole('button', { name: 'Set new password' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('redirects already-signed-in users from /auth to /app or safe ?next=... without flashing sign-in errors', async () => {
    const validExp = Math.floor(Date.now() / 1000) + 3600
    mockFetchAuthSession.mockResolvedValue({
      tokens: { accessToken: { toString: () => 'valid-token', payload: { exp: validExp } } },
    })
    const view = renderCognito('/auth?next=%2Fapp%2Fwatch')
    expect(view.getByRole('status').textContent).toContain('Loading')
    expect(view.queryByRole('alert')).toBeNull()
    expect((await view.findByTestId('app-target')).textContent).toBe('/app/watch')

    cleanup()
    const second = renderCognito('/auth?next=https://evil.example.org')
    expect((await second.findByTestId('app-target')).textContent).toBe('/app')
  })

  it('keeps /auth open when the cached token is already expired', async () => {
    const expiredExp = Math.floor(Date.now() / 1000) - 60
    mockFetchAuthSession.mockResolvedValue({
      tokens: { accessToken: { toString: () => 'expired-token', payload: { exp: expiredExp } } },
    })
    const view = renderCognito('/auth')
    expect(await view.findByRole('button', { name: 'Sign in' })).toBeTruthy()
    expect(view.queryByTestId('app-target')).toBeNull()
  })

  it('clears stale session via signOut and retries signIn once on UserAlreadyAuthenticatedException', async () => {
    const alreadySignedIn = new Error('There is already a signed in user.')
    alreadySignedIn.name = 'UserAlreadyAuthenticatedException'
    mockSignIn
      .mockRejectedValueOnce(alreadySignedIn)
      .mockResolvedValueOnce({ isSignedIn: true, nextStep: { signInStep: 'DONE' } } as never)

    const assign = vi.fn()
    vi.stubGlobal('location', { ...location, assign })

    const view = renderCognito('/auth?next=%2Fapp%2Ftravel')
    await view.findByRole('button', { name: 'Sign in' })
    fireEvent.change(view.getByLabelText('Email'), { target: { value: 'test@example.com' } })
    fireEvent.change(view.container.querySelector('input[name="password"]') as HTMLInputElement, {
      target: { value: 'WinterGrid12!' },
    })
    fireEvent.click(view.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/app/travel'))
    expect(mockSignOut).toHaveBeenCalledTimes(1)
    expect(mockSignIn).toHaveBeenCalledTimes(2)
    expect(mockSignIn).toHaveBeenNthCalledWith(2, {
      username: 'test@example.com',
      password: 'WinterGrid12!',
    })
    expect(view.queryByText('There is already a signed in user.')).toBeNull()
  })
})

describe('LocalSignIn UX', () => {
  it('shows exact local password rule and allows valid 10-char lowercase password on registration', () => {
    const view = render(<LocalSignIn />)
    expect(view.getByRole('button', { name: 'Show password' })).toBeTruthy()
    expect(view.container.querySelector('.password-rules')).toBeNull()

    fireEvent.click(view.getByRole('button', { name: 'Create local account' }))
    expect(view.container.querySelectorAll('.password-rules li')).toHaveLength(1)
    expect(view.getByText('10 to 128 characters')).toBeTruthy()

    const submit = view.getByRole('button', { name: 'Create account' }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)

    fireEvent.change(view.getByLabelText('Display name'), { target: { value: 'Local Traveller' } })
    fireEvent.change(view.getByLabelText('Username'), { target: { value: 'local_user1' } })
    const pw = view.container.querySelector('input[name="password"]') as HTMLInputElement
    fireEvent.change(pw, { target: { value: 'short' } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(pw, { target: { value: 'abcdefghij' } })
    expect(view.container.querySelectorAll('.password-rules li.met')).toHaveLength(1)
    expect(submit.disabled).toBe(false)
  })
})
