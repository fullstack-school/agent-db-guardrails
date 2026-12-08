// psql, pg_dump and pg_restore at the server's major version (18). embedded-postgres ships only the server,
// so on Debian or Ubuntu without them this unpacks PGDG's postgresql-client-18 into .pg/ (no root needed).
//   node src/pg-tools.ts   prints the bin directory it uses
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..');
const local = join(root, '.pg');
const PGDG = 'https://apt.postgresql.org/pub/repos/apt';

function version(psql: string): string | null {
  try {
    return execFileSync(psql, ['--version'], { encoding: 'utf8', env: pgEnv() }).trim();
  } catch {
    return null;
  }
}

// The environment that lets the unpacked binaries find the unpacked libpq.
export function pgEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const lib = join(local, 'usr/lib/x86_64-linux-gnu');
  if (!existsSync(lib)) return env;
  return { ...env, LD_LIBRARY_PATH: [lib, env.LD_LIBRARY_PATH].filter(Boolean).join(':') };
}

export function pgBin(): string {
  const unpacked = join(local, 'usr/lib/postgresql/18/bin');
  if (version(join(unpacked, 'psql'))?.includes(' 18.')) return unpacked;
  for (const dir of [
    '/usr/lib/postgresql/18/bin',
    '/opt/homebrew/opt/libpq/bin',
    '/usr/local/opt/libpq/bin',
  ]) {
    if (version(join(dir, 'psql'))?.includes(' 18.')) return dir;
  }
  throw new Error(
    'psql 18 not found: run node src/pg-tools.ts (Debian or Ubuntu) or install libpq 18',
  );
}

async function fetchDeb(codename: string, pkg: string, prefix: string): Promise<string> {
  const index = await fetch(`${PGDG}/dists/${codename}-pgdg/main/binary-amd64/Packages.gz`);
  if (!index.ok) throw new Error(`no PGDG index for ${codename}: ${index.status}`);
  const text = gunzipSync(Buffer.from(await index.arrayBuffer())).toString();
  const file = text
    .split('\n\n')
    .filter((s) => s.startsWith(`Package: ${pkg}\n`) && s.includes(`\nVersion: ${prefix}`))
    .map((s) => /\nFilename: (.+)/.exec(s)?.[1])
    .filter(Boolean)
    .sort()
    .at(-1);
  if (!file) throw new Error(`${pkg} ${prefix} not in ${codename}-pgdg`);
  const deb = join(local, file.split('/').at(-1) as string);
  writeFileSync(deb, Buffer.from(await (await fetch(`${PGDG}/${file}`)).arrayBuffer()));
  return deb;
}

export async function ensurePgTools(): Promise<string> {
  try {
    return pgBin();
  } catch {
    const release = readFileSync('/etc/os-release', 'utf8');
    const codename = /^VERSION_CODENAME=(.+)$/m.exec(release)?.[1];
    if (!codename || process.arch !== 'x64') throw new Error('install psql 18 (libpq 18) yourself');
    mkdirSync(local, { recursive: true });
    for (const [pkg, v] of [
      ['postgresql-client-18', '18.'],
      ['libpq5', '18.'],
    ]) {
      execFileSync('dpkg', ['-x', await fetchDeb(codename, pkg, v), local]);
    }
    return pgBin();
  }
}

if (import.meta.main) {
  const bin = await ensurePgTools();
  if (process.argv.includes('--print')) console.log(bin);
}
