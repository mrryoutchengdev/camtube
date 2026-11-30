import type { VideoCategory, YouTubeChannelResult, YouTubeVideo } from '../types.ts';
import { ytCache } from './cache.ts';
import { AUTO_FETCH_CHANNELS, fetchChannelFeed } from './youtubeFeeds.ts';

const YOUTUBE_RESULTS_BASE = 'https://www.youtube.com/results';
const FETCH_TIMEOUT_MS = 7500;
const MAX_FRESH_AGE_DAYS = 90;

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9,km;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

// YouTube official search filter `sp` tokens (base64-encoded protobuf)
const SP_FILTERS = {
  week: 'EgIIAw%3D%3D', // Upload date: This week
  month: 'EgIIBA%3D%3D', // Upload date: This month
  live: 'EgJAAQ%3D%3D', // Features: Live
} as const;

const FRESH_CATEGORY_QUERIES: Record<VideoCategory, string[]> = {
  all: [
    'cambodia khmer music official',
    'cambodia news today khmer',
    'phnom penh vlog travel cambodia',
    'khmer song new official mv',
    'football highlights today',
    'new official music video',
    'tech smartphone review new',
    'gaming gameplay highlights',
    'khmer comedy funny show new',
    'cambodia street food cooking',
    'kun khmer boxing fight new',
    'siem reap angkor travel vlog',
    'kpop new official mv',
    'movie trailer official new',
  ],
  music: [
    'khmer music official mv new',
    'cambodia song new official',
    'vannda OR g-devith OR tep boprek OR tena khmer music',
    'new official music video pop',
    'khmer remix club song new',
    'khmer acoustic cover song new',
    'kpop official music video new',
  ],
  news: [
    'cambodia news today khmer',
    'phnom penh news khmer today',
    'fresh news cambodia today',
    'world breaking news today',
    'khmer economic news cambodia',
  ],
  gaming: [
    'mobile legends cambodia gameplay',
    'pubg mobile khmer gameplay',
    'gaming highlights new gameplay',
    'ps5 pc game trailer new',
    'free fire cambodia gameplay',
  ],
  sports: [
    'cambodia football kun khmer highlights',
    'football match highlights today',
    'nba highlights today',
    'kun khmer boxing new fight',
    'premier league champions league highlights',
  ],
  movies: [
    'official movie trailer new',
    'khmer movie trailer new',
    'action film trailer official',
    'anime trailer official new',
    'movie recap review new',
  ],
  tech: [
    'cambo report smartphone review',
    'new smartphone laptop review',
    'ai technology news review',
    'web programming tutorial new',
    'iphone samsung unboxing review new',
  ],
  live: [
    'cambodia news live',
    'lofi hip hop radio live',
    'world news live stream',
    'music radio live 24/7',
  ],
  cambodia: [
    'cambodia travel angkor siem reap',
    'phnom penh street food vlog',
    'cambodia culture khmer vlog',
    'kampot koh rong travel cambodia',
  ],
  education: [
    'science documentary new',
    'english khmer learning lesson',
    'coding tutorial beginner',
  ],
  kids: [
    'kids songs educational animation',
    'cartoon story for kids new',
  ],
};

const FRESH_SHORTS_QUERIES = [
  '#shorts cambodia',
  '#shorts khmer music',
  '#shorts phnom penh food',
  '#shorts football skills',
  '#shorts comedy funny',
  '#shorts tech gadget',
  '#shorts travel nature',
  '#shorts street food',
];

export function shuffleVideos<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normalizeThumbUrl(raw: string | undefined, fallback: string): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return trimmed;
  return fallback;
}

function extractText(obj: unknown): string {
  if (!obj || typeof obj !== 'object') return '';
  const rec = obj as { simpleText?: unknown; runs?: Array<{ text?: unknown }> };
  if (typeof rec.simpleText === 'string') return rec.simpleText.trim();
  if (Array.isArray(rec.runs)) {
    return rec.runs
      .map((r) => (typeof r?.text === 'string' ? r.text : ''))
      .join('')
      .trim();
  }
  return '';
}

function parseViewCountText(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw.toLowerCase().replace(/,/g, '').trim();
  const compactMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*([kmb]|thousand|million|billion)/i);
  if (compactMatch) {
    const num = Number(compactMatch[1]);
    const unit = compactMatch[2].toLowerCase();
    if (!Number.isFinite(num)) return 0;
    if (unit === 'b' || unit === 'billion') return Math.round(num * 1_000_000_000);
    if (unit === 'm' || unit === 'million') return Math.round(num * 1_000_000);
    if (unit === 'k' || unit === 'thousand') return Math.round(num * 1_000);
  }
  const plainMatch = cleaned.match(/(\d+)/);
  return plainMatch ? Number(plainMatch[1]) || 0 : 0;
}

function parseRelativePublishedAt(raw: string): { iso: string; ageDays: number | null } {
  const now = Date.now();
  if (!raw) return { iso: new Date(now).toISOString(), ageDays: null };
  const lower = raw.toLowerCase();
  if (lower.includes('just now') || lower.includes('live') || lower.includes('watching')) {
    return { iso: new Date(now).toISOString(), ageDays: 0 };
  }

  const match = lower.match(
    /(\d+)\s*(s|sec|second|seconds|m|min|minute|minutes|h|hr|hour|hours|d|day|days|w|wk|week|weeks|mo|month|months|y|yr|year|years)\b/
  );
  if (!match) {
    return { iso: new Date(now).toISOString(), ageDays: null };
  }

  const value = Number(match[1]);
  const unit = match[2];
  let ms = 0;
  if (unit.startsWith('s')) ms = value * 1000;
  else if (unit === 'm' || unit.startsWith('min')) ms = value * 60 * 1000;
  else if (unit.startsWith('h')) ms = value * 3600 * 1000;
  else if (unit.startsWith('d')) ms = value * 86400 * 1000;
  else if (unit.startsWith('w')) ms = value * 7 * 86400 * 1000;
  else if (unit.startsWith('mo')) ms = value * 30 * 86400 * 1000;
  else if (unit.startsWith('y')) ms = value * 365 * 86400 * 1000;

  return {
    iso: new Date(Math.max(0, now - ms)).toISOString(),
    ageDays: ms / (86400 * 1000),
  };
}

function parseVideoRenderer(
  vr: Record<string, unknown>,
  defaultCategory: Exclude<VideoCategory, 'all'>
): { video: YouTubeVideo; ageDays: number | null } | null {
  const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;

  const title = extractText(vr.title) || 'YouTube Video';
  const ownerRuns = (vr.ownerText as { runs?: Array<Record<string, unknown>> } | undefined)?.runs;
  const longBylineRuns = (vr.longBylineText as { runs?: Array<Record<string, unknown>> } | undefined)?.runs;
  const firstOwnerRun = ownerRuns?.[0] ?? longBylineRuns?.[0];
  const channelTitle =
    (typeof firstOwnerRun?.text === 'string' ? firstOwnerRun.text.trim() : '') ||
    extractText(vr.ownerText) ||
    'YouTube';

  const navEndpoint = firstOwnerRun?.navigationEndpoint as
    | { browseEndpoint?: { browseId?: string } }
    | undefined;
  const rawChannelId = navEndpoint?.browseEndpoint?.browseId || '';
  const channelId = /^UC[a-zA-Z0-9_-]{18,32}$/.test(rawChannelId)
    ? rawChannelId
    : `UC_${channelTitle.replace(/[^a-zA-Z0-9]/g, '').slice(0, 18) || videoId}`;

  const chThumbs = (
    vr.channelThumbnailSupportedRenderers as {
      channelThumbnailWithLinkRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } };
    }
  )?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails;
  const channelAvatarUrl = normalizeThumbUrl(
    chThumbs?.[chThumbs.length - 1]?.url || chThumbs?.[0]?.url,
    `https://i.ytimg.com/vi/${videoId}/default.jpg`
  );

  const thumbs = (vr.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined)?.thumbnails;
  const thumbnailUrl = normalizeThumbUrl(
    thumbs?.[thumbs.length - 1]?.url || thumbs?.[0]?.url,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
  );

  const durationText = extractText(vr.lengthText);
  const badges = Array.isArray(vr.badges) ? vr.badges : [];
  const hasLiveBadge = badges.some((b) => {
    const label = String(
      (b as { metadataBadgeRenderer?: { label?: string; style?: string } })?.metadataBadgeRenderer
        ?.label || ''
    ).toUpperCase();
    const style = String(
      (b as { metadataBadgeRenderer?: { style?: string } })?.metadataBadgeRenderer?.style || ''
    ).toUpperCase();
    return label === 'LIVE' || style.includes('LIVE');
  });

  const isLive = hasLiveBadge || (!durationText && extractText(vr.viewCountText).toLowerCase().includes('watching'));
  const duration = isLive ? 'LIVE' : durationText || '3:30';

  const viewText = extractText(vr.viewCountText) || extractText(vr.shortViewCountText);
  const viewCount = parseViewCountText(viewText);

  const publishedText = extractText(vr.publishedTimeText);
  const { iso: publishedAt, ageDays } = parseRelativePublishedAt(publishedText);

  const snippetArr = Array.isArray(vr.detailedMetadataSnippets)
    ? (vr.detailedMetadataSnippets as Array<{ snippetText?: unknown }>)
    : [];
  const description =
    extractText(snippetArr[0]?.snippetText) ||
    extractText(vr.descriptionSnippet) ||
    `${channelTitle} — YouTube`;

  const navUrl = String(
    (vr.navigationEndpoint as { commandMetadata?: { webCommandMetadata?: { url?: string } } })
      ?.commandMetadata?.webCommandMetadata?.url || ''
  );
  const isShort = navUrl.includes('/shorts/') || /#shorts\b/i.test(title);

  return {
    ageDays: isLive ? 0 : ageDays,
    video: {
      id: videoId,
      title,
      titleKm: title,
      description,
      descriptionKm: description,
      channelId,
      channelTitle,
      channelAvatarUrl,
      uploadsPlaylistId: channelId.startsWith('UC') ? `UU${channelId.slice(2)}` : channelId,
      subscriberCount: '',
      thumbnailUrl,
      publishedAt,
      duration,
      viewCount,
      likeCount: Math.max(0, Math.round(viewCount * 0.03)),
      category: isLive ? 'live' : defaultCategory,
      madeForKids: false,
      isShort,
      tags: [channelTitle.toLowerCase()],
    },
  };
}

function parseChannelRenderer(cr: Record<string, unknown>): YouTubeChannelResult | null {
  const channelId = typeof cr.channelId === 'string' ? cr.channelId : '';
  if (!/^UC[a-zA-Z0-9_-]{18,32}$/.test(channelId)) return null;

  const title = extractText(cr.title);
  if (!title) return null;

  // YouTube sometimes puts @handle in subscriberCountText and "1.2M subscribers" in videoCountText
  const fieldA = extractText(cr.subscriberCountText);
  const fieldB = extractText(cr.videoCountText);
  let handle = '';
  let subscriberCount = '';
  for (const field of [fieldA, fieldB]) {
    if (!field) continue;
    if (field.startsWith('@')) handle = field;
    else if (/subscriber/i.test(field)) subscriberCount = field;
  }
  if (!subscriberCount) {
    subscriberCount = fieldB && !fieldB.startsWith('@') ? fieldB : fieldA && !fieldA.startsWith('@') ? fieldA : 'YouTube';
  }

  const thumbs = (cr.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined)?.thumbnails;
  const avatarUrl = normalizeThumbUrl(thumbs?.[thumbs.length - 1]?.url || thumbs?.[0]?.url, '');
  const description = extractText(cr.descriptionSnippet);

  return {
    channelId,
    title,
    handle: handle || undefined,
    avatarUrl,
    subscriberCount,
    description,
    uploadsPlaylistId: channelId.startsWith('UC') ? `UU${channelId.slice(2)}` : channelId,
  };
}

function parseShortLockup(
  item: Record<string, unknown>,
  defaultCategory: Exclude<VideoCategory, 'all'>
): YouTubeVideo | null {
  const vm = item.shortsLockupViewModel as Record<string, unknown> | undefined;
  if (!vm) return null;

  const reel = (
    vm.onTap as {
      innertubeCommand?: {
        reelWatchEndpoint?: {
          videoId?: string;
          thumbnail?: { thumbnails?: Array<{ url?: string }> };
        };
      };
    }
  )?.innertubeCommand?.reelWatchEndpoint;

  const videoId = typeof reel?.videoId === 'string' ? reel.videoId : '';
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;

  const accessibility = typeof vm.accessibilityText === 'string' ? vm.accessibilityText : '';
  const overlayMeta = vm.overlayMetadata as
    | { primaryText?: { content?: string }; secondaryText?: { content?: string } }
    | undefined;

  let title = overlayMeta?.primaryText?.content?.trim() || '';
  let viewText = overlayMeta?.secondaryText?.content?.trim() || '';

  if (!title && accessibility) {
    const cleaned = accessibility.replace(/\s*-\s*play Short$/i, '');
    const parts = cleaned.split(/,\s*(?=[^,]*views?$)/i);
    title = (parts[0] || cleaned).trim();
    if (!viewText && parts[1]) viewText = parts[1].trim();
  }
  if (!title) title = 'YouTube Short';

  const thumbs =
    (vm.thumbnail as { sources?: Array<{ url?: string }> } | undefined)?.sources ||
    reel?.thumbnail?.thumbnails;
  const thumbnailUrl = normalizeThumbUrl(
    thumbs?.[thumbs.length - 1]?.url || thumbs?.[0]?.url,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
  );

  const viewCount = parseViewCountText(viewText);

  return {
    id: videoId,
    title,
    titleKm: title,
    description: title,
    descriptionKm: title,
    channelId: `UC_shorts_${videoId}`,
    channelTitle: 'YouTube Shorts',
    channelAvatarUrl: `https://i.ytimg.com/vi/${videoId}/default.jpg`,
    uploadsPlaylistId: `UU_${videoId}`,
    subscriberCount: '',
    thumbnailUrl,
    publishedAt: new Date().toISOString(),
    duration: '0:45',
    viewCount,
    likeCount: Math.max(0, Math.round(viewCount * 0.04)),
    category: defaultCategory,
    madeForKids: false,
    isShort: true,
    tags: ['shorts', 'youtube'],
  };
}

function extractYtInitialData(html: string): Record<string, unknown> | null {
  const match = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});<\/script>/);
  if (!match) return null;
  try {
    return JSON.parse(match[1]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export interface LiveYouTubeSearchResult {
  videos: YouTubeVideo[];
  channels: YouTubeChannelResult[];
  shorts: YouTubeVideo[];
}

export async function searchLiveYouTube(
  query: string,
  options?: {
    recency?: 'any' | 'week' | 'month' | 'live';
    category?: VideoCategory;
    maxAgeDays?: number;
    limit?: number;
  }
): Promise<LiveYouTubeSearchResult> {
  const trimmed = query.trim().slice(0, 160);
  if (!trimmed) return { videos: [], channels: [], shorts: [] };

  const recency = options?.recency ?? 'any';
  const defaultCategory: Exclude<VideoCategory, 'all'> =
    options?.category && options.category !== 'all' ? options.category : 'cambodia';
  const limit = options?.limit ?? 30;

  let url = `${YOUTUBE_RESULTS_BASE}?search_query=${encodeURIComponent(trimmed)}`;
  if (recency === 'week') url += `&sp=${SP_FILTERS.week}`;
  else if (recency === 'month') url += `&sp=${SP_FILTERS.month}`;
  else if (recency === 'live') url += `&sp=${SP_FILTERS.live}`;

  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return { videos: [], channels: [], shorts: [] };

    const html = await res.text();
    const data = extractYtInitialData(html);
    if (!data) return { videos: [], channels: [], shorts: [] };

    const sections =
      (
        data.contents as {
          twoColumnSearchResultsRenderer?: {
            primaryContents?: {
              sectionListRenderer?: { contents?: Array<Record<string, unknown>> };
            };
          };
        }
      )?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ?? [];

    const videos: YouTubeVideo[] = [];
    const channels: YouTubeChannelResult[] = [];
    const shorts: YouTubeVideo[] = [];
    const seenVideoIds = new Set<string>();
    const seenChannelIds = new Set<string>();
    const seenShortIds = new Set<string>();

    const pushVideo = (vr: Record<string, unknown>) => {
      if (videos.length >= limit) return;
      const parsed = parseVideoRenderer(vr, defaultCategory);
      if (!parsed || seenVideoIds.has(parsed.video.id)) return;
      if (
        typeof options?.maxAgeDays === 'number' &&
        parsed.ageDays !== null &&
        parsed.ageDays > options.maxAgeDays
      ) {
        return;
      }
      seenVideoIds.add(parsed.video.id);
      videos.push(parsed.video);
    };

    for (const section of sections) {
      const contents =
        (section.itemSectionRenderer as { contents?: Array<Record<string, unknown>> } | undefined)
          ?.contents ?? [];

      for (const item of contents) {
        if (item.channelRenderer && channels.length < 4) {
          const ch = parseChannelRenderer(item.channelRenderer as Record<string, unknown>);
          if (ch && !seenChannelIds.has(ch.channelId)) {
            seenChannelIds.add(ch.channelId);
            channels.push(ch);
          }
        }

        if (item.videoRenderer) {
          pushVideo(item.videoRenderer as Record<string, unknown>);
        }

        if (item.shelfRenderer) {
          const shelfItems =
            (
              item.shelfRenderer as {
                content?: { verticalListRenderer?: { items?: Array<Record<string, unknown>> } };
              }
            )?.content?.verticalListRenderer?.items ?? [];
          for (const subItem of shelfItems) {
            if (subItem.videoRenderer) {
              pushVideo(subItem.videoRenderer as Record<string, unknown>);
            }
          }
        }

        if (item.gridShelfViewModel) {
          const gridContents =
            (item.gridShelfViewModel as { contents?: Array<Record<string, unknown>> })?.contents ??
            [];
          for (const shortItem of gridContents) {
            const parsedShort = parseShortLockup(shortItem, defaultCategory);
            if (parsedShort && !seenShortIds.has(parsedShort.id)) {
              seenShortIds.add(parsedShort.id);
              shorts.push(parsedShort);
            }
          }
        }
      }
    }

    return { videos, channels, shorts };
  } catch (err) {
    console.warn('Live YouTube search failed:', err instanceof Error ? err.message : 'unknown');
    return { videos: [], channels: [], shorts: [] };
  }
}

/**
 * Fetches ONLY fresh, recent YouTube videos for Home / Category discovery (no old hardcoded catalog!)
 * and randomizes the selection so every load/refresh feels fresh like real YouTube.
 */
export async function fetchFreshRandomYouTubeFeed(
  category: VideoCategory,
  forceRefresh = false
): Promise<YouTubeVideo[]> {
  const poolCacheKey = `yt:freshpool:v3:${category}`;
  if (!forceRefresh) {
    const cachedPool = ytCache.get<YouTubeVideo[]>(poolCacheKey);
    if (cachedPool && cachedPool.value.length >= 12) {
      return shuffleVideos(cachedPool.value).slice(0, 32);
    }
  }

  const queryPool = FRESH_CATEGORY_QUERIES[category] ?? FRESH_CATEGORY_QUERIES.all;
  // Pick random discovery queries from this category to ensure fresh variety every pull-to-refresh
  const pickedQueries = shuffleVideos(queryPool).slice(0, category === 'all' ? 4 : 3);
  const recencyMode = category === 'live' ? 'live' : 'week';

  const settledSearches = await Promise.allSettled(
    pickedQueries.map((q) =>
      searchLiveYouTube(q, {
        recency: recencyMode,
        category,
        maxAgeDays: MAX_FRESH_AGE_DAYS,
        limit: 16,
      })
    )
  );

  const freshVideos: YouTubeVideo[] = [];
  const seen = new Set<string>();

  for (const result of settledSearches) {
    if (result.status !== 'fulfilled') continue;
    for (const video of result.value.videos) {
      if (!seen.has(video.id) && !video.isShort) {
        seen.add(video.id);
        freshVideos.push(video);
      }
    }
  }

  // Supplement with brand-new RSS uploads (strictly published within MAX_FRESH_AGE_DAYS)
  if (freshVideos.length < 20) {
    const rssChannels =
      category === 'all'
        ? shuffleVideos(AUTO_FETCH_CHANNELS).slice(0, 6)
        : AUTO_FETCH_CHANNELS.filter((c) => c.category === category);

    const rssSettled = await Promise.allSettled(
      rssChannels.map((ch) => fetchChannelFeed(ch.channelId, ch))
    );
    const cutoffMs = Date.now() - MAX_FRESH_AGE_DAYS * 86400 * 1000;

    for (const res of rssSettled) {
      if (res.status !== 'fulfilled') continue;
      for (const v of res.value) {
        const pubMs = Date.parse(v.publishedAt);
        if (!Number.isNaN(pubMs) && pubMs < cutoffMs) continue; // Skip old uploads!
        if (!seen.has(v.id) && !v.isShort) {
          seen.add(v.id);
          freshVideos.push(v);
        }
      }
    }
  }

  // If This Week returned few results for a niche category, widen to This Month (still fresh!)
  if (freshVideos.length < 10 && recencyMode === 'week') {
    const monthFallback = await searchLiveYouTube(pickedQueries[0], {
      recency: 'month',
      category,
      maxAgeDays: MAX_FRESH_AGE_DAYS,
      limit: 20,
    });
    for (const v of monthFallback.videos) {
      if (!seen.has(v.id) && !v.isShort) {
        seen.add(v.id);
        freshVideos.push(v);
      }
    }
  }

  if (freshVideos.length > 0) {
    // Cache the fresh pool for 10 minutes; forceRefresh bypasses this to pull brand-new queries!
    ytCache.set(poolCacheKey, freshVideos, 10 * 60, 1);
  }

  return shuffleVideos(freshVideos).slice(0, 32);
}

/**
 * Fetches brand-new, randomized vertical YouTube Shorts from This Week.
 */
export async function fetchFreshRandomShorts(forceRefresh = false): Promise<YouTubeVideo[]> {
  const poolCacheKey = 'yt:freshshorts:v3';
  if (!forceRefresh) {
    const cachedPool = ytCache.get<YouTubeVideo[]>(poolCacheKey);
    if (cachedPool && cachedPool.value.length >= 8) {
      return shuffleVideos(cachedPool.value).slice(0, 16);
    }
  }

  const pickedQueries = shuffleVideos(FRESH_SHORTS_QUERIES).slice(0, 3);
  const settled = await Promise.allSettled(
    pickedQueries.map((q) =>
      searchLiveYouTube(q, {
        recency: 'week',
        category: 'music',
        maxAgeDays: 45,
        limit: 12,
      })
    )
  );

  const shorts: YouTubeVideo[] = [];
  const seen = new Set<string>();

  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    for (const s of res.value.shorts) {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        shorts.push(s);
      }
    }
    for (const v of res.value.videos) {
      if (v.isShort && !seen.has(v.id)) {
        seen.add(v.id);
        shorts.push(v);
      }
    }
  }

  if (shorts.length > 0) {
    ytCache.set(poolCacheKey, shorts, 10 * 60, 1);
  }

  return shuffleVideos(shorts).slice(0, 16);
}
