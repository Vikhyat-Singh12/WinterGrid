import { expect, test } from '@playwright/test'
test('shows the fastest drive separately from forecast guidance and saves a five-field trip', async ({
  page,
}) => {
  await page.addInitScript(() => sessionStorage.setItem('wintergridDemoProfile', 'traveller'))
  await page.goto('/app/travel')
  await expect(page.getByRole('heading', { name: 'Route B at 06:00' })).toBeVisible()
  await expect(page.getByLabel(/Extra travel|Arrive by/i)).toHaveCount(0)
  const routes = page.getByRole('region', { name: 'Routes by driving time' })
  const choices = routes.getByRole('button')
  await expect(choices).toHaveCount(3)
  await expect(choices.first()).toContainText('Fastest')
  await expect(choices.nth(1)).toContainText('(+8 min)')
  await expect(choices.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(choices.last()).toContainText('(+15 min)')
  await choices.last().click()
  await expect(page.getByText('Route C · Passing times')).toBeVisible()
  await choices.first().click()
  await expect(page.getByText('Route A · Passing times')).toBeVisible()
  await expect(page.locator('.options .option').nth(1)).toContainText('68 min (+8 min)')
  const response = page.waitForResponse((r) => r.url().endsWith('/analyze/road') && r.ok())
  await page.getByLabel('Leave by').fill('07:00')
  await expect(page.getByRole('heading', { name: 'Route A at 07:00' })).toBeVisible()
  const sent = (await response).request().postDataJSON()
  expect(Object.keys(sent).sort()).toEqual([
    'departure',
    'destination',
    'latestDeparture',
    'mode',
    'origin',
  ])
  await expect(choices).toHaveCount(3)
  await expect(page.locator('.options .option')).toHaveCount(9)
  await page.getByRole('button', { name: 'Show route B' }).press('Enter')
  await expect(page.getByText('Route B · Passing times')).toBeVisible()
  await page.getByText('Save plan', { exact: true }).click()
  await page.getByLabel('Plan name').fill('My morning drive')
  await page.getByText('Confirm save').click()
  await page.getByText('Saved · View plans').click()
  await page.reload()
  await expect(page.getByText('My morning drive').first()).toBeVisible()
})
