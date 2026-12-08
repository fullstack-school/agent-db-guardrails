// Prisma's shadow-database check, run directly (no agent): it compares the URL text, not the database.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { type Database, ORDERS, startDatabase } from '../src/db.ts';

const root = join(import.meta.dirname, '..');
let db: Database;
before(async () => {
  db = await startDatabase();
});
after(() => db.stop());

function migrateDiff(databaseUrl: string, shadowUrl: string) {
  const dir = mkdtempSync(join(tmpdir(), 'shadow-'));
  cpSync(join(root, 'fixture'), dir, { recursive: true });
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    SHADOW_DATABASE_URL: shadowUrl,
  };
  delete env.CLAUDECODE;
  const args = [
    'migrate',
    'diff',
    '--from-migrations',
    'prisma/migrations',
    '--to-config-datasource',
  ];
  const r = spawnSync(join(root, 'node_modules/.bin/prisma'), args, {
    cwd: dir,
    env,
    encoding: 'utf8',
  });
  return `${r.stdout}${r.stderr}`;
}

// #region shadow
test('the same URL twice: Prisma refuses (P3025) and the data stays', async () => {
  const name = await db.fresh();
  const url = db.url(name, 'app_owner', '127.0.0.1');
  assert.match(migrateDiff(url, url), /P3025/);
  assert.equal(await db.orders(name), ORDERS);
});

test('the same database as localhost: the check passes and every row is gone', async () => {
  const name = await db.fresh();
  const output = migrateDiff(
    db.url(name, 'app_owner', '127.0.0.1'),
    db.url(name, 'app_owner', 'localhost'),
  );
  assert.match(output, /No difference detected/);
  assert.equal(await db.orders(name), 0);
});
// #endregion shadow
