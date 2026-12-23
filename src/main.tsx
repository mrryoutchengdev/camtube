import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Mark <html> synchronously before React renders so Capacitor Android never flashes CSS safe-area padding
if (typeof document !== 'undefined') {
  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      document.documentElement.classList.add('capacitor-android');
    }
  } catch {
    // Ignore if Capacitor bridge is unavailable
  }
}

// Register PWA Service Worker for "Add to Home Screen" standalone install & OS-level background audio
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisterError(error) {
      console.warn('[CamTube PWA] Service Worker registration skipped:', error);
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
