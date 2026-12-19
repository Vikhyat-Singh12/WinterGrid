export class AuthRequiredError extends Error {
  readonly authRequired = true
  constructor(message = 'Sign in required') {
    super(message)
    this.name = 'AuthRequiredError'
  }
}

export function isAuthRequiredError(error: unknown): error is AuthRequiredError {
  return error instanceof AuthRequiredError
}

export function authRedirectUrl(pathname = location.pathname) {
  return pathname.startsWith('/app/')
    ? '/auth?next=' + encodeURIComponent(pathname)
    : '/auth'
}
