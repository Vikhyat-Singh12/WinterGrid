import type { Context } from 'aws-lambda'
import { Dynamo } from './dynamoDatabase'
import { store, withStore } from '../database/dataStore'
import { runDueSummary, withRefreshLock } from '../services/monitorScheduler'
export async function runScheduledRefresh(now = Date.now(), timeLeft = () => Infinity) {
  // Fast idle exit avoids lock writes when no plans are due on this tick.
  const pending = await store.due(now)
  if (!pending.length) {
    const empty = { due: 0, checked: 0, skipped: 'empty' as const }
    console.info(JSON.stringify({ event: 'journeyWatch', ...empty }))
    return empty
  }
  const outcome = await withRefreshLock(now, () => runDueSummary(now, 'aws', timeLeft))
  if (!outcome.locked) {
    const skipped = { skipped: 'locked' as const }
    console.info(JSON.stringify({ event: 'journeyWatch', ...skipped }))
    return skipped
  }
  console.info(JSON.stringify({ event: 'journeyWatch', ...outcome.result }))
  return outcome.result
}
export async function handler(_event?: unknown, context?: Context) {
  if (process.env.APP_MODE !== 'aws' || process.env.ENABLE_SCHEDULER !== 'true')
    throw Error('Refresh disabled')
  await withStore(new Dynamo(), () =>
    runScheduledRefresh(Date.now(), () => context?.getRemainingTimeInMillis() ?? Infinity),
  )
}
