/**
 * AuraVoz AI — Sincronizador OTA (Over-The-Air) conectado a GitHub Pages / Repositorio
 * Registra el Service Worker Offline-First y verifica nuevas compilaciones subidas desde Antigravity -> GitHub.
 */

export const GITHUB_REPO_URL = 'https://github.com/lordexx/auravoz-ai';
export const GITHUB_OTA_VERSION_URL = 'https://lordexx.github.io/auravoz-ai/version.json';

export async function initOtaAndServiceWorker(onUpdateStatus) {
  let localVersion = { version: '0.1.0-beta.1', commit: 'local' };

  try {
    const res = await fetch('./version.json', { cache: 'no-store' });
    if (res.ok) {
      localVersion = await res.json();
    }
  } catch {
    // Offline: usar versión en caché
  }

  onUpdateStatus?.({
    state: 'ready',
    localVersion,
    repoUrl: GITHUB_REPO_URL
  });

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            onUpdateStatus?.({
              state: 'update-ready',
              localVersion,
              repoUrl: GITHUB_REPO_URL,
              applyUpdate: () => {
                installing.postMessage({ type: 'SKIP_WAITING' });
                window.location.reload();
              }
            });
          }
        });
      });
    } catch {
      // Entorno local sin SW
    }
  }

  return localVersion;
}

export async function checkRemoteGitHubOta(currentCommit) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { upToDate: true, offline: true };
  }
  try {
    const res = await fetch(`${GITHUB_OTA_VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return { upToDate: true, pendingDeploy: true };
    const remote = await res.json();
    const hasNewCommit = remote.commit && currentCommit && remote.commit !== currentCommit;
    return {
      upToDate: !hasNewCommit,
      remote
    };
  } catch {
    return { upToDate: true, unreachable: true };
  }
}
