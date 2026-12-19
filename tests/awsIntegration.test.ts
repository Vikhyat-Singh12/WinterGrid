import { expect, it, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseDocument } from 'yaml'
import { subject } from '../backend/aws/cognitoAuth'
import { transaction } from '../backend/aws/dynamoDatabase'
import { handler } from '../backend/apiRoutes'
import { handler as refresh } from '../backend/aws/scheduledRefresh'
import { notify } from '../backend/aws/snsNotifications'
import { alert } from '../backend/services/savedPlansAndAlerts'
import { store, Memory, setStore, profileKey } from '../backend/database/dataStore'
type Event = Parameters<typeof subject>[0]
afterEach(() => vi.unstubAllEnvs())
it('checks issuer, scope, client and token use after gateway validation', async () => {
  vi.stubEnv('ISSUER', 'test').stubEnv('CLIENT_ID', 'client')
  const claims = {
    token_use: 'access',
    sub: 'abc',
    iss: 'test',
    client_id: 'client',
    scope: 'aws.cognito.signin.user.admin',
  }
  const event = (overrides: Partial<typeof claims>) =>
    ({
      requestContext: { authorizer: { jwt: { claims: { ...claims, ...overrides } } } },
    }) as unknown as Event
  expect(subject(event({}))).toBe('abc')
  for (const x of [{ iss: 'wrong' }, { scope: 'none' }, { client_id: 'other' }, { token_use: 'id' }])
    expect(() => subject(event(x))).toThrow()
  await expect(handler(event({}))).rejects.toThrow('Invalid deployed')
  await expect(refresh()).rejects.toThrow('disabled')
})
it('uses optimistic conditional writes and sparse due index', () => {
  vi.stubEnv('PLANS_TABLE', 'Plans')
  const key = { table: 'Plans' as const, pk: 'USER#1', sk: 'PLAN#2' }
  const changes = transaction([
    { ...key, value: {}, version: 0, due: 1 },
    { ...key, sk: 'PLAN#3', value: {}, version: 1 },
  ])
  expect(changes.TransactItems![0].Put).toMatchObject({
    ConditionExpression: 'attribute_not_exists(pk)',
    Item: { dueKey: 'DUE', due: 1 },
  })
  expect(changes.TransactItems![1].Put).toMatchObject({
    ConditionExpression: '#v = :v',
    Item: { version: 2 },
  })
})
it('checks stack shape and disabled optional services', () => {
  const file = readFileSync('backend/aws/template.yaml', 'utf8')
  expect(parseDocument(file).errors).toHaveLength(0)
  expect(file.match(/Type: AWS::DynamoDB::Table/g)).toHaveLength(4)
  expect(file.match(/Type: AWS::Serverless::Function/g)).toHaveLength(2)
  expect(file.match(/Default: 'false'/g)).toHaveLength(2)
  expect(file).toContain('MaximumRetryAttempts: 0')
  expect(file).toContain('MaximumEventAgeInSeconds: 300')
  expect(file).toContain('aws:SourceAccount: !Ref AWS::AccountId')
  expect(file).toContain('Action: lambda:InvokeFunction')
})
it('email adapter is disabled by default and restricts attempted delivery to a configured opted-in account', async () => {
  setStore(new Memory())
  const item = alert('user', 'test', 'test', '/app', 0)
  await store.commit([{ ...profileKey('user'), value: { emailOptIn: true } }, item])
  const provider = { submit: vi.fn(async () => undefined) }
  await notify([item], provider)
  expect(provider.submit).not.toHaveBeenCalled()
  vi.stubEnv('ENABLE_EMAIL', 'true')
    .stubEnv('APP_MODE', 'aws')
    .stubEnv('TEST_TOPIC_ARN', 'mock')
    .stubEnv('TEST_RECIPIENT_SUB', 'user')
  await notify([item], provider)
  await notify([item], provider)
  expect(provider.submit).toHaveBeenCalledTimes(1)
  expect((await store.get(item))?.value).toMatchObject({ delivery: 'ATTEMPTED' })
})
