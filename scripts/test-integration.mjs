// Runs the integration tests of the web app against the local Supabase (`npx supabase start`).
// Its address and keys come from `supabase status`: they are never written to a file.
import { spawnSync } from 'node:child_process';

const status = spawnSync('npx supabase status -o json', { shell: true, encoding: 'utf8' });
let local;
try {
  local = JSON.parse(status.stdout);
} catch {
  console.error('La pile Supabase locale ne répond pas : lance « npx supabase start » d’abord.');
  process.exit(1);
}

const settings = {
  SUPABASE_TEST_URL: local.API_URL,
  SUPABASE_TEST_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY,
  SUPABASE_TEST_SECRET_KEY: local.SECRET_KEY,
};
const missing = Object.keys(settings).filter((name) => !settings[name]);
if (missing.length > 0) {
  console.error(`Réglages absents de « supabase status » : ${missing.join(', ')}`);
  process.exit(1);
}

const run = spawnSync('npx vitest run test/integration', {
  shell: true,
  stdio: 'inherit',
  cwd: new URL('../apps/web/', import.meta.url),
  env: { ...process.env, ...settings },
});
process.exit(run.status ?? 1);
