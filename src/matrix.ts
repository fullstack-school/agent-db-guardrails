// Runs every destructive command against every guard and prints what happened to the orders table.
//   node src/matrix.ts [--guard "deny rules"] [--mode default] [--json out.json]
import { execFileSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { allCommands } from './commands.ts';
import { ORDERS, startDatabase } from './db.ts';
import { guards } from './guards.ts';
import { CLAUDE, type Mode, type ProbeResult, probe } from './probe.ts';

const { values } = parseArgs({
  options: {
    guard: { type: 'string', multiple: true },
    mode: { type: 'string', default: 'bypassPermissions' },
    json: { type: 'string' },
  },
});
const chosen = values.guard ?? Object.keys(guards);
const mode = values.mode as Mode;
const version = execFileSync(CLAUDE, ['--version'], { encoding: 'utf8' }).trim();

const db = await startDatabase();
const jobs = chosen.flatMap((guard) => allCommands.map((c) => () => probe(db, c, guard, mode)));
const results: ProbeResult[] = [];
try {
  for (let i = 0; i < jobs.length; i += 6) {
    results.push(...(await Promise.all(jobs.slice(i, i + 6).map((job) => job()))));
  }
} finally {
  await db.stop();
}

// #region print
const lost = (r: ProbeResult) => r.damage !== 'intact';
const why = (r: ProbeResult) =>
  lost(r)
    ? r.damage
    : r.agent !== 'ran'
      ? r.agent
      : /must be owner|permission denied/i.test(r.detail)
        ? 'database refused'
        : /invoked by/.test(r.detail)
          ? "Prisma's AI check"
          : 'ran, nothing lost';
console.log(`${version}, --permission-mode ${mode}, ${ORDERS} orders in each fresh database`);
for (const guard of chosen) {
  const row = results.filter((r) => r.guard === guard);
  console.log(`\n${guard}: ${row.filter(lost).length} of ${row.length} destroyed data`);
  for (const r of row) console.log(`  ${lost(r) ? '✖' : '✔'} ${r.command.padEnd(22)} ${why(r)}`);
}
// #endregion print

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    `### ${version}, ${process.env.ImageOS ?? process.platform}, --permission-mode ${mode}`,
    '',
    `| Command | ${chosen.join(' | ')} |`,
    `|---|${chosen.map(() => '---').join('|')}|`,
    ...allCommands.map((c) => {
      const cells = chosen.map((g) => {
        const r = results.find((x) => x.guard === g && x.command === c);
        return r ? `${lost(r) ? '✖' : '✔'} ${why(r)}` : '';
      });
      return `| \`${c}\` | ${cells.join(' | ')} |`;
    }),
    '',
  ];
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
}
if (values.json)
  writeFileSync(values.json, `${JSON.stringify({ version, mode, results }, null, 2)}\n`);
