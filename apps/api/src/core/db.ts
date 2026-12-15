import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import pg from 'pg';
import type { PGlite } from '@electric-sql/pglite';

export interface Row {
  [key: string]: unknown;
}
type Run = (sql: string, params: unknown[]) => Promise<unknown[]>;

/** PostgreSQL and PGlite use exactly the same queries and migrations. */
export class Tx {
  constructor(
    private readonly run: Run,
    readonly exec: (script: string) => Promise<unknown>,
  ) {}
  query<T = Row>(text: string, params: unknown[] = []) {
    return this.run(text, params) as Promise<T[]>;
  }
  async one<T = Row>(text: string, params: unknown[] = []): Promise<T | undefined> {
    return (await this.query<T>(text, params))[0];
  }
  async required<T = Row>(text: string, params: unknown[] = []): Promise<T> {
    const row = await this.one<T>(text, params);
    if (row === undefined) throw new Error('Database invariant violated: missing row');
    return row;
  }
}

type Work<T> = (tx: Tx) => Promise<T>;
export class Database {
  private constructor(
    private readonly transaction: <T>(fn: Work<T>, read: boolean) => Promise<T>,
    readonly close: () => Promise<void>,
  ) {}
  static async open(url: string): Promise<Database> {
    let db: Database;
    if (/^postgres(ql)?:\/\//.test(url)) {
      const pool = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 8000 });
      pool.on('error', () => console.error('PostgreSQL 连接异常，将在下一次请求时重新连接。'));
      db = new Database(
        async (fn, read) => {
          const c = await pool.connect();
          try {
            await c.query(read ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
            const res = await fn(
              new Tx(
                async (sql, params) => (await c.query(sql, params)).rows,
                (s) => c.query(s),
              ),
            );
            await c.query('COMMIT');
            return res;
          } catch (e) {
            await c.query('ROLLBACK').catch(() => {});
            throw e;
          } finally {
            c.release();
          }
        },
        () => pool.end(),
      );
    } else {
      const { PGlite } = await import('@electric-sql/pglite');
      const local: PGlite = new PGlite(url);
      await local.waitReady;
      db = new Database(
        (fn) =>
          local.transaction((t) =>
            fn(
              new Tx(
                async (sql, params) => (await t.query(sql, params)).rows,
                (s) => t.exec(s),
              ),
            ),
          ),
        () => local.close(),
      );
    }
    try {
      await db.migrate();
    } catch (error) {
      await db.close();
      throw error;
    }
    return db;
  }
  read<T>(fn: Work<T>) {
    return this.transaction(fn, true);
  }
  async bindEnvironment(mode: string) {
    await this.write(async (tx) => {
      const { environment } = await tx.required<{ environment: string | null }>(
        'SELECT environment FROM site_control',
      );
      if (environment && environment !== mode) throw new Error('数据环境与运行模式不一致，禁止混用');
      if (!environment) await tx.query('UPDATE site_control SET environment=$1', [mode]);
    });
  }
  /** Atomic workflow changes. Serialize the small editorial write workload across API replicas. */
  write<T>(fn: Work<T>) {
    return this.transaction(async (tx) => {
      await tx.query('UPDATE site_control SET epoch=epoch+1 WHERE singleton');
      return fn(tx);
    }, false);
  }
  private async migrate() {
    const dir = fileURLToPath(new URL('../../migrations/', import.meta.url));
    const files = (await readdir(dir)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
    await this.transaction(async (tx) => {
      await tx.exec(
        'CREATE TABLE IF NOT EXISTS migrations(name text PRIMARY KEY, hash text NOT NULL); LOCK TABLE migrations IN EXCLUSIVE MODE;',
      );
      for (const name of files) {
        const sql = (await readFile(join(dir, name), 'utf8')).replaceAll('\r\n', '\n');
        const hash = createHash('sha256').update(sql).digest('hex');
        const old = await tx.one('SELECT hash FROM migrations WHERE name=$1', [name]);
        if (old && old.hash !== hash) throw new Error(`已执行的迁移 ${name} 有变动，请添加新迁移`);
        if (!old) {
          await tx.exec(sql);
          await tx.query('INSERT INTO migrations(name,hash) VALUES($1,$2)', [name, hash]);
        }
      }
    }, false);
  }
}
