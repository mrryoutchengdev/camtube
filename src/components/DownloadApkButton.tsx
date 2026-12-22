import React, { useEffect, useState } from 'react';
import { Check, Download, Globe, Monitor, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import {
  buildDefaultPlatformVersions,
  buildDefaultReleaseInfo,
  fetchLatestReleaseInfo,
  resolveSourceCodeVersions,
  type LatestReleaseInfo,
  type PlatformVersions,
} from '../lib/appUpdates.ts';
import type { Language } from '../types.ts';

interface AppDownloadSuiteProps {
  lang: Language;
}

/**
 * Multi-platform app download suite displaying the 3 supported distributions:
 * Web App (PWA) at the top, followed by Android OS APK and Windows (.exe),
 * each showing the live version read from the application source code.
 */
export const AppDownloadSuite: React.FC<AppDownloadSuiteProps> = ({ lang }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showPwaGuide, setShowPwaGuide] = useState(false);
  const [versions, setVersions] = useState<PlatformVersions>(() => buildDefaultPlatformVersions());
  const [release, setRelease] = useState<LatestReleaseInfo>(() => buildDefaultReleaseInfo());

  useEffect(() => {
    let active = true;
    void resolveSourceCodeVersions().then((resolved) => {
      if (active) setVersions(resolved);
    });
    void fetchLatestReleaseInfo().then((resolved) => {
      if (active) setRelease(resolved);
    });
    return () => {
      active = false;
    };
  }, []);

  const handlePwaClick = () => {
    if (isInstalled) return;
    if (isInstallable) {
      void install();
    } else {
      setShowPwaGuide(true);
    }
  };

  const nativePlatforms = [
    {
      id: 'android',
      href: release.androidApk,
      label: 'Android OS APK',
      subtitle: lang === 'km' ? 'ទូរស័ព្ទ និងថេប្លេត (.apk)' : 'Phone & Tablet (.apk)',
      version: versions.android,
      icon: Smartphone,
    },
    {
      id: 'windows',
      href: release.windowsExe,
      label: 'Windows',
      subtitle: lang === 'km' ? 'កុំព្យូទ័រ Windows (.exe)' : 'Desktop Installer (.exe)',
      version: versions.windows,
      icon: Monitor,
    },
  ] as const;

  return (
    <>
      <div className="space-y-3 pt-1">
        {/* 1. Primary Featured Action at Very Top: PWA (Progressive Web App) */}
        <button
          type="button"
          onClick={handlePwaClick}
          disabled={isInstalled}
          className={`group w-full flex items-center justify-between gap-3 min-h-[60px] px-4 py-3 rounded-xl transition-colors text-left ${
            isInstalled
              ? 'border border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 cursor-default'
              : 'bg-[#FF0000] hover:bg-[#CC0000] text-white shadow-sm cursor-pointer'
          }`}
        >
          <span className="flex items-center gap-3 min-w-0">
            <span
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                isInstalled
                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                  : 'bg-white/15 text-white'
              }`}
            >
              <Globe className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-tight truncate">
                {lang === 'km' ? 'កម្មវិធីវេប (PWA)' : 'Web App (PWA)'}
              </span>
              <span
                className={`block text-[11px] leading-tight mt-0.5 truncate ${
                  isInstalled ? 'text-emerald-700/80 dark:text-emerald-300/80' : 'text-white/85'
                }`}
              >
                {isInstalled
                  ? lang === 'km'
                    ? 'បានដំឡើងរួចហើយ'
                    : 'Installed on this device'
                  : lang === 'km'
                    ? 'ដំឡើងភ្លាមៗ • ទូរស័ព្ទ & កុំព្យូទ័រ'
                    : 'Instant install • Mobile & Desktop'}
              </span>
            </span>
          </span>

          <span className="flex items-center gap-2.5 shrink-0">
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums font-semibold ${
                isInstalled
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-black/20 text-white'
              }`}
            >
              {versions.pwa}
            </span>
            {isInstalled ? (
              <Check className="w-4 h-4 shrink-0" />
            ) : (
              <Download className="w-4 h-4 shrink-0 opacity-95 group-hover:translate-y-0.5 transition-transform" />
            )}
          </span>
        </button>

        {/* 2. Native Installers: Android OS APK and Windows */}
        <div className="divide-y divide-[#E5E5E5] dark:divide-[#2D2D2D] rounded-xl border border-[#DCDCDC] dark:border-[#303030] bg-white dark:bg-[#222222] overflow-hidden">
          {nativePlatforms.map((platform) => {
            const Icon = platform.icon;
            return (
              <a
                key={platform.id}
                href={platform.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-center justify-between gap-3 min-h-[56px] px-4 py-2.5 hover:bg-[#F5F5F5] dark:hover:bg-[#2B2B2B] text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-lg bg-[#F2F2F2] dark:bg-[#303030] text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="min-w-0 text-left">
                    <span className="block text-sm font-semibold leading-tight truncate">
                      {platform.label}
                    </span>
                    <span className="block text-[11px] text-[#606060] dark:text-[#AAAAAA] leading-tight mt-0.5 truncate">
                      {platform.subtitle}
                    </span>
                  </span>
                </span>

                <span className="flex items-center gap-2.5 shrink-0">
                  <span className="px-2 py-0.5 rounded-md bg-[#F2F2F2] dark:bg-[#303030] text-[11px] font-mono tabular-nums font-semibold text-[#404040] dark:text-[#D4D4D4]">
                    {platform.version}
                  </span>
                  <Download className="w-4 h-4 shrink-0 text-[#606060] dark:text-[#AAAAAA] group-hover:text-[#FF0000] group-hover:translate-y-0.5 transition-all" />
                </span>
              </a>
            );
          })}
        </div>
      </div>

      {showPwaGuide && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E5E5] dark:border-[#3F3F3F] bg-white dark:bg-[#212121] p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-base font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                {lang === 'km'
                  ? `ដំឡើង CamTube ជាកម្មវិធីវេប (PWA) ${versions.pwa}`
                  : `Install CamTube Web App (PWA) ${versions.pwa}`}
              </h3>
              <button
                type="button"
                onClick={() => setShowPwaGuide(false)}
                aria-label="Close"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#606060] dark:text-[#AAAAAA] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] cursor-pointer"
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
                      ? '• លើ Chrome / Edge (កុំព្យូទ័រ ឬ Android)៖ ចុចរូបតំណាង Install នៅលើរបារអាសយដ្ឋាន ឬជ្រើស "Install app" ក្នុងម៉ឺនុយ។'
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
              onClick={() => setShowPwaGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F] text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
            >
              {lang === 'km' ? 'យល់ព្រម' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
