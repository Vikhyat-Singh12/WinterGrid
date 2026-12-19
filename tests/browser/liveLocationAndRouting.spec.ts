import { test, expect } from '@playwright/test'
test('live is the default, with manual selection available when location permission is denied', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await context.clearPermissions()
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())
  await page.addInitScript(() => {
    // Upgrading an old tab must never auto-select a demo profile.
    sessionStorage.setItem('identity', 'admin')
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: (_: unknown, reject: (e: { code: number }) => void) => reject({ code: 1 }),
      },
    })
  })
  await page.goto('/app/travel')
  await expect(page.getByText('Live mode')).toBeVisible()
  await expect(page.getByText('Choose your route')).toBeVisible()
  await expect(page.getByText('Demo data')).toHaveCount(0)
  await page.getByRole('button', { name: /^From ·/ }).click()
  await page.getByRole('button', { name: 'Use my location' }).click()
  await expect(page.getByText(/Location permission denied/)).toBeVisible()
  await expect(page.getByText(/Some map tiles are unavailable/)).toBeVisible()
  expect(
    await page
      .getByRole('dialog', { name: 'Choose From' })
      .evaluate((d) => d.scrollWidth <= d.clientWidth),
  ).toBe(true)
  await page.getByLabel('Search public places').fill('12.974,77.598')
  await page.getByText('Use coordinates', { exact: true }).click()
  await page.getByText('Use this point').click()
  await expect(page.getByRole('button', { name: /^From · 12.974/ })).toBeVisible()
})
test('FogGuard and SmogSense recover from a temporarily unavailable browser position', async ({
  page,
  context,
}) => {
  await context.setGeolocation({ latitude: 19.076, longitude: 72.8777 })
  await context.grantPermissions(['geolocation'])
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())
  await page.route('**/api/v1/analyze/outdoor', (route) => route.abort())
  await page.route('**/api/v1/forecast?**', (route) => route.abort())
  await page.addInitScript(() => {
    const geo = navigator.geolocation
    const locate = geo.getCurrentPosition.bind(geo)
    let first = true
    geo.getCurrentPosition = (accept, reject, options) => {
      if (first || options?.enableHighAccuracy || !options?.maximumAge) {
        first = false
        reject?.({ code: 2 } as GeolocationPositionError)
        return
      }
      locate(accept, reject, options)
    }
  })
  for (const [path, field] of [
    ['/app/travel', 'From'],
    ['/app/air', 'Location'],
  ]) {
    await page.goto(path)
    await page.getByRole('button', { name: field + ' · Search or pin' }).click()
    await page.getByRole('button', { name: 'Use my location' }).click()
    await expect(page.locator('.confirm-point')).toContainText('19.07600,72.87770')
    await page.getByRole('button', { name: 'Use this point' }).click()
    await expect(page.getByRole('button', { name: field + ' · Current location' })).toBeVisible()
  }
})
test('live browser geolocation, real search, draggable pin, routing and forecast evidence', async ({
  page,
  context,
}) => {
  test.skip(process.env.VERIFY_NETWORK !== '1', 'Opt-in public provider requests')
  test.setTimeout(70000)
  await context.setGeolocation({ latitude: 12.9763, longitude: 77.5929 })
  await context.grantPermissions(['geolocation'])
  await page.goto('/app/travel')
  await page.getByRole('button', { name: /^From ·/ }).click()
  await page.getByText('Use my location', { exact: true }).click()
  await expect(page.getByText('Current location', { exact: true })).toBeVisible()
  await page.getByText('Use this point').click()
  await page.getByRole('button', { name: /^To ·/ }).click()
  await page.getByLabel('Search public places').fill('Whitefield Bengaluru')
  await page
    .getByRole('button', { name: /Whitefield/i })
    .first()
    .click({ timeout: 18000 })
  const map = page.getByRole('region', { name: 'Location map' })
  await expect(map.locator('.leaflet-tile-loaded').first()).toBeAttached({ timeout: 12000 })
  await map.click({ position: { x: 285, y: 140 } })
  const pin = map.locator('.chosen-pin')
  await expect(pin).toBeAttached()
  const coordinates = page.locator('.confirm-point b')
  const before = await coordinates.innerText()
  const marker = await pin.boundingBox()
  if (!marker) throw Error('Selected pin missing')
  await page.mouse.move(marker.x + 12, marker.y + 12)
  await page.mouse.down()
  await page.mouse.move(marker.x + 34, marker.y + 20, { steps: 8 })
  await page.mouse.up()
  await expect(coordinates).not.toHaveText(before)
  await page.getByText('Use this point').click()
  await expect(page.getByText(/Passing times/)).toBeVisible({ timeout: 35000 })
  const choices = page.getByRole('region', { name: 'Routes by driving time' }).getByRole('button')
  await expect(choices.first()).toContainText('Fastest')
  const count = await choices.count()
  expect(count).toBeLessThanOrEqual(4)
  if (count > 1) {
    await choices.last().click()
    await expect(choices.last()).toHaveAttribute('aria-pressed', 'true')
    await expect(
      page.getByText('Route ' + String.fromCharCode(64 + count) + ' · Passing times'),
    ).toBeVisible()
  }
  await expect(
    page.getByRole('region', { name: 'Road route map' }).locator('path.leaflet-interactive').first(),
  ).toBeAttached()
  await expect(page.getByText(/OSRM · © OpenStreetMap/).first()).toBeVisible()
  await expect(page.getByText('WinterGrid simulation')).toHaveCount(0)
  await expect(
    page.getByRole('region', { name: 'Road route map' }).locator('.leaflet-tile-loaded').first(),
  ).toBeAttached({ timeout: 12000 })
  await page.waitForTimeout(300)
  await page.screenshot({ path: '.local/qa/live-road.png' })
  if (process.env.WG_ISOLATED_TEST === '1' && process.env.WG_LOCAL_FILE) {
    const target = page.getByRole('button', { name: /^To ·/ })
    const selected = await target.getAttribute('aria-label')
    await page.getByRole('button', { name: 'Sign in to save' }).click()
    const dialog = page.getByRole('dialog', { name: 'Sign in to save' })
    await dialog.getByRole('button', { name: 'Create local account' }).click()
    await dialog.getByLabel('Display name').fill('Traveller')
    await dialog.getByLabel('Username').fill(crypto.randomUUID())
    await dialog.getByLabel('Password').fill(crypto.randomUUID())
    await dialog.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByText('Save plan', { exact: true })).toBeVisible()
    await expect(target).toHaveAttribute('aria-label', selected!)
    await page.getByText('Save plan', { exact: true }).click()
    await page.getByText('Confirm save').click()
    await page.getByText('Saved · View plans').click()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Morning road trip' })).toBeVisible()
  }
})
