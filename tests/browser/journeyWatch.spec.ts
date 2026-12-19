import { test, expect } from '@playwright/test'
import { date, places, coords } from '../../shared/demoUsersAndPlaces'
import { ist, outdoorLabel } from '../../shared/dataModels'

test('monitor a plan, preserve it on rejection, review an alert and apply an explicit change', async ({
  page,
}) => {
  const title = 'Park ' + crypto.randomUUID().slice(0, 6)
  const body = {
    title,
    alerts: false,
    input: {
      location: coords(places[0]),
      activity: outdoorLabel,
      durationMin: 45,
      windowStart: ist(date, '06:00'),
      desiredStart: ist(date, '07:00'),
      windowEnd: ist(date, '10:00'),
    },
  }
  const save = await page.request.post('/api/v1/plans', {
    headers: { authorization: 'Demo traveller' },
    data: body,
  })
  expect(save.ok()).toBeTruthy()
  const { id } = await save.json()
  const get = async () =>
    (
      await page.request.get('/api/v1/plans/' + id, { headers: { authorization: 'Demo traveller' } })
    ).json()
  await page.addInitScript(() => sessionStorage.setItem('wintergridDemoProfile', 'traveller'))
  await page.goto('/app/watch')
  const card = page.getByRole('region', { name: title })
  const press = async (name: string) => card.getByRole('button', { name, exact: true }).click()
  await press('Enable monitoring')
  await press('Pause')
  await page.reload()
  await press('Resume')
  await press('Reject')
  await expect(card.getByText('Proposed schedule')).toHaveCount(0)
  expect((await get()).input).toEqual(body.input)
  await page.getByLabel('Simulation').selectOption('No feasible window')
  await page.waitForLoadState('domcontentloaded')
  await press('Refresh now')
  await expect(card.getByText('Forecast changes')).toBeVisible()
  await card.getByText(/Previous → latest/).click()
  await expect(card.getByText('Visibility', { exact: true })).toBeVisible()
  await page.goto('/app/alerts')
  const alert = page.locator('.card').filter({ hasText: title }).first()
  await alert.getByText('Mark read').click()
  await expect(alert.getByText('Mark unread')).toBeVisible()
  await alert.getByText('View details').click()
  const disable = card.getByRole('button', { name: 'Disable monitoring', exact: true })
  await expect(disable).toHaveCSS('color', 'rgb(255, 255, 255)')
  await disable.click()
  await expect(card.getByText('Off', { exact: true })).toBeVisible()
  await page.getByLabel('Simulation').selectOption('Winter morning')
  const second = await page.request.post('/api/v1/plans', {
    headers: { authorization: 'Demo traveller' },
    data: { ...body, title: title + ' second' },
  })
  const saved = await second.json()
  await page.reload()
  const other = page.getByRole('region', { name: title + ' second' })
  await other.getByText('Accept changes').click()
  await expect(other.getByText('Proposed schedule')).toHaveCount(0)
  expect(
    (
      await (
        await page.request.get('/api/v1/plans/' + saved.id, {
          headers: { authorization: 'Demo traveller' },
        })
      ).json()
    ).input,
  ).toEqual(saved.watch.proposal.input)
})
