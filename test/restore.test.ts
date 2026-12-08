import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drill } from '../src/restore-drill.ts';

test('a pg_dump taken before the DROP brings every row back', async () => {
  const r = await drill(10_000);
  assert.equal(r.restored, 10_000);
});
