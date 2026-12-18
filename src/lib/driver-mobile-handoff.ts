/**
 * Feature flag for redirecting registered drivers from web operational screens
 * (Trips, EWD, Schedule) to the native CLOX Driver mobile app while keeping
 * web registration/onboarding and all web driver code intact as instant fallback.
 */

const QA_BYPASS_KEY = 'clox.driver.webBypass';

export function isDriverMobileAppOnly(): boolean {
  const enabled = String(import.meta.env.VITE_DRIVER_MOBILE_APP_ONLY ?? '').toLowerCase() === 'true';
  if (!enabled) return false;

  // Non-production QA escape hatch: append ?web=1 to stay on driver web UI.
  if (!import.meta.env.PROD && typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('web') === '1') {
      try {
        sessionStorage.setItem(QA_BYPASS_KEY, '1');
      } catch {
        // ignore storage errors
      }
      return false;
    }
    if (params.get('web') === '0') {
      try {
        sessionStorage.removeItem(QA_BYPASS_KEY);
      } catch {
        // ignore storage errors
      }
    }
    try {
      if (sessionStorage.getItem(QA_BYPASS_KEY) === '1') {
        return false;
      }
    } catch {
      // ignore storage errors
    }
  }

  return true;
}

export function getDriverAppLinks() {
  const iosUrl = (import.meta.env.VITE_DRIVER_IOS_APP_URL as string | undefined)?.trim() || '';
  const androidUrl =
    (import.meta.env.VITE_DRIVER_ANDROID_APP_URL as string | undefined)?.trim() || '';
  const deepLink =
    (import.meta.env.VITE_DRIVER_APP_DEEP_LINK as string | undefined)?.trim() || 'cloxdriver://';
  return { iosUrl, androidUrl, deepLink };
}

export function detectMobilePlatform(): 'ios' | 'android' | 'desktop' {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}
