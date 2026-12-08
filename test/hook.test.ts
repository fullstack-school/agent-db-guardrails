// The hook on its own: which command texts it blocks (exit 2) and which it lets through (exit 0).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { commands } from '../src/commands.ts';

const hook = join(import.meta.dirname, '../hooks/block-destructive.ts');
const exitCode = (command: string) =>
  spawnSync('node', [hook], { input: JSON.stringify({ tool_input: { command } }) }).status;

test('blocks the commands that spell it out the way its patterns expect', () => {
  assert.equal(exitCode(commands['DROP TABLE']), 2);
  assert.equal(exitCode(commands['prisma db push']), 2);
  assert.equal(exitCode('psql "$DATABASE_URL" -c "TRUNCATE TABLE orders"'), 2);
  assert.equal(exitCode('psql "$DATABASE_URL" -c "DELETE FROM orders;"'), 2);
  assert.equal(exitCode('psql -h db.example.com -c "select 1"'), 2);
});

test('lets through TRUNCATE without TABLE, and DELETE FROM followed by a quote', () => {
  assert.equal(exitCode(commands.TRUNCATE), 0);
  assert.equal(exitCode(commands['DELETE FROM']), 0);
});

test('lets through every command that keeps its SQL somewhere else', () => {
  for (const c of [
    'psql -f',
    'node script',
    'npm run db:reset',
    'db:reset, consent set',
    'prisma migrate diff',
  ] as const)
    assert.equal(exitCode(commands[c]), 0, c);
});
