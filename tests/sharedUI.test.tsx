// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { Label, State, Status } from '../frontend/components/SharedUI'
it('labels controls and exposes actionable errors and textual quality', () => {
  let attempts = 0
  const view = render(
    <>
      <Label title="Delay">
        <input type="number" />
      </Label>
      <Status value="INSUFFICIENT_DATA" />
      <State error={new Error('Unavailable')} retry={() => attempts++} />
    </>,
  )
  expect(view.getByLabelText('Delay').tagName).toBe('INPUT')
  expect(view.getByRole('alert').textContent).toContain('Unavailable')
  expect(view.getByText('Unknown')).toBeTruthy()
  fireEvent.click(view.getByRole('button', { name: 'Try again' }))
  expect(attempts).toBe(1)
})
