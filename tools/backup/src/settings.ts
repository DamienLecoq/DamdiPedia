import type { R2Settings } from './backup-lib';

/** A setting of the environment, or a clear stop: the secrets come from the workflow only. */
export function setting(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Réglage manquant : ${name}.`);
    process.exit(1);
  }
  return value;
}

const R2_NAMES = ['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'] as const;

/** The R2 settings: all three, or none (then null). Some without the others is a mistake. */
export function r2Settings(): R2Settings | null {
  const given = R2_NAMES.filter((name) => process.env[name]?.trim());
  if (given.length === 0) return null;
  return {
    endpoint: setting('R2_ENDPOINT'),
    accessKeyId: setting('R2_ACCESS_KEY_ID'),
    secretAccessKey: setting('R2_SECRET_ACCESS_KEY'),
  };
}
