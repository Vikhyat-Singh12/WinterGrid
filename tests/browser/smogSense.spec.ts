import { test, expect } from '@playwright/test'
test('activity windows, save and edit', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('wintergridDemoProfile', 'traveller'))
  await page.goto('/app/air')
  await expect(page.getByRole('heading', { name: 'Outdoor activities · 08:00–08:45' })).toBeVisible()
  await expect(page.getByLabel('Activity', { exact: true })).toHaveCount(0)
  await expect(page.getByText(/Lower particle levels reduce the score/)).toBeVisible()
  const cards = page.locator('.air-window')
  await expect(cards).toHaveCount(2)
  for (const card of await cards.all()) {
    await expect(card.locator(':scope > dl dt')).toHaveText([
      'PM2.5',
      'PM10',
      'Temperature',
      'Visibility',
      'Wind speed',
      'Precipitation chance',
    ])
  }
  await expect(cards.first().locator('dd').first()).toContainText('60 µg/m³')
  await expect(cards.last().locator('dd').first()).toContainText('40 µg/m³')
  await cards.first().getByText('Hourly forecast details').click()
  await expect(cards.first().locator('.air-hour')).toHaveCount(2)
  await page.getByText('All 14 complete windows').click()
  const table = page.getByRole('table', { name: 'Complete outdoor windows' })
  await expect(table.locator('tbody tr')).toHaveCount(14)
  await expect(table.locator('tbody .chosen')).toContainText('08:00–08:45')
  await expect(table.getByRole('columnheader')).toHaveCount(9)
  await expect(table.locator('tbody td')).toHaveCount(14 * 8)
  await page.getByLabel('Duration (min)').fill('300')
  await expect(page.getByText('No full activity fits', { exact: false })).toBeVisible()
  await page.getByLabel('Duration (min)').fill('45')
  await page.getByText('Save plan', { exact: true }).click()
  await page.getByText('Confirm save').click()
  await page.getByText('Saved · View plans').click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Outdoor activities' }).first()).toBeVisible()
  await page.getByText('Open & edit').first().click()
  await expect(page.getByText('Update plan')).toBeVisible()
})

test('Manali live forecasts populate all six measurements and explain the ranking', async ({ page }) => {
  test.skip(process.env.VERIFY_NETWORK !== '1', 'Opt-in live weather and place search')
  test.setTimeout(55000)
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())
  await page.goto('/app/air')
  await page.getByLabel('Desired start').fill('07:00')
  await page.getByRole('button', { name: /^Location ·/ }).click()
  await page.getByLabel('Search public places').fill('Manali Himachal Pradesh')
  await page
    .getByRole('button', { name: /Manali.*Himachal Pradesh/i })
    .first()
    .click({ timeout: 15000 })
  const comparison = page.waitForResponse((r) => r.url().endsWith('/analyze/outdoor') && r.ok())
  await page.getByText('Use this point').click()
  const data: import('../../backend/planning/forecastRanking').AirResult = await (
    await comparison
  ).json()
  expect(data.dataMode).toBe('live')
  await expect(page.getByText(data.reasons[0], { exact: false }).first()).toBeVisible()
  await page.getByText('All 14 complete windows').click()
  const all = page.locator('.air-list tbody tr')
  const format = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 })
  for (const [i, c] of data.candidates.entries()) {
    const cells = all.nth(i).locator('td')
    for (const [j, k] of (
      ['pm25', 'pm10', 'temperature', 'visibility', 'wind', 'precipitation', 'score'] as const
    ).entries()) {
      await expect(cells.nth(j)).toContainText(c[k] === null ? '—' : format.format(c[k]))
    }
  }
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: '.local/qa/manali-air.png' })
  await page.locator('.air-list').screenshot({ path: '.local/qa/manali-windows.png' })
  const best = data.candidates.find((c) => c.id === data.recommendedId)
  console.info('Manali', data.baseline.score, best?.score, data.reasons.join(' '))
})
