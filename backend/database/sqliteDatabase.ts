import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, chmodSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { check } from '../httpErrors'
import { type Repository, type Key, type Row, type Change, type Table } from './dataStore'

/** Local-only database. Uses the same compare-and-write semantics as DynamoDB. */
export class LocalDatabase implements Repository {
  private db: DatabaseSync
  constructor(file = resolve('.local/private/live.sqlite')) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(file)
    if (file !== ':memory:') chmodSync(file, 0o600)
    this.db.exec(`PRAGMA busy_timeout = 3000;
 CREATE TABLE IF NOT EXISTS records(
 bucket TEXT, pk TEXT, sk TEXT, version INTEGER NOT NULL, value TEXT NOT NULL,
 due INTEGER, ttl INTEGER, PRIMARY KEY(bucket,pk,sk));
 CREATE INDEX IF NOT EXISTS checks ON records(due) WHERE due IS NOT NULL;
 CREATE INDEX IF NOT EXISTS expiry ON records(ttl) WHERE ttl IS NOT NULL;`)
    this.purge()
  }
  private purge() {
    this.db.prepare('DELETE FROM records WHERE ttl <= ?').run(Math.floor(Date.now() / 1000))
  }
  private read<T>(where: string, ...params: (string | number)[]) {
    const rows = this.db.prepare('SELECT * FROM records WHERE ' + where).all(...params)
    return rows.map(
      (r) =>
        ({
          table: r.bucket as Table,
          pk: String(r.pk),
          sk: String(r.sk),
          version: Number(r.version),
          value: JSON.parse(String(r.value)) as T,
          due: r.due == null ? undefined : Number(r.due),
        }) satisfies Row<T>,
    )
  }
  async get<T>(k: Key) {
    return this.read<T>(
      'bucket=? AND pk=? AND sk=? AND (ttl IS NULL OR ttl>?)',
      k.table,
      k.pk,
      k.sk,
      Math.floor(Date.now() / 1000),
    )[0]
  }
  async list<T>(table: Table, pk: string, prefix: string) {
    return this.read<T>(
      'bucket=? AND pk=? AND substr(sk,1,length(?))=? AND (ttl IS NULL OR ttl>?) ORDER BY sk',
      table,
      pk,
      prefix,
      prefix,
      Math.floor(Date.now() / 1000),
    )
  }
  async due(now: number) {
    return this.read<unknown>(
      "bucket='Plans' AND sk LIKE 'PLAN#%' AND due<=? ORDER BY due LIMIT 25",
      now,
    )
  }
  async commit(changes: Change[]) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.purge()
      const version = this.db.prepare('SELECT version FROM records WHERE bucket=? AND pk=? AND sk=?')
      const put = this.db.prepare('INSERT OR REPLACE INTO records VALUES(?,?,?,?,?,?,?)')
      const remove = this.db.prepare('DELETE FROM records WHERE bucket=? AND pk=? AND sk=?')
      for (const c of changes) {
        const args = [c.table, c.pk, c.sk]
        const actual = Number(version.get(...args)?.version ?? 0)
        check(
          c.version === undefined || c.version === actual,
          409,
          'Updated elsewhere. Reload and try again.',
        )
        if (c.checkOnly) continue
        if (c.value === undefined) remove.run(...args)
        else put.run(...args, actual + 1, JSON.stringify(c.value), c.due ?? null, c.ttl ?? null)
      }
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  close() {
    this.db.close()
  }
}
