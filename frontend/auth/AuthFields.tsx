import { useState, type ChangeEvent } from 'react'
import { CheckCircle2, Circle, Eye, EyeOff } from 'lucide-react'
import type { PasswordRule } from '../../shared/authValidation'

type PasswordInputProps = {
  id?: string
  name: string
  value: string
  onChange: (e: ChangeEvent<HTMLInputElement>) => void
  autoComplete: string
  required?: boolean
  minLength?: number
  maxLength?: number
  placeholder?: string
  describedBy?: string
  invalid?: boolean
}

export function PasswordInput({
  id,
  name,
  value,
  onChange,
  autoComplete,
  required = true,
  minLength,
  maxLength,
  placeholder,
  describedBy,
  invalid,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="password-field">
      <input
        id={id}
        name={name}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
      />
      <button
        type="button"
        className="password-toggle"
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setVisible((v) => !v)}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </button>
    </div>
  )
}

export function PasswordChecklist({ id, rules }: { id?: string; rules: PasswordRule[] }) {
  return (
    <ul id={id} className="password-rules" aria-live="polite" aria-label="Password requirements">
      {rules.map((rule) => (
        <li key={rule.id} className={rule.met ? 'met' : ''}>
          {rule.met ? (
            <CheckCircle2 aria-hidden="true" />
          ) : (
            <Circle aria-hidden="true" />
          )}
          <span>{rule.label}</span>
          <span className="sr-only">{rule.met ? ' — met' : ' — not met'}</span>
        </li>
      ))}
    </ul>
  )
}
