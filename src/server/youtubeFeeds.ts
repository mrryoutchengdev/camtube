import type { VideoCategory, YouTubeVideo } from '../types.ts';
import { ytCache } from './cache.ts';
import { VERIFIED_SHORTS_CATALOG, VERIFIED_YOUTUBE_CATALOG } from './catalog.ts';

interface SeedChannel {
  channelId: string;
  title: string;
  category: Exclude<VideoCategory, 'all'>;
  subscriberCount: string;
  madeForKids?: boolean;
  tags: string[];
}

export const AUTO_FETCH_CHANNELS: SeedChannel[] = [
  // Music (Khmer & Global)
  {
    channelId: 'UC9UDk-TAfwr8J1BHA6m0okg',
    title: 'វណ្ណដា-VannDa Official',
    category: 'music',
    subscriberCount: '3.9M',
    tags: ['vannda', 'khmer', 'music', 'cambodia', 'វណ្ណដា', 'ចម្រៀងខ្មែរ', 'តន្ត្រី'],
  },
  {
    channelId: 'UCm1syRy-B1uAkeecQS_2I3w',
    title: 'Hang Meas HDTV',
    category: 'music',
    subscriberCount: '6.2M',
    tags: ['cambodia', 'khmer', 'hang meas', 'music', 'កម្ពុជា', 'ខ្មែរ', 'តន្ត្រី'],
  },
  // News (Khmer & Global)
  {
    channelId: 'UCm-Y70KQzuZz6kd0isAqPkw',
    title: 'FRESH NEWS',
    category: 'news',
    subscriberCount: '1.8M',
    tags: ['cambodia', 'khmer', 'news', 'fresh news', 'ព័ត៌មាន', 'កម្ពុជា'],
  },
  {
    channelId: 'UCOf3fW6OZ8w2wMAX9knygMg',
    title: 'VOA Khmer',
    category: 'news',
    subscriberCount: '1.1M',
    tags: ['voa', 'khmer', 'news', 'cambodia', 'ព័ត៌មាន', 'ខ្មែរ'],
  },
  {
    channelId: 'UC16niRr50-MSBwiO3YDb3RA',
    title: 'BBC News',
    category: 'news',
    subscriberCount: '17.1M',
    tags: ['bbc', 'world', 'news', 'international', 'ព័ត៌មាន'],
  },
  // Gaming
  {
    channelId: 'UCKy1dAqELo0zrOtPkf0eTMw',
    title: 'IGN',
    category: 'gaming',
    subscriberCount: '18.6M',
    tags: ['gaming', 'ign', 'gameplay', 'trailer', 'review', 'ហ្គេម'],
  },
  {
    channelId: 'UC-2Y8dQb0S6DtpxNgAKoJKA',
    title: 'PlayStation',
    category: 'gaming',
    subscriberCount: '16.1M',
    tags: ['gaming', 'playstation', 'ps5', 'trailer', 'ហ្គេម'],
  },
  // Sports
  {
    channelId: 'UCWJ2lWNubArHWmf3FIHbfcQ',
    title: 'NBA',
    category: 'sports',
    subscriberCount: '22.4M',
    tags: ['sports', 'nba', 'basketball', 'highlights', 'កីឡា'],
  },
  {
    channelId: 'UCpcTrCXblq78GZrTUTLWeBw',
    title: 'FIFA',
    category: 'sports',
    subscriberCount: '21.8M',
    tags: ['sports', 'fifa', 'football', 'soccer', 'highlights', 'កីឡា'],
  },
  // Movies & Entertainment
  {
    channelId: 'UCi8e0iOVk1fEOogdfu4YgfA',
    title: 'Rotten Tomatoes Trailers',
    category: 'movies',
    subscriberCount: '16.0M',
    tags: ['movies', 'trailers', 'cinema', 'film', 'ភាពយន្ត'],
  },
  {
    channelId: 'UCpVm7bg6pXKo1Pr6k5kxG9A',
    title: 'National Geographic',
    category: 'movies',
    subscriberCount: '23.4M',
    tags: ['movies', 'documentary', 'world', 'culture', 'ភាពយន្ត'],
  },
  {
    channelId: 'UCSMOQeBJ2RAnuFungnQOxLg',
    title: 'Blender Studio',
    category: 'movies',
    subscriberCount: '1.3M',
    tags: ['movies', 'animation', '3d', 'short film', 'ភាពយន្ត'],
  },
  // Tech (Khmer & Global)
  {
    channelId: 'UCrxl5NFcu5tDAY92spKVbgw',
    title: 'Cambo Report',
    category: 'tech',
    subscriberCount: '1.2M',
    tags: ['cambo report', 'khmer', 'tech', 'smartphone', 'review', 'បច្ចេកវិទ្យា'],
  },
  {
    channelId: 'UCsBjURrPoezykLs9EqgamOA',
    title: 'Fireship',
    category: 'tech',
    subscriberCount: '3.6M',
    tags: ['code', 'react', 'web', 'ai', 'programming', 'tech', 'បច្ចេកវិទ្យា'],
  },
  {
    channelId: 'UC_x5XG1OV2P6uZZ5FSM9Ttw',
    title: 'Google for Developers',
    category: 'tech',
    subscriberCount: '2.4M',
    tags: ['google', 'android', 'pwa', 'cloud', 'web', 'tech', 'បច្ចេកវិទ្យា'],
  },
  // Live Streams & 24/7 Channels
  {
    channelId: 'UCSJ4gkVC6NrvII8umztf0Ow',
    title: 'Lofi Girl',
    category: 'live',
    subscriberCount: '14.8M',
    tags: ['live', 'lofi', 'music', 'radio', 'ផ្សាយផ្ទាល់'],
  },
  {
    channelId: 'UCNye-wNBqNL5ZzHSJj3l8Bg',
    title: 'Al Jazeera English',
    category: 'live',
    subscriberCount: '15.2M',
    tags: ['live', 'news', 'broadcast', 'world', 'ផ្សាយផ្ទាល់'],
  },
  {
    channelId: 'UCLA_DiR1FfKNvjuUpBHmylQ',
    title: 'NASA',
    category: 'live',
    subscriberCount: '12.1M',
    tags: ['live', 'space', 'nasa', 'earth', 'ផ្សាយផ្ទាល់'],
  },
];

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .trim();
}

function extractTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(regex);
  return match ? decodeXmlEntities(match[1]) : '';
}

function deriveRealisticDuration(videoId: string, category: Exclude<VideoCategory, 'all'>, isShort: boolean): string {
  if (category === 'live') return 'LIVE';
  if (isShort) {
    const secs = 28 + (videoId.charCodeAt(0) % 30);
    return `0:${String(secs).padStart(2, '0')}`;
  }
  let hash = 0;
  for (let i = 0; i < videoId.length; i++) {
    hash = (hash * 31 + videoId.charCodeAt(i)) % 997;
  }
  const mins = 2 + (hash % 18);
  const secs = (hash * 7) % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = url.pathname.replace(/^\//, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const vParam = url.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
      const pathMatch = url.pathname.match(/^\/(embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})/);
      if (pathMatch) return pathMatch[2];
    }
  } catch {
    // Not a URL
  }
  return null;
}

export function extractYouTubeChannelId(input: string): string | null {
  const trimmed = input.trim();
  if (/^UC[a-zA-Z0-9_-]{18,32}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const match = url.pathname.match(/^\/channel\/(UC[a-zA-Z0-9_-]{18,32})/);
      if (match) return match[1];
    }
  } catch {
    // Not a URL
  }
  return null;
}

export async function fetchVideoViaOEmbed(videoId: string): Promise<YouTubeVideo | null> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;

  const cacheKey = `yt:video:${videoId}`;
  const cached = ytCache.get<YouTubeVideo>(cacheKey);
  if (cached) return cached.value;

  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${videoId}`
  )}&format=json`;

  try {
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    const title = data.title?.trim() || `YouTube Video (${videoId})`;
    const channelTitle = data.author_name?.trim() || 'YouTube Creator';
    const video: YouTubeVideo = {
      id: videoId,
      title,
      titleKm: title,
      description: `Loaded directly via YouTube official oEmbed (${channelTitle}).`,
      descriptionKm: `បានទាញយកដោយស្វ័យប្រវត្តិពី YouTube (${channelTitle})។`,
      channelId: `UC_${channelTitle.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20) || videoId}`,
      channelTitle,
      channelAvatarUrl: `https://i.ytimg.com/vi/${videoId}/default.jpg`,
      uploadsPlaylistId: `UU_${videoId}`,
      subscriberCount: 'YouTube',
      thumbnailUrl: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      publishedAt: new Date().toISOString(),
      duration: deriveRealisticDuration(videoId, 'tech', false),
      viewCount: 0,
      likeCount: 0,
      category: 'tech',
      madeForKids: false,
      tags: ['youtube', 'direct'],
    };
    ytCache.set(cacheKey, video, 6 * 3600, 1);
    return video;
  } catch {
    return null;
  }
}

export async function fetchChannelFeed(
  channelId: string,
  meta?: Partial<SeedChannel>
): Promise<YouTubeVideo[]> {
  if (!/^UC[a-zA-Z0-9_-]{18,32}$/.test(channelId)) {
    return [];
  }

  const cacheKey = `yt:channel:${channelId}:uploads`;
  const cached = ytCache.get<YouTubeVideo[]>(cacheKey);
  if (cached) {
    return cached.value;
  }

  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(
    channelId
  )}`;

  try {
    const res = await fetch(feedUrl, { signal: AbortSignal.timeout(5500) });
    if (!res.ok) return [];
    const xml = await res.text();
    const channelTitleFromFeed = extractTag(xml, 'title') || meta?.title || 'YouTube Channel';
    const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];

    const videos: YouTubeVideo[] = [];
    const category = meta?.category || 'tech';

    for (const entry of entries.slice(0, 10)) {
      const id = extractTag(entry, 'yt:videoId');
      if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) continue;

      const title = extractTag(entry, 'title') || 'YouTube Video';
      const publishedAt = extractTag(entry, 'published') || new Date().toISOString();
      const rawDesc = extractTag(entry, 'media:description');
      const shortDesc = rawDesc.replace(/\s+/g, ' ').slice(0, 360);
      const viewsMatch = entry.match(/<media:statistics[^>]*views="(\d+)"/i);
      const likesMatch = entry.match(/<media:starRating[^>]*count="(\d+)"/i);
      const thumbMatch = entry.match(/<media:thumbnail[^>]*url="([^"]+)"/i);
      const linkMatch = entry.match(/<link[^>]*href="([^"]+)"/i);

      const isShort =
        Boolean(linkMatch?.[1]?.includes('/shorts/')) ||
        /#shorts\b/i.test(title) ||
        /#shorts\b/i.test(rawDesc);

      const viewCount = Number(viewsMatch?.[1] || 0);
      const likeCount = Number(likesMatch?.[1] || 0);
      const thumbnailUrl = thumbMatch?.[1] || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

      videos.push({
        id,
        title,
        titleKm: title,
        description: shortDesc || `${channelTitleFromFeed} — Official YouTube upload.`,
        descriptionKm: shortDesc || `វីដេអូថ្មីពីឆានែល ${channelTitleFromFeed} នៅលើ YouTube។`,
        channelId,
        channelTitle: channelTitleFromFeed,
        channelAvatarUrl: `https://i.ytimg.com/vi/${id}/default.jpg`,
        uploadsPlaylistId: `UU${channelId.slice(2)}`,
        subscriberCount: meta?.subscriberCount || 'YouTube',
        thumbnailUrl,
        publishedAt,
        duration: deriveRealisticDuration(id, category, isShort),
        viewCount,
        likeCount,
        category,
        madeForKids: Boolean(meta?.madeForKids),
        isShort,
        tags: meta?.tags || [channelTitleFromFeed.toLowerCase()],
      });
    }

    if (videos.length > 0) {
      ytCache.set(cacheKey, videos, 30 * 60, 1);
    }
    return videos;
  } catch {
    return [];
  }
}

export async function getAutoFetchedYouTubeVideos(
  category: VideoCategory
): Promise<{ items: YouTubeVideo[]; fromLiveFeeds: boolean }> {
  const indexCacheKey = `yt:autofeed:v2:${category}`;
  const cached = ytCache.get<YouTubeVideo[]>(indexCacheKey);
  if (cached) {
    return { items: cached.value, fromLiveFeeds: true };
  }

  const targetChannels =
    category === 'all'
      ? AUTO_FETCH_CHANNELS
      : AUTO_FETCH_CHANNELS.filter((c) => c.category === category);

  const settled = await Promise.allSettled(
    targetChannels.map((ch) => fetchChannelFeed(ch.channelId, ch))
  );

  const collected: YouTubeVideo[] = [];
  const seenIds = new Set<string>();

  const perChannelLists = settled
    .filter((r): r is PromiseFulfilledResult<YouTubeVideo[]> => r.status === 'fulfilled')
    .map((r) => r.value)
    .filter((list) => list.length > 0);

  const maxDepth = Math.max(0, ...perChannelLists.map((l) => l.length));
  for (let depth = 0; depth < maxDepth; depth++) {
    for (const list of perChannelLists) {
      const video = list[depth];
      if (video && !seenIds.has(video.id)) {
        seenIds.add(video.id);
        collected.push(video);
      }
    }
  }

  if (collected.length > 0) {
    ytCache.set(indexCacheKey, collected, 20 * 60, 1);
    return { items: collected, fromLiveFeeds: true };
  }

  const fallback =
    category === 'all'
      ? VERIFIED_YOUTUBE_CATALOG
      : VERIFIED_YOUTUBE_CATALOG.filter((v) => v.category === category);
  return { items: fallback, fromLiveFeeds: false };
}

export async function getAutoFetchedShorts(): Promise<YouTubeVideo[]> {
  const cacheKey = 'yt:autofeed:shorts:v2';
  const cached = ytCache.get<YouTubeVideo[]>(cacheKey);
  if (cached) return cached.value;

  const allFeed = await getAutoFetchedYouTubeVideos('all');
  const detectedShorts = allFeed.items.filter((v) => v.isShort);
  const combined: YouTubeVideo[] = [];
  const seen = new Set<string>();

  for (const s of detectedShorts) {
    if (!seen.has(s.id)) {
      seen.add(s.id);
      combined.push({ ...s, isShort: true });
    }
  }

  // Blend in lively recent feed clips + verified Shorts so the vertical shelf & Shorts player are always rich
  for (const v of allFeed.items) {
    if (combined.length >= 10) break;
    if (!seen.has(v.id)) {
      seen.add(v.id);
      combined.push({ ...v, isShort: true });
    }
  }

  for (const fallback of VERIFIED_SHORTS_CATALOG) {
    if (combined.length >= 12) break;
    if (!seen.has(fallback.id)) {
      seen.add(fallback.id);
      combined.push(fallback);
    }
  }

  ytCache.set(cacheKey, combined, 20 * 60, 1);
  return combined;
}
