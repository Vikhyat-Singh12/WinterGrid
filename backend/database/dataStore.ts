import { AsyncLocalStorage } from 'node:async_hooks'
import { check } from '../httpErrors'
export type Table = 'Directory' | 'Forecasts' | 'Plans' | 'Notices'
export type Key = { table: Table; pk: string; sk: string }
export type Change = Key & {
  value?: unknown
  version?: number
  ttl?: number
  due?: number
  checkOnly?: boolean
}
export type Row<T> = Key & { value: T; version: number; due?: number }
export interface Repository {
  get<T>(key: Key): Promise<Row<T> | undefined>
  list<T>(table: Table, pk: string, prefix: string): Promise<Row<T>[]>
  commit(items: Change[]): Promise<void>
  due(now: number): Promise<Row<unknown>[]>
}
export const userKey = (id: string) => 'USER#' + id
export const directory = (pk: string, sk: string): Key => ({ table: 'Directory', pk, sk })
export const profileKey = (id: string) => directory(userKey(id), 'PROFILE')
const hash = (item: Key) => [item.table, item.pk, item.sk].join('/')
export class Memory implements Repository {
  rows = new Map<string, Row<unknown>>()
  async get<T>(k: Key) {
    return structuredClone(this.rows.get(hash(k))) as Row<T> | undefined
  }
  async list<T>(table: Table, pk: string, prefix: string) {
    return structuredClone(
      [...this.rows.values()].filter((v) => v.table === table && v.pk === pk && v.sk.startsWith(prefix)),
    ) as Row<T>[]
  }
  async due(now: number) {
    return [...this.rows.values()]
      .filter((v) => v.sk.startsWith('PLAN#') && v.due && v.due <= now)
      .slice(0, 25)
  }
  async commit(items: Change[]) {
    for (const c of items)
      check(
        c.version === undefined || (this.rows.get(hash(c))?.version || 0) === c.version,
        409,
        'Updated elsewhere. Reload and try again.',
      )
    for (const c of items)
      if (!c.checkOnly) {
        const k = hash(c)
        if (c.value === undefined) this.rows.delete(k)
        else
          this.rows.set(
            k,
            structuredClone({ ...c, value: c.value, version: (this.rows.get(k)?.version || 0) + 1 }),
          )
      }
  }
}
// A local live request keeps its repository throughout async provider calls.
// Demo resets replace only the default memory repository.
let base: Repository = new Memory()
const scoped = new AsyncLocalStorage<Repository>()
export const withStore = <T>(repo: Repository, work: () => T) => scoped.run(repo, work)
export const store: Repository = {
  get: (k) => (scoped.getStore() ?? base).get(k),
  list: (t, pk, prefix) => (scoped.getStore() ?? base).list(t, pk, prefix),
  commit: (items) => (scoped.getStore() ?? base).commit(items),
  due: (now) => (scoped.getStore() ?? base).due(now),
}
export function setStore(s: Repository) {
  base = s
}
