import type { VideoCategory, YouTubeChannelResult, YouTubeVideo } from '../types.ts';
import { shuffleVideos } from './youtubeSearch.ts';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const FETCH_TIMEOUT_MS = 7000;

function getAdminYouTubeApiKey(): string {
  return process.env.YOUTUBE_API_KEY?.trim() || '';
}

export function hasAdminYouTubeApiKey(): boolean {
  return getAdminYouTubeApiKey().length >= 20;
}

function parseIsoDuration(iso: string | undefined): { label: string; totalSeconds: number } {
  if (!iso || typeof iso !== 'string') return { label: '0:00', totalSeconds: 0 };
  if (iso === 'P0D') return { label: 'LIVE', totalSeconds: 0 };
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return { label: '0:00', totalSeconds: 0 };
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  const totalSeconds = hours * 3600 + minutes * 60 + seconds;

  if (hours > 0) {
    return {
      label: `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`,
      totalSeconds,
    };
  }
  return {
    label: `${minutes}:${String(seconds).padStart(2, '0')}`,
    totalSeconds,
  };
}

function formatSubscriberCount(raw: string | undefined): string {
  const num = Number(raw || 0);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(1)}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

function mapCategoryToSearchDefaults(category: VideoCategory): {
  query: string;
  videoCategoryId?: string;
  eventType?: 'live';
} {
  switch (category) {
    case 'music':
      return { query: 'khmer music official mv OR cambodia song', videoCategoryId: '10' };
    case 'news':
      return { query: 'cambodia news khmer', videoCategoryId: '25' };
    case 'gaming':
      return { query: 'gaming highlights gameplay', videoCategoryId: '20' };
    case 'sports':
      return { query: 'football sports highlights cambodia', videoCategoryId: '17' };
    case 'movies':
      return { query: 'official movie trailer khmer OR cinema', videoCategoryId: '1' };
    case 'tech':
      return { query: 'technology smartphone review', videoCategoryId: '28' };
    case 'live':
      return { query: 'live news music cambodia', eventType: 'live' };
    case 'cambodia':
      return { query: 'cambodia travel phnom penh angkor' };
    case 'education':
      return { query: 'education science tutorial', videoCategoryId: '27' };
    case 'kids':
      return { query: 'kids cartoon educational songs' };
    case 'all':
    default:
      return { query: 'cambodia khmer trending music news' };
  }
}

interface RawYtThumbnailSet {
  maxres?: { url?: string };
  high?: { url?: string };
  medium?: { url?: string };
  default?: { url?: string };
}

interface RawYtVideoItem {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    channelId?: string;
    channelTitle?: string;
    publishedAt?: string;
    thumbnails?: RawYtThumbnailSet;
    tags?: string[];
    categoryId?: string;
    liveBroadcastContent?: string;
  };
  contentDetails?: {
    duration?: string;
  };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
  };
  status?: {
    madeForKids?: boolean;
  };
}

interface RawYtChannelItem {
  id?: string;
  snippet?: {
    thumbnails?: RawYtThumbnailSet;
  };
  statistics?: {
    subscriberCount?: string;
  };
  contentDetails?: {
    relatedPlaylists?: {
      uploads?: string;
    };
  };
}

function inferCategoryFromYtId(
  categoryId: string | undefined,
  fallback: Exclude<VideoCategory, 'all'>,
  liveBroadcastContent?: string
): Exclude<VideoCategory, 'all'> {
  if (liveBroadcastContent === 'live') return 'live';
  switch (categoryId) {
    case '10':
      return 'music';
    case '25':
      return 'news';
    case '20':
      return 'gaming';
    case '17':
      return 'sports';
    case '1':
      return 'movies';
    case '28':
      return 'tech';
    case '27':
      return 'education';
    default:
      return fallback;
  }
}

async function ytApiGet<T>(endpoint: string, params: Record<string, string>): Promise<T | null> {
  const apiKey = getAdminYouTubeApiKey();
  if (!apiKey) return null;

  const url = new URL(`${YOUTUBE_API_BASE}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v);
  }
  url.searchParams.set('key', apiKey);

  try {
    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      // Never log the URL because it contains the server API key query parameter
      console.warn(`YouTube Data API v3 ${endpoint} returned HTTP ${res.status}`);
      return null;
    }
    return (await res.json()) as T;
  } catch (err) {
    console.warn(`YouTube Data API v3 ${endpoint} request failed:`, err instanceof Error ? err.message : 'unknown');
    return null;
  }
}

async function fetchChannelMap(
  channelIds: string[]
): Promise<Map<string, { avatarUrl: string; subscriberCount: string; uploadsPlaylistId: string }>> {
  const uniqueIds = Array.from(new Set(channelIds.filter(Boolean))).slice(0, 50);
  const map = new Map<string, { avatarUrl: string; subscriberCount: string; uploadsPlaylistId: string }>();
  if (uniqueIds.length === 0) return map;

  const data = await ytApiGet<{ items?: RawYtChannelItem[] }>('channels', {
    part: 'snippet,statistics,contentDetails',
    id: uniqueIds.join(','),
    maxResults: String(uniqueIds.length),
  });

  for (const ch of data?.items ?? []) {
    if (!ch.id) continue;
    const avatarUrl =
      ch.snippet?.thumbnails?.default?.url ||
      ch.snippet?.thumbnails?.medium?.url ||
      ch.snippet?.thumbnails?.high?.url ||
      '';
    const subscriberCount = formatSubscriberCount(ch.statistics?.subscriberCount);
    const uploadsPlaylistId =
      ch.contentDetails?.relatedPlaylists?.uploads ||
      (ch.id.startsWith('UC') ? `UU${ch.id.slice(2)}` : ch.id);
    map.set(ch.id, { avatarUrl, subscriberCount, uploadsPlaylistId });
  }
  return map;
}

async function hydrateVideosByIds(
  videoIds: string[],
  defaultCategory: Exclude<VideoCategory, 'all'>,
  forceShorts = false
): Promise<YouTubeVideo[] | null> {
  const uniqueIds = Array.from(new Set(videoIds.filter((id) => /^[a-zA-Z0-9_-]{6,32}$/.test(id)))).slice(
    0,
    36
  );
  if (uniqueIds.length === 0) return [];

  const data = await ytApiGet<{ items?: RawYtVideoItem[] }>('videos', {
    part: 'snippet,contentDetails,statistics,status',
    id: uniqueIds.join(','),
    maxResults: String(uniqueIds.length),
  });
  if (!data || !Array.isArray(data.items)) return null;

  const channelIds = data.items.map((item) => item.snippet?.channelId || '').filter(Boolean);
  const channelMap = await fetchChannelMap(channelIds);

  return data.items
    .filter((item): item is RawYtVideoItem & { id: string } => typeof item.id === 'string' && Boolean(item.id))
    .map((item) => {
      const snippet = item.snippet ?? {};
      const channelId = snippet.channelId || 'UC_unknown';
      const channelInfo = channelMap.get(channelId);
      const { label: durationLabel, totalSeconds } = parseIsoDuration(item.contentDetails?.duration);
      const isLive = snippet.liveBroadcastContent === 'live';
      const title = snippet.title?.trim() || 'YouTube Video';
      const description = snippet.description?.trim() || '';
      const thumbnailUrl =
        snippet.thumbnails?.high?.url ||
        snippet.thumbnails?.medium?.url ||
        snippet.thumbnails?.maxres?.url ||
        `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;

      const category = inferCategoryFromYtId(
        snippet.categoryId,
        defaultCategory,
        snippet.liveBroadcastContent
      );

      const isShort =
        forceShorts ||
        (totalSeconds > 0 && totalSeconds <= 62 && !isLive) ||
        /#shorts\b/i.test(`${title} ${description}`);

      return {
        id: item.id,
        title,
        titleKm: title,
        description,
        descriptionKm: description,
        channelId,
        channelTitle: snippet.channelTitle?.trim() || 'YouTube',
        channelAvatarUrl: channelInfo?.avatarUrl || `https://i.ytimg.com/vi/${item.id}/default.jpg`,
        uploadsPlaylistId:
          channelInfo?.uploadsPlaylistId || (channelId.startsWith('UC') ? `UU${channelId.slice(2)}` : channelId),
        subscriberCount: channelInfo?.subscriberCount || '',
        thumbnailUrl,
        publishedAt: snippet.publishedAt || new Date().toISOString(),
        duration: isLive ? 'LIVE' : durationLabel,
        viewCount: Number(item.statistics?.viewCount || 0) || 0,
        likeCount: Number(item.statistics?.likeCount || 0) || 0,
        category,
        madeForKids: Boolean(item.status?.madeForKids),
        isShort,
        tags: Array.isArray(snippet.tags) ? snippet.tags.slice(0, 12) : [],
      };
    });
}

export async function searchYouTubeWithAdminKey(
  query: string,
  category: VideoCategory
): Promise<{ videos: YouTubeVideo[]; channels: YouTubeChannelResult[] } | null> {
  if (!hasAdminYouTubeApiKey()) return null;

  const trimmedQuery = query.trim();
  const fallbackCategory: Exclude<VideoCategory, 'all'> = category === 'all' ? 'cambodia' : category;

  // For Home/Category browse (empty query), fetch ONLY recent videos (last 45 days) and shuffle randomly
  if (!trimmedQuery) {
    const publishedAfter = new Date(Date.now() - 45 * 86400 * 1000).toISOString();
    const defaults = mapCategoryToSearchDefaults(category);
    const searchParams: Record<string, string> = {
      part: 'snippet',
      type: 'video',
      videoEmbeddable: 'true',
      safeSearch: 'moderate',
      order: 'date',
      publishedAfter,
      maxResults: '30',
      q: defaults.query,
    };
    if (defaults.videoCategoryId) {
      searchParams.videoCategoryId = defaults.videoCategoryId;
    }
    if (defaults.eventType) {
      searchParams.eventType = defaults.eventType;
      delete searchParams.publishedAfter;
    }

    const searchRes = await ytApiGet<{ items?: Array<{ id?: { videoId?: string } }> }>(
      'search',
      searchParams
    );
    if (!searchRes || !Array.isArray(searchRes.items)) return null;

    const videoIds = searchRes.items
      .map((item) => item.id?.videoId || '')
      .filter((id) => Boolean(id));
    if (videoIds.length === 0) return { videos: [], channels: [] };

    const hydrated = await hydrateVideosByIds(videoIds, fallbackCategory, false);
    if (!hydrated) return null;
    return { videos: shuffleVideos(hydrated), channels: [] };
  }

  // For explicit user searches, return BOTH matching channels AND matching videos across all of YouTube
  const searchRes = await ytApiGet<{
    items?: Array<{
      id?: { kind?: string; videoId?: string; channelId?: string };
      snippet?: {
        title?: string;
        description?: string;
        thumbnails?: RawYtThumbnailSet;
      };
    }>;
  }>('search', {
    part: 'snippet',
    type: 'video,channel',
    safeSearch: 'moderate',
    maxResults: '28',
    q: trimmedQuery,
  });
  if (!searchRes || !Array.isArray(searchRes.items)) return null;

  const videoIds: string[] = [];
  const rawChannelIds: string[] = [];
  const rawChannelSnippets = new Map<string, { title: string; description: string; thumb: string }>();

  for (const item of searchRes.items) {
    if (item.id?.videoId) {
      videoIds.push(item.id.videoId);
    } else if (item.id?.channelId) {
      rawChannelIds.push(item.id.channelId);
      rawChannelSnippets.set(item.id.channelId, {
        title: item.snippet?.title?.trim() || 'YouTube Channel',
        description: item.snippet?.description?.trim() || '',
        thumb:
          item.snippet?.thumbnails?.medium?.url ||
          item.snippet?.thumbnails?.default?.url ||
          '',
      });
    }
  }

  const [hydratedVideos, channelMap] = await Promise.all([
    videoIds.length > 0 ? hydrateVideosByIds(videoIds, fallbackCategory, false) : Promise.resolve([]),
    rawChannelIds.length > 0 ? fetchChannelMap(rawChannelIds) : Promise.resolve(new Map()),
  ]);

  const channels: YouTubeChannelResult[] = rawChannelIds.slice(0, 4).map((chId) => {
    const snip = rawChannelSnippets.get(chId);
    const details = channelMap.get(chId);
    return {
      channelId: chId,
      title: snip?.title || 'YouTube Channel',
      avatarUrl: details?.avatarUrl || snip?.thumb || '',
      subscriberCount: details?.subscriberCount ? `${details.subscriberCount} subscribers` : 'YouTube',
      description: snip?.description || '',
      uploadsPlaylistId:
        details?.uploadsPlaylistId || (chId.startsWith('UC') ? `UU${chId.slice(2)}` : chId),
    };
  });

  return {
    videos: hydratedVideos ?? [],
    channels,
  };
}

export async function fetchShortsWithAdminKey(): Promise<YouTubeVideo[] | null> {
  if (!hasAdminYouTubeApiKey()) return null;

  const publishedAfter = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
  const searchRes = await ytApiGet<{ items?: Array<{ id?: { videoId?: string } }> }>('search', {
    part: 'snippet',
    type: 'video',
    videoDuration: 'short',
    videoEmbeddable: 'true',
    safeSearch: 'moderate',
    publishedAfter,
    maxResults: '18',
    q: '#shorts cambodia OR khmer music OR highlights',
  });
  if (!searchRes || !Array.isArray(searchRes.items)) return null;

  const videoIds = searchRes.items
    .map((item) => item.id?.videoId || '')
    .filter((id) => Boolean(id));
  if (videoIds.length === 0) return [];

  const hydrated = await hydrateVideosByIds(videoIds, 'music', true);
  return hydrated ? shuffleVideos(hydrated) : null;
}

export async function fetchVideosBatchWithAdminKey(ids: string[]): Promise<YouTubeVideo[] | null> {
  if (!hasAdminYouTubeApiKey()) return null;
  return hydrateVideosByIds(ids, 'music', false);
}

export async function fetchChannelUploadsWithAdminKey(channelId: string): Promise<YouTubeVideo[] | null> {
  if (!hasAdminYouTubeApiKey()) return null;

  const uploadsPlaylistId = channelId.startsWith('UC') ? `UU${channelId.slice(2)}` : '';
  if (uploadsPlaylistId) {
    const playlistRes = await ytApiGet<{
      items?: Array<{ contentDetails?: { videoId?: string } }>;
    }>('playlistItems', {
      part: 'contentDetails',
      playlistId: uploadsPlaylistId,
      maxResults: '20',
    });
    const videoIds = (playlistRes?.items ?? [])
      .map((item) => item.contentDetails?.videoId || '')
      .filter(Boolean);
    if (videoIds.length > 0) {
      return hydrateVideosByIds(videoIds, 'cambodia', false);
    }
  }

  const searchRes = await ytApiGet<{ items?: Array<{ id?: { videoId?: string } }> }>('search', {
    part: 'snippet',
    type: 'video',
    channelId,
    order: 'date',
    maxResults: '20',
  });
  if (!searchRes || !Array.isArray(searchRes.items)) return null;

  const videoIds = searchRes.items.map((item) => item.id?.videoId || '').filter(Boolean);
  if (videoIds.length === 0) return [];
  return hydrateVideosByIds(videoIds, 'cambodia', false);
}
