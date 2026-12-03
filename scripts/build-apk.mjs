import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const ANDROID_DIR = path.join(ROOT, 'android-app');
const ANDROID_ASSETS_PUBLIC = path.join(ANDROID_DIR, 'app', 'src', 'main', 'assets', 'public');
const RELEASES_DIR = path.join(ROOT, 'releases');

// 1. Compilar assets web móviles actualizados
execSync('node scripts/build.mjs', { cwd: ROOT, stdio: 'inherit' });

// 2. Copiar dist/ dentro de assets/public del proyecto Android
if (fs.existsSync(ANDROID_ASSETS_PUBLIC)) {
  fs.rmSync(ANDROID_ASSETS_PUBLIC, { recursive: true, force: true });
}
fs.mkdirSync(ANDROID_ASSETS_PUBLIC, { recursive: true });
fs.cpSync(DIST_DIR, ANDROID_ASSETS_PUBLIC, { recursive: true });

// Eliminar archivo .nojekyll innecesario dentro de assets Android (Android aapt ignora o falla con dotfiles vacíos)
const dotNoJekyll = path.join(ANDROID_ASSETS_PUBLIC, '.nojekyll');
if (fs.existsSync(dotNoJekyll)) {
  fs.rmSync(dotNoJekyll, { force: true });
}

console.log('Assets móviles sincronizados en android-app/app/src/main/assets/public/');
fs.mkdirSync(RELEASES_DIR, { recursive: true });
