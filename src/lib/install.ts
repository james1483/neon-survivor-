import { useSyncExternalStore } from 'react';

/** The browser's install prompt (Chrome, Edge, Samsung Internet, Android). */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** prompt: the browser's own install dialog is ready. manual: show step-by-step help. none: already installed. */
export type InstallMode = 'prompt' | 'manual' | 'none';

/** Which set of manual install steps fits this browser. */
export type InstallPlatform =
  | 'ios-safari'
  | 'ios-other'
  | 'android-chrome'
  | 'android-samsung'
  | 'android-firefox'
  | 'desktop-chrome'
  | 'desktop-edge'
  | 'mac-safari'
  | 'desktop-firefox'
  | 'in-app'
  | 'other';

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function standalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIos() {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export function installPlatform(): InstallPlatform {
  const ua = navigator.userAgent;
  if (/FBAN|FBAV|Instagram|Line\/|Snapchat|TikTok|musical_ly|\bwv\)/i.test(ua)) return 'in-app';
  if (isIos()) return /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) ? 'ios-other' : 'ios-safari';
  if (/Android/i.test(ua)) {
    if (/SamsungBrowser/i.test(ua)) return 'android-samsung';
    if (/Firefox/i.test(ua)) return 'android-firefox';
    return 'android-chrome';
  }
  if (/Edg\//.test(ua)) return 'desktop-edge';
  if (/Firefox\//.test(ua)) return 'desktop-firefox';
  if (/Chrome\/|Chromium\//.test(ua)) return 'desktop-chrome';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) return 'mac-safari';
  return 'other';
}

function mode(): InstallMode {
  if (installed || standalone()) return 'none';
  return deferred ? 'prompt' : 'manual';
}

let snapshot: InstallMode = 'none';
function refresh() {
  const next = mode();
  if (next !== snapshot) {
    snapshot = next;
    emit();
  }
}

/** Call once at startup, before React renders, so an early install prompt is not missed. */
export function initInstall() {
  snapshot = mode();
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    refresh();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    refresh();
  });
  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', refresh);
}

/** Shows the browser's install dialog. Resolves true if the player accepted. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  try {
    await e.prompt();
  } catch {
    refresh();
    return false;
  }
  const { outcome } = await e.userChoice;
  if (outcome === 'accepted') installed = true;
  refresh();
  return outcome === 'accepted';
}

export function useInstallMode(): InstallMode {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
    () => 'none',
  );
}

/** Registers the offline service worker (production builds only). */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
