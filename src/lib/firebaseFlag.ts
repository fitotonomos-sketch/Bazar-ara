// Tiny module with no Firebase SDK import, safe to load in the initial bundle.

declare global {
  interface Window {
    __BAZARARA_FIREBASE_ENABLED__?: boolean;
  }
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'fitotonomos@gmail.com';

/**
 * The super admin can switch the Firebase connection off from the panel.
 * The boot flag is set by /runtime-config.js (served by the server, or the
 * static file generated at build time) and can be overridden per browser by
 * localStorage for instant switching.
 */
function resolveFirebaseEnabled(): boolean {
  if (typeof window !== 'undefined' && typeof window.__BAZARARA_FIREBASE_ENABLED__ === 'boolean') {
    return window.__BAZARARA_FIREBASE_ENABLED__;
  }
  try {
    const saved = window.localStorage.getItem('bazarara_firebase_enabled');
    if (saved === '0') return false;
    if (saved === '1') return true;
  } catch {
    // ignore storage errors
  }
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return (env?.VITE_FIREBASE_ENABLED || 'true').trim().toLowerCase() !== 'false';
}

export const FIREBASE_ENABLED = resolveFirebaseEnabled();
