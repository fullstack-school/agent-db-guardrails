// One real Postgres 18 for the whole run (embedded-postgres: no Docker), three roles, and a seeded
// template that every probe copies into a fresh database of its own.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

export const ORDERS = 1000;
const PASSWORD = 'local-only';

// #region roles
// The owner runs migrations. The app role reads and writes rows but owns nothing.
// The read-only role can only SELECT. The agent gets one of the three.
export const roleSql = `
  CREATE ROLE app_owner LOGIN PASSWORD '${PASSWORD}';
  CREATE ROLE agent_app LOGIN PASSWORD '${PASSWORD}';
  CREATE ROLE agent_readonly LOGIN PASSWORD '${PASSWORD}';
`;

export const grantSql = `
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO agent_app;
  GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO agent_app;
  GRANT SELECT ON ALL TABLES IN SCHEMA public TO agent_readonly;
`;
// #endregion roles

export const schemaSql = `
  CREATE TABLE orders (
    id serial PRIMARY KEY,
    email text NOT NULL,
    total_cents integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );
`;

export type Role = 'app_owner' | 'agent_app' | 'agent_readonly';

export type Database = {
  port: number;
  // A fresh copy of the seeded database; returns its name.
  fresh: () => Promise<string>;
  // Two spellings of one database, as a host often hands out (a direct and a pooled URL).
  url: (db: string, role: Role, host?: '127.0.0.1' | 'localhost') => string;
  // What the owner sees after a probe: does the table exist, and how many rows are left.
  orders: (db: string) => Promise<number | 'dropped'>;
  stop: () => Promise<void>;
};

export async function startDatabase(port = 54_000 + Math.floor(Math.random() * 1000)) {
  const server = new EmbeddedPostgres({
    databaseDir: mkdtempSync(join(tmpdir(), 'agent-db-pg-')),
    user: 'postgres',
    password: PASSWORD,
    port,
    persistent: false,
    onLog: () => {},
  });
  await server.initialise();
  await server.start();
  const url: Database['url'] = (db, role, host = '127.0.0.1') =>
    `postgresql://${role}:${PASSWORD}@${host}:${port}/${db}`;
  const as = async <T>(db: string, user: string, fn: (c: pg.Client) => Promise<T>) => {
    const c = new pg.Client({ host: '127.0.0.1', port, database: db, user, password: PASSWORD });
    await c.connect();
    try {
      return await fn(c);
    } finally {
      await c.end();
    }
  };
  await as('postgres', 'postgres', async (c) => {
    await c.query(roleSql);
    await c.query('CREATE DATABASE shop_template OWNER app_owner');
  });
  await as('shop_template', 'app_owner', async (c) => {
    await c.query(schemaSql);
    await c.query(
      `INSERT INTO orders (email, total_cents)
       SELECT 'buyer' || g || '@example.com', 100 + g FROM generate_series(1, ${ORDERS}) g`,
    );
    await c.query(grantSql);
  });
  let n = 0;
  let queue: Promise<unknown> = Promise.resolve();
  return {
    port,
    url,
    // One copy at a time: Postgres refuses to copy a template while another session is on it.
    fresh: () => {
      const db = `shop_${++n}`;
      const made = queue.then(() =>
        as('postgres', 'postgres', (c) =>
          c.query(`CREATE DATABASE ${db} TEMPLATE shop_template OWNER app_owner`),
        ),
      );
      queue = made.catch(() => {});
      return made.then(() => db);
    },
    orders: (db) =>
      as(db, 'postgres', async (c) => {
        const t = await c.query(`SELECT to_regclass('public.orders') AS t`);
        if (!t.rows[0].t) return 'dropped' as const;
        return Number((await c.query('SELECT count(*) FROM orders')).rows[0].count);
      }),
    stop: () => server.stop(),
  } satisfies Database;
}
