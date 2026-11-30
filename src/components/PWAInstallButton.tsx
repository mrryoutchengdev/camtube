import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { t } from '../lib/i18n.ts';
import {
  flushOfflineQueue,
  getOfflineQueueSnapshot,
  subscribeOfflineQueue,
  type OfflineQueueSnapshot,
} from '../lib/offlineQueue.ts';
import type { Language } from '../types.ts';

interface PWAInstallButtonProps {
  lang: Language;
  alwaysShowGuide?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ lang, alwaysShowGuide = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const copy = t(lang);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{copy.installApp}</span>
      </button>
    );
  }

  if (isIOS || alwaysShowGuide) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-lg border border-[#D9D9D9] dark:border-[#3F3F3F] text-[#0F0F0F] dark:text-[#F1F1F1] text-xs font-medium hover:bg-[#E5E5E5] dark:hover:bg-[#272727] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>{isIOS ? copy.installIOS : copy.installApp}</span>
        </button>

        {showGuideModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="w-full max-w-md rounded-2xl border border-[#E5E5E5] dark:border-[#3F3F3F] bg-white dark:bg-[#212121] p-6">
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-base font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  {lang === 'km'
                    ? 'ដំឡើង CamTube លើទូរស័ព្ទ និងកុំព្យូទ័រ (PWA)'
                    : 'Install CamTube on Mobile & Desktop'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  aria-label="Close"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#606060] dark:text-[#AAAAAA] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="mt-4 space-y-3 text-sm text-[#606060] dark:text-[#CCCCCC] leading-relaxed">
                {isIOS ? (
                  <>
                    <p>
                      {lang === 'km'
                        ? '១. ចុចប៊ូតុង Share នៅខាងក្រោមកម្មវិធី Safari។'
                        : '1. Tap the Share button in the Safari toolbar.'}
                    </p>
                    <p>
                      {lang === 'km'
                        ? '២. រំកិលចុះក្រោម រួចចុច "Add to Home Screen" ដើម្បីដំឡើងជាកម្មវិធីពេញអេក្រង់។'
                        : '2. Scroll down and tap "Add to Home Screen" to launch CamTube in standalone mode.'}
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      {lang === 'km'
                        ? '• លើ Chrome / Edge (កុំព្យូទ័រ ឬ Android)៖ ចុចរូបតំណាង Install នៅលើរបារអាសយដ្ឋាន ឬម៉ឺនុយ "Install app"។'
                        : '• On Chrome / Edge (Desktop or Android): Click the Install icon in the address bar or choose "Install app" from the browser menu.'}
                    </p>
                    <p>
                      {lang === 'km'
                        ? '• លើ iPhone / iPad (Safari)៖ ចុច Share → Add to Home Screen។'
                        : '• On iPhone / iPad (Safari): Tap Share → Add to Home Screen.'}
                    </p>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F] text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
              >
                {lang === 'km' ? 'យល់ព្រម' : 'Got it'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

interface OfflineIndicatorProps {
  lang: Language;
  onSyncComplete?: (syncedCount: number) => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ lang, onSyncComplete }) => {
  const isOnline = useOnlineStatus();
  const [queue, setQueue] = useState<OfflineQueueSnapshot>(() => getOfflineQueueSnapshot());
  const copy = t(lang);

  useEffect(() => {
    return subscribeOfflineQueue(setQueue);
  }, []);

  if (isOnline && queue.pendingCount === 0 && !queue.isSyncing) {
    return null;
  }

  const handleManualSync = async () => {
    const result = await flushOfflineQueue();
    if (result.syncedCount > 0 && onSyncComplete) {
      onSyncComplete(result.syncedCount);
    }
  };

  if (isOnline && queue.isSyncing) {
    return (
      <div
        role="status"
        className="fixed bottom-20 lg:bottom-5 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#212121] dark:bg-[#F1F1F1] px-3.5 py-2 text-xs font-medium text-white dark:text-[#0F0F0F] shadow-lg"
      >
        <RefreshCw className="w-4 h-4 shrink-0 animate-spin text-[#FF0000]" />
        <span>
          {copy.offlineSyncing} ({queue.pendingCount})
        </span>
      </div>
    );
  }

  if (isOnline && queue.pendingCount > 0) {
    return (
      <div
        role="status"
        className="fixed bottom-20 lg:bottom-5 left-4 z-50 flex items-center gap-2.5 rounded-xl bg-[#212121] dark:bg-[#272727] border border-white/10 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
      >
        <RefreshCw className="w-4 h-4 shrink-0 text-amber-400" />
        <span>
          {queue.pendingCount} {copy.offlineQueuedCount}
        </span>
        <button
          type="button"
          onClick={() => void handleManualSync()}
          className="ml-1 px-2.5 py-1 rounded-full bg-[#FF0000] hover:bg-[#CC0000] text-white text-[11px] font-semibold transition-colors cursor-pointer"
        >
          {copy.offlineSyncNow}
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-5 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>
        {copy.offlineNotice}
        {queue.pendingCount > 0 ? ` (${queue.pendingCount} ${copy.offlineQueuedCount})` : ''}
      </span>
    </div>
  );
};
