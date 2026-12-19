import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

async function register(page: Page) {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())
  await page.goto('/auth')
  await page.getByRole('button', { name: 'Create local account' }).click()
  await page.getByLabel('Display name').fill('Traveller')
  await page.getByLabel('Username').fill(randomUUID())
  await page.getByLabel('Password').fill(randomUUID())
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.waitForURL('**/app')
}

async function selectPoint(page: Page, title: string, coords: string) {
  await page.getByRole('button', { name: new RegExp('^' + title + ' ·') }).click()
  await page.getByLabel('Search public places').fill(coords)
  await page.getByText('Use coordinates', { exact: true }).click()
  await page.getByText('Use this point').click()
}

test('mobile live air planning, saved activity and refreshed account', async ({ page }) => {
  test.skip(
    process.env.WG_ISOLATED_TEST !== '1' ||
      process.env.VERIFY_NETWORK !== '1' ||
      !process.env.WG_LOCAL_FILE,
    'Requires a temporary database and network opt-in',
  )
  test.setTimeout(60000)
  await page.setViewportSize({ width: 390, height: 844 })
  await register(page)
  await page.goto('/app/air')
  await selectPoint(page, 'Location', '-33.8688,151.2093')
  await expect(page.getByText(/Original ·/)).toBeVisible({ timeout: 25000 })
  await expect(page.getByText(/Open-Meteo · CAMS/).first()).toBeVisible()
  await expect(page.locator('.recharts-wrapper')).toHaveCount(4)
  await page.getByText('All 14 complete windows').click()
  const rows = page.locator('.air-list tbody tr')
  await expect(rows).toHaveCount(14)
  await expect(rows.first()).toContainText('Wind speed')
  await expect(rows.first()).toContainText('PM10')
  await expect(rows.first()).toContainText('Precipitation chance')
  expect(
    await rows.evaluateAll((items) => items.every((item) => item.scrollWidth <= item.clientWidth)),
  ).toBe(true)
  await rows.first().screenshot({ path: '.local/qa/air-mobile-window.png' })
  await expect(page.getByText('Demo data')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByText('Save plan', { exact: true }).click()
  await page.getByText('Confirm save').click()
  await page.getByText('Saved · View plans').click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Outdoor activities' })).toBeVisible()
  await page.getByText('Open & edit').click()
  await expect(page.getByText('Update plan')).toBeVisible()
  await expect(page.getByRole('button', { name: /Location · -33.86880,151.20930/ })).toBeVisible()
})

test('home requests local weather automatically and allows switching forecasts', async ({
  page,
  context,
}) => {
  test.skip(process.env.WG_ISOLATED_TEST !== '1', 'Temporary accounts only')
  test.setTimeout(65000)
  await context.setGeolocation({ latitude: 28.61, longitude: 77.21 })
  await context.grantPermissions(['geolocation'])
  const pending = page.waitForResponse((r) =>
    r.url().includes('/forecast?current=1&lat=28.61&lon=77.21'),
  )
  await register(page)
  const response = await pending
  expect(response.ok()).toBeTruthy()
  const data = await response.json()
  expect(data.current.temperature).toEqual(expect.any(Number))
  expect(data.current.pm25).toEqual(expect.any(Number))
  const card = page.getByRole('region', { name: 'Local weather' })
  await expect(card.getByText('Current conditions')).toBeVisible()
  await expect(card.getByRole('heading', { name: /Delhi/i })).toBeVisible({ timeout: 15000 })
  await expect(card.locator('dd')).toHaveCount(8)
  await page.screenshot({ path: '.local/qa/home-current.png' })
  await card.locator('.weather-hours button').nth(1).click()
  await expect(card.getByText(/^Forecast ·/)).toBeVisible()
  await card.getByText('Now', { exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(card.getByText('Current conditions')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: '.local/qa/home-mobile.png' })
  const next = page.waitForResponse((r) => r.url().includes('/forecast?current=1&lat=12.974&lon=77.598'))
  await selectPoint(page, 'Forecast location', '12.974,77.598')
  expect((await next).ok()).toBeTruthy()
  await expect(card.getByText('Current conditions')).toBeVisible()
  await card.getByRole('button', { name: 'My location' }).click()
  await expect(card.getByRole('heading', { name: /Delhi/i })).toBeVisible()
})
test('home location denial keeps manual selection available', async ({ page }) => {
  test.skip(process.env.WG_ISOLATED_TEST !== '1', 'Temporary accounts only')
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: (_: unknown, fail: (e: { code: number }) => void) => fail({ code: 1 }),
      },
    }),
  )
  await register(page)
  await expect(page.getByText(/Location permission denied/)).toBeVisible()
  await page.getByRole('button', { name: /^Forecast location ·/ }).click()
  await expect(page.getByLabel('Search public places')).toBeVisible()
})

test('a late GPS result cannot replace a manually pinned home forecast', async ({ page }) => {
  test.skip(process.env.WG_ISOLATED_TEST !== '1', 'Temporary accounts only')
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: (success: PositionCallback) => {
          window.addEventListener('late-location', () =>
            success({ coords: { latitude: 28.61, longitude: 77.21 } } as GeolocationPosition),
          )
        },
      },
    })
  })
  await register(page)
  await expect(page.getByText(/Finding your location/)).toBeVisible()
  await selectPoint(page, 'Forecast location', '12.974,77.598')
  const region = page.getByRole('region', { name: 'Local weather' })
  await expect(region.getByText('Current conditions')).toBeVisible({ timeout: 16000 })
  await page.evaluate(() => window.dispatchEvent(new Event('late-location')))
  await expect(region.getByRole('heading', { name: /Bengaluru|Bangalore/i })).toBeVisible({
    timeout: 15000,
  })
})

test('manual forecast survives reload and a failed fix until a successful device selection', async ({
  page,
}) => {
  test.skip(process.env.WG_ISOLATED_TEST !== '1', 'Temporary accounts only')
  // Control only the GPS and external provider responses. The actual local account saves the preference.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: (
          accept: PositionCallback,
          fail: PositionErrorCallback,
          options: PositionOptions,
        ) => {
          const call = Number(sessionStorage.getItem('gpsCalls')) + 1
          sessionStorage.setItem('gpsCalls', String(call))
          // Simulate a temporary provider error followed by a standard position.
          if (sessionStorage.getItem('blockFix') || call % 2 === 1 || options.enableHighAccuracy)
            fail({ code: 2 } as GeolocationPositionError)
          else accept({ coords: { latitude: 28.61, longitude: 77.21 } } as GeolocationPosition)
        },
      },
    })
  })
  const calls = () => page.evaluate(() => Number(sessionStorage.getItem('gpsCalls')))
  await page.route('**/api/v1/locality?**', (route) =>
    route.fulfill({
      json: { name: route.request().url().includes('28.61') ? 'New Delhi' : 'Bengaluru' },
    }),
  )
  await page.route('**/api/v1/forecast?**', (route) =>
    route.fulfill({ json: { source: 'Test forecast', hours: [], quality: 'missing' } }),
  )
  await page.route('**/api/v1/places?**', (route) =>
    route.fulfill({ json: [{ lat: 13.002, lon: 77.612, name: 'Bengaluru Park' }] }),
  )
  await register(page)
  const card = page.getByRole('region', { name: 'Local weather' })
  const title = (name: string) => card.getByRole('heading', { name, exact: true })
  const picker = page.getByRole('button', { name: /^Forecast location ·/ })
  const saved = card.getByText(/Saved for your account/)
  await expect(title('New Delhi')).toBeVisible()
  expect(await calls()).toBe(2)
  await picker.click()
  await page.getByLabel('Search public places').fill('Bengaluru Park')
  await page.getByRole('button', { name: 'Bengaluru Park' }).click()
  await page.getByText('Use this point').click()
  await expect(saved).toBeVisible()
  await page.reload()
  await expect(title('Bengaluru Park')).toBeVisible()
  expect(await calls()).toBe(2)
  await page.evaluate(() => sessionStorage.setItem('blockFix', '1'))
  await card.getByRole('button', { name: 'My location' }).click()
  await expect(card.getByText(/Keeping your selected location/)).toBeVisible()
  await expect(title('Bengaluru Park')).toBeVisible()
  expect(await calls()).toBe(4)
  await page.reload()
  await expect(title('Bengaluru Park')).toBeVisible()
  expect(await calls()).toBe(4)
  await page.evaluate(() => sessionStorage.removeItem('blockFix'))
  await picker.click()
  await page.getByRole('button', { name: 'Use my location' }).click()
  await expect(page.getByText('Current location', { exact: true })).toBeVisible()
  await page.getByText('Use this point').click()
  await expect(title('New Delhi')).toBeVisible()
  await expect(card.getByText('Saving forecast preference…')).toHaveCount(0)
  await page.reload()
  await expect(title('New Delhi')).toBeVisible()
  expect(await calls()).toBe(8)
})
