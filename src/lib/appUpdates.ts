import { resolveApiUrl } from './api.ts';

const REPO_SLUG_REGEX = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const DEFAULT_RELEASE_REPO = 'mrryoutchengdev/camtubeapp';
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)/;
const RELEASE_CACHE_TTL_MS = 5 * 60 * 1000;
const DISMISSED_VERSION_STORAGE_KEY = 'camtube_dismissed_update_version';

export interface PlatformVersions {
  pwa: string;
  android: string;
  windows: string;
}

export interface LatestReleaseInfo {
  version: string | null;
  releaseUrl: string;
  androidApk: string;
  windowsExe: string;
  publishedAt: string | null;
}

export type DownloadPlatform = 'android' | 'windows' | 'other';

declare global {
  interface Window {
    camtubeDesktop?: {
      isElectron?: boolean;
      platform?: string;
    };
  }
}

export function normalizeAppVersion(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().replace(/^v+/i, '');
  return cleaned || fallback;
}

export function getBuildSourceVersion(): string {
  const raw = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';
  return normalizeAppVersion(raw, '1.0.0');
}

export function resolveReleaseRepo(): string {
  const envRepo =
    typeof import.meta.env.VITE_GITHUB_REPO === 'string'
      ? import.meta.env.VITE_GITHUB_REPO.trim().replace(/\/+$/, '').replace(/\.git$/i, '')
      : '';
  if (REPO_SLUG_REGEX.test(envRepo)) return envRepo;
  return DEFAULT_RELEASE_REPO;
}

export function buildDefaultReleaseInfo(repoSlug = resolveReleaseRepo()): LatestReleaseInfo {
  const [owner, repo] = repoSlug.split('/');
  const base = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`;
  return {
    version: null,
    releaseUrl: base,
    androidApk: base,
    windowsExe: base,
    publishedAt: null,
  };
}

export function buildDefaultPlatformVersions(): PlatformVersions {
  const base = getBuildSourceVersion();
  return {
    pwa: base,
    android: base,
    windows: base,
  };
}

function parseSemver(raw: string): [number, number, number] | null {
  const match = normalizeAppVersion(raw).match(SEMVER_RE);
  if (!match) return null;
  return [
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10),
    Number.parseInt(match[3], 10),
  ];
}

export function isNewerVersion(candidate: string | null | undefined, current: string): boolean {
  if (!candidate) return false;
  const nextParts = parseSemver(candidate);
  const currParts = parseSemver(current);
  if (!nextParts || !currParts) return false;
  for (let i = 0; i < 3; i += 1) {
    if (nextParts[i] > currParts[i]) return true;
    if (nextParts[i] < currParts[i]) return false;
  }
  return false;
}

let cachedSourceVersions: PlatformVersions | null = null;
let versionFetchPromise: Promise<PlatformVersions> | null = null;

export async function resolveSourceCodeVersions(): Promise<PlatformVersions> {
  if (cachedSourceVersions) return cachedSourceVersions;
  const defaults = buildDefaultPlatformVersions();

  if (versionFetchPromise) return versionFetchPromise;

  versionFetchPromise = fetch(resolveApiUrl('/api/app-version'), {
    cache: 'no-store',
    signal: AbortSignal.timeout(4000),
  })
    .then(async (res) => {
      if (!res.ok) return defaults;
      const data = (await res.json()) as {
        version?: unknown;
        platforms?: {
          pwa?: unknown;
          android?: unknown;
          windows?: unknown;
        };
      };
      const base = normalizeAppVersion(data.version, defaults.pwa);
      const resolved: PlatformVersions = {
        pwa: normalizeAppVersion(data.platforms?.pwa, base),
        android: normalizeAppVersion(data.platforms?.android, base),
        windows: normalizeAppVersion(data.platforms?.windows, base),
      };
      cachedSourceVersions = resolved;
      return resolved;
    })
    .catch(() => defaults)
    .finally(() => {
      versionFetchPromise = null;
    });

  return versionFetchPromise;
}

let cachedReleaseInfo: { data: LatestReleaseInfo; fetchedAt: number } | null = null;
let releaseFetchPromise: Promise<LatestReleaseInfo> | null = null;

export async function fetchLatestReleaseInfo(options?: { force?: boolean }): Promise<LatestReleaseInfo> {
  const force = Boolean(options?.force);
  if (!force && cachedReleaseInfo && Date.now() - cachedReleaseInfo.fetchedAt < RELEASE_CACHE_TTL_MS) {
    return cachedReleaseInfo.data;
  }
  if (releaseFetchPromise) return releaseFetchPromise;

  const repoSlug = resolveReleaseRepo();
  const defaults = buildDefaultReleaseInfo(repoSlug);
  const [owner, repo] = repoSlug.split('/');
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`;

  releaseFetchPromise = fetch(apiUrl, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  })
    .then(async (res) => {
      if (!res.ok) return defaults;
      const data = (await res.json()) as {
        tag_name?: unknown;
        html_url?: unknown;
        published_at?: unknown;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const assets = Array.isArray(data.assets) ? data.assets : [];
      const pick = (matcher: (name: string) => boolean): string | null => {
        const hit = assets.find(
          (a) =>
            typeof a.name === 'string' &&
            typeof a.browser_download_url === 'string' &&
            matcher(a.name.toLowerCase())
        );
        return hit?.browser_download_url ?? null;
      };

      const releaseUrl =
        typeof data.html_url === 'string' && /^https:\/\//i.test(data.html_url)
          ? data.html_url
          : defaults.releaseUrl;

      const version = normalizeAppVersion(data.tag_name) || null;
      const resolved: LatestReleaseInfo = {
        version,
        releaseUrl,
        androidApk:
          pick((n) => n.endsWith('.apk') && !n.includes('debug')) ||
          pick((n) => n.endsWith('.apk')) ||
          releaseUrl,
        windowsExe:
          pick((n) => n.endsWith('.exe')) ||
          pick((n) => n.endsWith('.msi')) ||
          releaseUrl,
        publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
      };
      cachedReleaseInfo = { data: resolved, fetchedAt: Date.now() };
      return resolved;
    })
    .catch(() => defaults)
    .finally(() => {
      releaseFetchPromise = null;
    });

  return releaseFetchPromise;
}

export function detectDownloadPlatform(): DownloadPlatform {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'other';
  }
  if (window.camtubeDesktop?.isElectron) {
    if (window.camtubeDesktop.platform === 'win32') return 'windows';
    return 'other';
  }
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  if (/Windows NT|Win64|Win32|WOW64/i.test(ua)) return 'windows';
  return 'other';
}

export function getUpdateDownloadUrl(
  release: LatestReleaseInfo,
  platform: DownloadPlatform = detectDownloadPlatform()
): string {
  if (platform === 'android') return release.androidApk;
  if (platform === 'windows') return release.windowsExe;
  return release.releaseUrl;
}

export function getDismissedUpdateVersion(): string | null {
  try {
    return window.localStorage.getItem(DISMISSED_VERSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setDismissedUpdateVersion(version: string): void {
  try {
    window.localStorage.setItem(DISMISSED_VERSION_STORAGE_KEY, normalizeAppVersion(version));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}
