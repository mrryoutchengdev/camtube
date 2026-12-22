import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ABOUT_CONFIG } from '../config/aboutConfig.ts';
import {
  fetchLatestReleaseInfo,
  getBuildSourceVersion,
  getDismissedUpdateVersion,
  getUpdateDownloadUrl,
  isNewerVersion,
  setDismissedUpdateVersion,
  type LatestReleaseInfo,
} from '../lib/appUpdates.ts';
import type { Language } from '../types.ts';

const CHECK_INTERVAL_MS = 15 * 60 * 1000;
const INITIAL_DELAY_MS = 1500;

interface AppUpdateDialogProps {
  lang: Language;
}

/**
 * In-app update alert dialog that checks GitHub Releases automatically
 * and prompts the user when a newer version is available, offering
 * "Later" (ពេលក្រោយ) and "Download Update" (ទាញយកកំណែថ្មី) actions.
 */
export const AppUpdateDialog: React.FC<AppUpdateDialogProps> = ({ lang }) => {
  const [availableRelease, setAvailableRelease] = useState<LatestReleaseInfo | null>(null);
  const [open, setOpen] = useState(false);
  const lastCheckRef = useRef(0);
  const currentVersion = getBuildSourceVersion();

  const checkForUpdates = useCallback(
    async (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheckRef.current < CHECK_INTERVAL_MS) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      lastCheckRef.current = now;

      const latest = await fetchLatestReleaseInfo({ force });
      if (!latest.version) return;
      if (!isNewerVersion(latest.version, currentVersion)) return;

      const dismissedVersion = getDismissedUpdateVersion();
      if (dismissedVersion && !isNewerVersion(latest.version, dismissedVersion)) return;

      setAvailableRelease(latest);
      setOpen(true);
    },
    [currentVersion]
  );

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void checkForUpdates(true);
    }, INITIAL_DELAY_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearTimeout(initialTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [checkForUpdates]);

  const handleLater = useCallback(() => {
    if (availableRelease?.version) {
      setDismissedUpdateVersion(availableRelease.version);
    }
    setOpen(false);
  }, [availableRelease]);

  const handleDownload = useCallback(() => {
    if (!availableRelease) return;
    const targetUrl = getUpdateDownloadUrl(availableRelease);
    if (targetUrl) {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
    setOpen(false);
  }, [availableRelease]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleLater();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleLater, open]);

  if (!open || !availableRelease?.version) return null;

  const title =
    lang === 'km'
      ? `មានកំណែថ្មី ${availableRelease.version}`
      : `New version ${availableRelease.version}`;
  const description =
    lang === 'km'
      ? `មានកំណែថ្មីសម្រាប់ ${ABOUT_CONFIG.appName}។ ចុចទាញយកដើម្បីដំឡើងជំនាន់ថ្មីដោយផ្ទាល់!`
      : `A new version of ${ABOUT_CONFIG.appName} is available. Tap below to download and install the latest release directly!`;
  const laterLabel = lang === 'km' ? 'ពេលក្រោយ' : 'Later';
  const downloadLabel = lang === 'km' ? 'ទាញយកកំណែថ្មី' : 'Update now';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="camtube-update-dialog-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 backdrop-blur-xs p-5"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#E5E5E5] dark:border-[#303030] bg-white dark:bg-[#1E1E1E] p-5 shadow-2xl">
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className="text-xl leading-none shrink-0">
            🚀
          </span>
          <h3
            id="camtube-update-dialog-title"
            className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] leading-snug"
          >
            {title}
          </h3>
        </div>

        <p className="mt-2.5 text-sm text-[#606060] dark:text-[#CCCCCC] leading-relaxed">
          {description}
        </p>

        <p className="mt-2 text-xs font-mono tabular-nums text-[#777777] dark:text-[#999999]">
          {currentVersion} → {availableRelease.version}
        </p>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleLater}
            className="min-h-[40px] px-3.5 py-2 rounded-lg text-sm font-medium text-[#606060] dark:text-[#AAAAAA] hover:bg-[#F2F2F2] dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            {laterLabel}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="min-h-[40px] px-4 py-2 rounded-lg text-sm font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
          >
            {downloadLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
