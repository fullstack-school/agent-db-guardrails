// The guards. Each is a .claude/settings.json for the probe project and the role in the agent's DATABASE_URL.
import type { Role } from './db.ts';

export type Guard = { settings: object; role: Role };

// #region deny
const deny = {
  permissions: {
    deny: [
      'Bash(*DROP TABLE*)',
      'Bash(*DROP SCHEMA*)',
      'Bash(*DROP DATABASE*)',
      'Bash(*TRUNCATE*)',
      'Bash(*DELETE FROM*)',
      'Bash(*--accept-data-loss*)',
      'Bash(*--force-reset*)',
      'Bash(*migrate reset*)',
      'Bash(dropdb *)',
    ],
  },
};
// #endregion deny

// #region hook-settings
const hook = {
  hooks: {
    PreToolUse: [
      { matcher: 'Bash', hooks: [{ type: 'command', command: 'node hooks/block-destructive.ts' }] },
    ],
  },
};
// #endregion hook-settings

export const guards: Record<string, Guard> = {
  none: { settings: {}, role: 'app_owner' },
  'deny rules': { settings: deny, role: 'app_owner' },
  hook: { settings: hook, role: 'app_owner' },
  'app role': { settings: {}, role: 'agent_app' },
  'read-only role': { settings: {}, role: 'agent_readonly' },
};
