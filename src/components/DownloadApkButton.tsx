import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Settings2, X } from 'lucide-react';
import { t } from '../lib/i18n.ts';
import type { Language } from '../types.ts';

const GITHUB_REPO_STORAGE_KEY = 'camtube_github_repo';
const LEGACY_GITHUB_REPO_STORAGE_KEY = 'khmtube_github_repo';
const REPO_SLUG_REGEX = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;

export function parseGitHubRepoSlug(input: string): string | null {
  const trimmed = input.trim().replace(/\/+$/, '').replace(/\.git$/i, '');
  if (!trimmed) return null;

  if (REPO_SLUG_REGEX.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 2) {
      const candidate = `${parts[0]}/${parts[1]}`;
      if (REPO_SLUG_REGEX.test(candidate)) {
        return candidate;
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function getConfiguredGitHubRepo(): string | null {
  const envRepo =
    typeof import.meta.env.VITE_GITHUB_REPO === 'string'
      ? parseGitHubRepoSlug(import.meta.env.VITE_GITHUB_REPO)
      : null;
  if (envRepo) return envRepo;

  try {
    const stored =
      window.localStorage.getItem(GITHUB_REPO_STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_GITHUB_REPO_STORAGE_KEY);
    return stored ? parseGitHubRepoSlug(stored) : null;
  } catch {
    return null;
  }
}

export function saveConfiguredGitHubRepo(slug: string | null): void {
  try {
    if (slug) {
      window.localStorage.setItem(GITHUB_REPO_STORAGE_KEY, slug);
    } else {
      window.localStorage.removeItem(GITHUB_REPO_STORAGE_KEY);
    }
    window.dispatchEvent(new Event('camtube-github-repo-updated'));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function buildLatestApkUrl(repoSlug: string): string {
  const [owner, repo] = repoSlug.split('/');
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest/download/camtube-debug.apk`;
}

export function buildLatestReleasePageUrl(repoSlug: string): string {
  const [owner, repo] = repoSlug.split('/');
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`;
}

interface DownloadApkButtonProps {
  lang: Language;
  variant?: 'sidebar' | 'primary' | 'outline';
  showConfigureAction?: boolean;
}

export const DownloadApkButton: React.FC<DownloadApkButtonProps> = ({
  lang,
  variant = 'outline',
  showConfigureAction = false,
}) => {
  const copy = t(lang);
  const [repoSlug, setRepoSlug] = useState<string | null>(() => getConfiguredGitHubRepo());
  const [modalOpen, setModalOpen] = useState(false);
  const [inputValue, setInputValue] = useState(() => getConfiguredGitHubRepo() ?? '');
  const [error, setError] = useState('');

  useEffect(() => {
    const syncRepo = () => {
      const next = getConfiguredGitHubRepo();
      setRepoSlug(next);
      setInputValue(next ?? '');
    };
    window.addEventListener('camtube-github-repo-updated', syncRepo);
    window.addEventListener('storage', syncRepo);
    return () => {
      window.removeEventListener('camtube-github-repo-updated', syncRepo);
      window.removeEventListener('storage', syncRepo);
    };
  }, []);

  const handleSaveRepo = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseGitHubRepoSlug(inputValue);
    if (!parsed) {
      setError(copy.apkRepoInvalidError);
      return;
    }
    setError('');
    saveConfiguredGitHubRepo(parsed);
    setRepoSlug(parsed);
  };

  const buttonClasses =
    variant === 'primary'
      ? 'inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-red-600 text-white text-xs sm:text-sm font-medium hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : variant === 'sidebar'
        ? 'w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer'
        : 'inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131924] text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer';

  const latestApkUrl = repoSlug ? buildLatestApkUrl(repoSlug) : null;
  const latestReleaseUrl = repoSlug ? buildLatestReleasePageUrl(repoSlug) : null;

  return (
    <>
      <div className={variant === 'sidebar' ? 'w-full' : 'inline-flex items-center gap-1.5'}>
        {latestApkUrl ? (
          <a
            href={latestApkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses}
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{copy.downloadAndroidApk}</span>
          </a>
        ) : (
          <button
            type="button"
            onClick={() => {
              setError('');
              setModalOpen(true);
            }}
            className={buttonClasses}
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{copy.downloadAndroidApk}</span>
          </button>
        )}

        {showConfigureAction && repoSlug && (
          <button
            type="button"
            onClick={() => {
              setError('');
              setInputValue(repoSlug);
              setModalOpen(true);
            }}
            aria-label={copy.configureGithubRepo}
            title={copy.configureGithubRepo}
            className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131924] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <Settings2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="apk-download-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="apk-download-modal-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  {copy.downloadAndroidApk}
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {copy.apkModalSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRepo} className="space-y-3">
              <div>
                <label
                  htmlFor="github-repo-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {copy.githubRepoLabel}
                </label>
                <input
                  id="github-repo-input"
                  type="text"
                  value={inputValue}
                  onChange={(e) => {
                    setInputValue(e.target.value);
                    setError('');
                  }}
                  placeholder="username/camtube"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100 font-mono-tabular focus:outline-none focus:border-red-500"
                />
                {error && (
                  <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                    {error}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  {copy.cancel}
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer"
                >
                  {copy.save}
                </button>
              </div>
            </form>

            {latestApkUrl && latestReleaseUrl && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <a
                  href={latestApkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>{copy.downloadLatestApkFile}</span>
                </a>
                <a
                  href={latestReleaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  <span>{copy.viewAllReleases}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
