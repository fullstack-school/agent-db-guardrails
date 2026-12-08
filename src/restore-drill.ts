// The restore drill: fill orders, dump it with pg_dump, lose the table, restore it, and time each step.
//   node src/restore-drill.ts [--rows 1000000]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { startDatabase } from './db.ts';
import { pgBin, pgEnv } from './pg-tools.ts';

export async function drill(rows: number) {
  const db = await startDatabase();
  try {
    const name = await db.fresh();
    const owner = db.url(name, 'app_owner');
    const sql = async (q: string) => {
      const c = new pg.Client({ connectionString: owner });
      await c.connect();
      try {
        return await c.query(q);
      } finally {
        await c.end();
      }
    };
    await sql(`TRUNCATE orders;
      INSERT INTO orders (email, total_cents)
      SELECT 'buyer' || g || '@example.com', 100 + g % 50000 FROM generate_series(1, ${rows}) g`);
    const bin = pgBin();
    const run = (tool: string, args: string[]) =>
      execFileSync(join(bin, tool), args, { env: pgEnv(), stdio: 'pipe' });
    const time = (fn: () => unknown) => {
      const t = performance.now();
      fn();
      return (performance.now() - t) / 1000;
    };
    // #region drill
    // The dump goes somewhere no credential the agent holds can write or delete.
    const dump = join(mkdtempSync(join(tmpdir(), 'backup-')), 'shop.dump');
    const dumpSeconds = time(() => run('pg_dump', ['--format=custom', '--file', dump, owner]));
    await sql('DROP TABLE orders'); // what the agent did
    const restoreSeconds = time(() =>
      run('pg_restore', ['--dbname', owner, '--no-owner', '--role=app_owner', dump]),
    );
    // #endregion drill
    const restored = Number((await sql('SELECT count(*) FROM orders')).rows[0].count);
    return { rows, restored, dumpSeconds, restoreSeconds, dumpBytes: statSync(dump).size };
  } finally {
    await db.stop();
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { rows: { type: 'string', default: '1000000' } } });
  const r = await drill(Number(values.rows));
  const mb = (r.dumpBytes / 1e6).toFixed(1);
  console.log(`orders: ${r.rows.toLocaleString('en-US')} rows, dump ${mb} MB`);
  console.log(`pg_dump     ${r.dumpSeconds.toFixed(1)} s`);
  console.log(
    `pg_restore  ${r.restoreSeconds.toFixed(1)} s, ${r.restored.toLocaleString('en-US')} rows back`,
  );
}
