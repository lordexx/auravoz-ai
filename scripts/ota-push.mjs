import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

function run(cmd, cwd = ROOT) {
  console.log(`> ${cmd}`);
  return execSync(cmd, { cwd, stdio: 'inherit' });
}

// 1. Ejecutar pruebas automáticas antes de publicar OTA
run('node --test tests/agent.test.mjs');

// 2. Compilar dist/ con sello OTA actualizado
run('node scripts/build.mjs');

// 3. Publicar rama gh-pages para entrega OTA directa desde GitHub Pages
const tempGhPages = path.join(ROOT, '.ota-gh-pages-tmp');
if (fs.existsSync(tempGhPages)) {
  fs.rmSync(tempGhPages, { recursive: true, force: true });
}
fs.cpSync(DIST, tempGhPages, { recursive: true });

run('git init -b gh-pages', tempGhPages);
run('git config user.name "lordexx"', tempGhPages);
run('git config user.email "94196405+lordexx@users.noreply.github.com"', tempGhPages);
run('git add -A', tempGhPages);
run(`git commit -m "chore(ota): publish live OTA bundle ${new Date().toISOString()}"`, tempGhPages);
run('git remote add origin https://github.com/lordexx/auravoz-ai.git', tempGhPages);
run('git push -f origin gh-pages', tempGhPages);

fs.rmSync(tempGhPages, { recursive: true, force: true });
console.log('OTA Live Update publicado exitosamente en GitHub (rama gh-pages) -> https://lordexx.github.io/auravoz-ai/');
