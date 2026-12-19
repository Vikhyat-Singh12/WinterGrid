import { z } from 'zod'

export const DEFAULT_DISPLAY_NAME = 'WinterGrid member'

function hasControlChar(value: string) {
  for (const ch of value) {
    const code = ch.charCodeAt(0)
    if (code < 32 || code === 127) return true
  }
  return false
}

export const displayName = z
  .string()
  .trim()
  .min(1, 'Enter a display name.')
  .max(50, 'Use 50 characters or fewer.')
  .refine((v) => !hasControlChar(v), 'Remove control characters from the display name.')

export type PasswordRule = { id: string; label: string; met: boolean }

// Exact special characters accepted by Amazon Cognito user pools
// (plus non-leading/non-trailing space per AWS Cognito documentation).
export function hasCognitoSpecialChar(password: string) {
  return (
    /[\^$*.[\]{}()?"!@#%&/\\,><':;|_~`=+-]/.test(password) || /^\S.*\s.*\S$/.test(password)
  )
}

// Matches the deployed AWS Cognito password policy:
// MinimumLength 12, uppercase, lowercase, number, symbol (max 256 per Cognito).
export function getCognitoPasswordRules(password: string): PasswordRule[] {
  return [
    { id: 'length', label: 'At least 12 characters', met: password.length >= 12 },
    { id: 'upper', label: 'At least one uppercase letter (A–Z)', met: /[A-Z]/.test(password) },
    { id: 'lower', label: 'At least one lowercase letter (a–z)', met: /[a-z]/.test(password) },
    { id: 'number', label: 'At least one number (0–9)', met: /[0-9]/.test(password) },
    {
      id: 'symbol',
      label: 'At least one special character (e.g. ! @ # $ % ^ & *)',
      met: hasCognitoSpecialChar(password),
    },
  ]
}

export function getCognitoPasswordIssue(password: string): string | null {
  if (!password) return 'Enter a password.'
  if (password.length > 256) return 'Use 256 characters or fewer.'
  if (/^\s|\s$/.test(password)) return 'Do not start or end the password with a space.'
  const unmet = getCognitoPasswordRules(password).find((r) => !r.met)
  return unmet ? unmet.label + '.' : null
}

// Matches backend/services/accounts.ts localSession schema: 10 to 128 characters.
export function getLocalPasswordRules(password: string): PasswordRule[] {
  return [
    {
      id: 'length',
      label: '10 to 128 characters',
      met: password.length >= 10 && password.length <= 128,
    },
  ]
}
