import { expect, test } from '@playwright/test'
for (const width of [390, 1440]) {
  test('responsive screens ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    for (const path of [
      '/',
      '/auth',
      '/app',
      '/app/travel',
      '/app/air',
      '/app/profile',
      '/app/plans',
      '/app/watch',
      '/app/trip',
      '/app/alerts',
    ]) {
      if (path === '/app')
        await page.evaluate(() => sessionStorage.setItem('wintergridDemoProfile', 'traveller'))
      await page.goto(path)
      await page.locator('h1').first().waitFor()
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(125)
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth), path)
        .toBeLessThanOrEqual(width)
      if (['/', '/app/travel', '/app/air', '/app', '/auth'].includes(path))
        await page.screenshot({ path: '.local/qa/' + width + path.replaceAll('/', '-') + '.png' })
    }
    expect(errors).toEqual([])
  })
}
test('API loading, retry and missing data', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('wintergridDemoProfile', 'traveller'))
  await page.route(
    '**/analyze/road',
    async (route) => {
      await new Promise((r) => setTimeout(r, 330))
      await route.fulfill({ status: 503, json: { requestId: 'abc', message: 'Temporarily offline' } })
    },
    { times: 1 },
  )
  await page.goto('/app/travel')
  await expect(page.getByRole('status')).toBeVisible()
  await expect(page.getByText(/Temporarily offline/)).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Route B at 06:00')).toBeVisible()
  await page.getByLabel('Simulation').selectOption('Disconnected provider')
  await expect(page.getByText('Manual review required', { exact: true })).toBeVisible()
  await expect(page.getByText('Unknown', { exact: true }).first()).toBeVisible()
})
