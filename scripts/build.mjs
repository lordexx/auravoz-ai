import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

let commitSha = 'local-dev';
try {
  commitSha = execSync('git rev-parse --short HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim();
} catch {
  // Ignore if git has no commits yet
}

const versionData = {
  app: 'AuraVoz AI',
  version: pkg.version,
  commit: commitSha,
  builtAt: new Date().toISOString(),
  channel: 'beta-ota'
};

fs.writeFileSync(path.join(PUBLIC_DIR, 'version.json'), JSON.stringify(versionData, null, 2) + '\n');

if (fs.existsSync(DIST_DIR)) {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
}
fs.cpSync(PUBLIC_DIR, DIST_DIR, { recursive: true });
fs.writeFileSync(path.join(DIST_DIR, '.nojekyll'), '');

console.log(`Built AuraVoz AI v${pkg.version} (${commitSha}) -> dist/`);
