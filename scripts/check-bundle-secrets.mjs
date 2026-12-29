// Fails if the production bundle contains anything that looks like a secret (spec 12).
// Usage: node scripts/check-bundle-secrets.mjs <dist directory>
// Findings name the file and the kind of secret, never the matched value.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const TEXT_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.css',
  '.html',
  '.json',
  '.map',
  '.txt',
  '.svg',
  '.webmanifest',
]);

const PATTERNS = [
  { name: 'clé secrète Supabase (sb_secret_)', regex: /sb_secret_[A-Za-z0-9_-]{10,}/ },
  { name: 'clé d’API Google (AIza…)', regex: /AIza[0-9A-Za-z_-]{35}/ },
  {
    name: 'jeton GitHub',
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|github_pat_[A-Za-z0-9_]{40,}/,
  },
  { name: 'clé privée', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

// Exact values of the deployment secrets, when the CI provides them.
const SECRET_ENV_NAMES = [
  'GEMINI_API_KEY',
  'YOUTUBE_API_KEY',
  'REPO_TOKEN_KEY',
  'FILE_URL_KEY',
  'SUPABASE_DB_PASSWORD',
  'SUPABASE_ACCESS_TOKEN',
  'CLOUDFLARE_API_TOKEN',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SECRET_KEY',
];

const JWT_REGEX = /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;

function listFiles(directory) {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

function jwtRole(token) {
  try {
    const payload = token.split('.')[1];
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role;
  } catch {
    return undefined;
  }
}

const directory = process.argv[2];
if (!directory) {
  console.error('Usage : node scripts/check-bundle-secrets.mjs <dossier dist>');
  process.exit(2);
}

let files;
try {
  files = listFiles(directory).filter((file) => TEXT_EXTENSIONS.has(extname(file)));
} catch {
  console.error(`Dossier introuvable : ${directory}. Lance d’abord le build.`);
  process.exit(2);
}
if (files.length === 0) {
  console.error(`Aucun fichier à vérifier dans ${directory}.`);
  process.exit(2);
}

const secretValues = SECRET_ENV_NAMES.map((name) => ({ name, value: process.env[name] })).filter(
  ({ value }) => typeof value === 'string' && value.length >= 8,
);

const findings = [];
for (const file of files) {
  const content = readFileSync(file, 'utf8');
  const where = relative(process.cwd(), file);
  for (const { name, regex } of PATTERNS) {
    if (regex.test(content)) findings.push(`${where} : ${name}`);
  }
  for (const token of content.match(JWT_REGEX) ?? []) {
    if (jwtRole(token) === 'service_role') findings.push(`${where} : clé service_role Supabase`);
  }
  for (const { name, value } of secretValues) {
    if (content.includes(value)) findings.push(`${where} : valeur du secret ${name}`);
  }
}

if (findings.length > 0) {
  console.error('Secrets trouvés dans le bundle :');
  for (const finding of findings) console.error(`- ${finding}`);
  process.exit(1);
}
console.log(`Aucun secret trouvé dans ${files.length} fichiers de ${directory}.`);
