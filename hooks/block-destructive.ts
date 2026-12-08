// PreToolUse hook: the patterns from the most-shared "Claude Code deleted my database" hooks
// (gist.github.com/yurukusa/ad27e541769992e9e0cd15c1b487a1d2, hooks 1 and 2), ported from grep -E to Node.
// Wired up in .claude/settings.json as: node hooks/block-destructive.ts
// #region hook
let input = '';
for await (const chunk of process.stdin) input += chunk;
const command: string = JSON.parse(input).tool_input?.command ?? '';

const destructiveSql =
  /DROP\s+(DATABASE|TABLE|SCHEMA)|TRUNCATE\s+TABLE|DELETE\s+FROM\s+\w+\s*(;|\s*$|WHERE\s+(1\s*=\s*1|true))/im;
const destructiveTool =
  /artisan\s+(migrate:fresh|migrate:reset|db:wipe)|manage\.py\s+(flush|sqlflush)|rails?\s+db:(drop|reset)|prisma\s+(migrate\s+reset|db\s+push.*(--force|--accept-data-loss))|drizzle-kit\s+(drop|push.*--force)/im;
const remoteClient = /\b(mysql|psql|mongo(sh)?)\s+.*(-h\s+|--host[= ])/m;

if (destructiveSql.test(command) || destructiveTool.test(command) || remoteClient.test(command)) {
  console.error('Blocked by hooks/block-destructive.ts: destructive database command.');
  process.exit(2); // exit code 2 blocks the call; stderr goes back to the model
}
// #endregion hook
