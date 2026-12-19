import type { Context } from 'aws-lambda'
import { Dynamo } from './dynamoDatabase'
import { withStore } from '../database/dataStore'
import { runDue } from '../services/monitorScheduler'
export async function handler(_event?: unknown, context?: Context) {
  if (process.env.APP_MODE !== 'aws' || process.env.ENABLE_SCHEDULER !== 'true')
    throw Error('Refresh disabled')
  const count = await withStore(new Dynamo(), () =>
    runDue(Date.now(), 'aws', () => context?.getRemainingTimeInMillis() ?? Infinity),
  )
  console.info(JSON.stringify({ event: 'journeyWatch', count }))
}
