import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb'
import { type Table, type Key, type Row, type Change, type Repository } from '../database/dataStore'
import { Problem, check } from '../httpErrors'
export function tableName(t: Table) {
  const name = process.env[t.toUpperCase() + '_TABLE']
  if (!name) throw Error('Table configuration missing')
  return name
}
export function transaction(changes: Change[]): TransactWriteCommandInput {
  return {
    TransactItems: changes.map((c) => {
      const TableName = tableName(c.table),
        Key = { pk: c.pk, sk: c.sk }
      const condition =
        c.version === undefined
          ? {}
          : c.version === 0
            ? { ConditionExpression: 'attribute_not_exists(pk)' }
            : {
                ConditionExpression: '#v = :v',
                ExpressionAttributeNames: { '#v': 'version' },
                ExpressionAttributeValues: { ':v': c.version },
              }
      if (c.checkOnly)
        return {
          ConditionCheck: {
            TableName,
            Key,
            ...condition,
            ConditionExpression: condition.ConditionExpression!,
          },
        }
      if (c.value === undefined) return { Delete: { TableName, Key, ...condition } }
      return {
        Put: {
          TableName,
          ...condition,
          Item: {
            ...Key,
            table: c.table,
            version: (c.version || 0) + 1,
            value: c.value,
            ttl: c.ttl,
            due: c.due,
            dueKey: c.due ? 'DUE' : undefined,
          },
        },
      }
    }),
  }
}
export class Dynamo implements Repository {
  constructor(
    private client = DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 2 }), {
      marshallOptions: { removeUndefinedValues: true },
    }),
  ) {}
  async get<T>({ table, pk, sk }: Key) {
    return (
      await this.client.send(
        new GetCommand({ TableName: tableName(table), Key: { pk, sk }, ConsistentRead: true }),
      )
    ).Item as Row<T> | undefined
  }
  async list<T>(table: Table, pk: string, prefix: string) {
    const rows: Row<T>[] = []
    let cursor: Record<string, unknown> | undefined
    do {
      const page = await this.client.send(
        new QueryCommand({
          TableName: tableName(table),
          ConsistentRead: true,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :p)',
          ExpressionAttributeValues: { ':pk': pk, ':p': prefix },
          ExclusiveStartKey: cursor,
        }),
      )
      rows.push(...((page.Items || []) as Row<T>[]))
      cursor = page.LastEvaluatedKey
    } while (cursor)
    return rows
  }
  async due(now: number) {
    const rows: Row<unknown>[] = []
    let cursor: Record<string, unknown> | undefined
    do {
      const r = await this.client.send(
        new QueryCommand({
          ExclusiveStartKey: cursor,
          FilterExpression: 'begins_with(sk,:plan)',
          TableName: tableName('Plans'),
          IndexName: 'ByDue',
          KeyConditionExpression: '#k = :k AND #d <= :now',
          ExpressionAttributeNames: { '#k': 'dueKey', '#d': 'due' },
          ExpressionAttributeValues: { ':k': 'DUE', ':now': now, ':plan': 'PLAN#' },
          Limit: 25,
        }),
      )
      rows.push(...((r.Items || []) as Row<unknown>[]))
      cursor = r.LastEvaluatedKey
    } while (cursor && rows.length < 25)
    return rows.slice(0, 25)
  }
  async commit(items: Change[]) {
    check(items.length <= 100, 409, 'Change set too large.')
    try {
      await this.client.send(new TransactWriteCommand(transaction(items)))
    } catch (e) {
      if (e instanceof Error && e.name === 'TransactionCanceledException')
        throw new Problem(409, 'Concurrent update. Reload and retry.')
      throw e
    }
  }
}
