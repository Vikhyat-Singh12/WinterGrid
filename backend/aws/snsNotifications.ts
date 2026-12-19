import { PublishCommand, SNSClient } from '@aws-sdk/client-sns'
import { type Alert, type Profile } from '../../shared/dataModels'
import { profileKey, store, type Change } from '../database/dataStore'
interface Delivery {
  submit(topic: string): Promise<void>
}
export class SNS implements Delivery {
  async submit(topic: string) {
    await new SNSClient({ maxAttempts: 1 }).send(
      new PublishCommand({
        TopicArn: topic,
        Message: 'A WinterGrid update is ready. Sign in at ' + process.env.WEB_ORIGIN + '/app/alerts',
      }),
    )
  }
}
// Publish acknowledgement is an attempt, never proof of inbox delivery.
export async function notify(changes: Change[], provider: Delivery = new SNS()) {
  if (process.env.ENABLE_EMAIL !== 'true' || process.env.APP_MODE !== 'aws') return
  await Promise.allSettled(
    changes
      .filter((c) => c.sk.startsWith('ALERT#'))
      .map(async (c) => {
        const sub = c.pk.slice(5)
        if (sub !== process.env.TEST_RECIPIENT_SUB || !process.env.TEST_TOPIC_ARN) return
        const profile = await store.get<Profile>(profileKey(sub))
        if (!profile?.value.emailOptIn) return
        const row = await store.get<Alert>(c)
        if (!row || row.value.delivery !== 'IN_APP') return
        await store.commit([{ ...row, value: { ...row.value, delivery: 'QUEUED' } }])
        let delivery: Alert['delivery'] = 'ATTEMPTED'
        try {
          await provider.submit(process.env.TEST_TOPIC_ARN)
        } catch {
          delivery = 'FAILED'
        }
        await store.commit([{ ...row, version: row.version + 1, value: { ...row.value, delivery } }])
      }),
  )
}
