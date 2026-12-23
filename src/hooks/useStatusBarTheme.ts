import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

declare global {
  interface Window {
    CamTubeSystemBars?: {
      setTheme?: (bgHex: string, isDarkSurface: boolean) => void;
    };
  }
}

/**
 * Synchronizes the native Android/iOS Status Bar, Navigation Bar, and Web/PWA theme-color
 * meta tags with the active Dark/Light theme and full-bleed top-pinned Video Player state:
 * - Watch View (`forceBlack = true`): Pure `#000000` with light/white system bar icons.
 * - Dark Mode: Light/white icons on `#0F0F0F` dark background.
 * - Light Mode: Dark icons on `#FFFFFF` light background.
 *
 * On native Android, `MainActivity.java` handles system bar & display cutout insets once
 * natively; adding `capacitor-android` on `<html>` guarantees CSS safe-area padding stays
 * at `0px` so older or OEM WebViews (MIUI/HyperOS/ColorOS) never double-pad the header or nav bar.
 */
export function useStatusBarTheme(darkMode: boolean, forceBlack = false): void {
  useEffect(() => {
    const isNative = Capacitor.isNativePlatform();
    const platform = isNative ? Capacitor.getPlatform() : 'web';

    if (platform === 'android') {
      document.documentElement.classList.add('capacitor-android');
    } else {
      document.documentElement.classList.remove('capacitor-android');
    }

    const isDarkSurface = forceBlack || darkMode;
    const bgHex = forceBlack ? '#000000' : darkMode ? '#0F0F0F' : '#FFFFFF';

    // 1. Update Web & iOS/Android PWA status bar theme-color meta tags
    try {
      const themeMetas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
      if (themeMetas.length > 0) {
        themeMetas.forEach((meta) => {
          if (!meta.media) {
            meta.content = bgHex;
          }
        });
      } else {
        const meta = document.createElement('meta');
        meta.name = 'theme-color';
        meta.content = bgHex;
        document.head.appendChild(meta);
      }

      const appleStatusMeta = document.querySelector<HTMLMetaElement>(
        'meta[name="apple-mobile-web-app-status-bar-style"]'
      );
      if (appleStatusMeta) {
        appleStatusMeta.content = isDarkSurface ? 'black-translucent' : 'default';
      }
    } catch {
      // Ignore DOM meta update errors
    }

    // 2. Update native Android / iOS system bars
    if (!isNative) return;

    if (platform === 'android') {
      try {
        if (typeof window.CamTubeSystemBars?.setTheme === 'function') {
          window.CamTubeSystemBars.setTheme(bgHex, isDarkSurface);
          return;
        }
      } catch {
        // Fall through to StatusBar style fallback below
      }
    }

    void (async () => {
      try {
        // Style.Dark  => Light/White text & icons (for dark/black backgrounds)
        // Style.Light => Dark/Black text & icons (for light backgrounds)
        await StatusBar.setStyle({
          style: isDarkSurface ? Style.Dark : Style.Light,
        });
      } catch {
        // Ignore if StatusBar plugin is unavailable in a custom WebView
      }
    })();
  }, [darkMode, forceBlack]);
}
