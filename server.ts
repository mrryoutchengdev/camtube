import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { normalizeSearchQuery, ytCache } from './src/server/cache.ts';
import { VERIFIED_YOUTUBE_CATALOG } from './src/server/catalog.ts';
import { encryptToken } from './src/server/crypto.ts';
import { getOrCreateAppSecret, sqliteDb } from './src/server/db.ts';
import { quotaManager } from './src/server/quota.ts';
import {
  extractYouTubeChannelId,
  extractYouTubeVideoId,
  fetchChannelFeed,
  fetchVideoViaOEmbed,
  getAutoFetchedShorts,
  getAutoFetchedYouTubeVideos,
} from './src/server/youtubeFeeds.ts';
import type {
  PlaylistItemRecord,
  PlaylistRecord,
  RatingState,
  SearchHistoryRecord,
  SubscriptionRecord,
  VideoCategory,
  VideoCommentRecord,
  VideoInteractionRecord,
  WatchHistoryRecord,
  WatchLaterRecord,
  YouTubeVideo,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const UPLOADS_DIR = path.resolve(__dirname, 'public', 'uploads');

const ALLOWED_CATEGORIES: VideoCategory[] = [
  'all',
  'music',
  'news',
  'gaming',
  'sports',
  'movies',
  'tech',
  'live',
  'cambodia',
  'education',
  'kids',
];

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Auto-generate and persist application encryption & session secrets in SQLite on first run
getOrCreateAppSecret('token_encryption_key', 32);
getOrCreateAppSecret('session_signing_secret', 32);

function getClientRateKey(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const ip = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : req.ip || 'local';
  return ip;
}

function extractValidatedUserKey(req: express.Request): string | null {
  const raw = req.headers['x-user-key'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeSafeUrl(url: unknown, maxLen = 500): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim().slice(0, maxLen);
  if (!trimmed) return '';
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return '';
}

function detectImageExtension(buffer: Buffer): { ext: string; mime: string } | null {
  if (buffer.length < 12) return null;
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function filterCatalog(normalizedQuery: string, category: VideoCategory): YouTubeVideo[] {
  return VERIFIED_YOUTUBE_CATALOG.filter((video) => {
    if (category !== 'all' && video.category !== category) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystack = [
      video.title,
      video.titleKm,
      video.description,
      video.descriptionKm,
      video.channelTitle,
      video.category,
      ...video.tags,
    ]
      .join(' ')
      .toLowerCase();
    return normalizedQuery.split(' ').every((term) => haystack.includes(term));
  });
}

function mapPlaylistRow(row: Record<string, unknown>): PlaylistRecord {
  const cat = String(row.category || 'tech') as VideoCategory;
  return {
    id: String(row.id),
    ownerId: String(row.user_key),
    title: String(row.title),
    description: String(row.description || ''),
    category: ALLOWED_CATEGORIES.includes(cat) ? cat : 'tech',
    coverImageUrl: String(row.cover_image_url || ''),
    isPublic: Number(row.is_public) === 1,
    videoCount: Number(row.video_count || 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapPlaylistItemRow(row: Record<string, unknown>): PlaylistItemRecord {
  return {
    id: String(row.id),
    playlistId: String(row.playlist_id),
    ownerId: String(row.user_key),
    videoId: String(row.video_id),
    title: String(row.title),
    channelId: String(row.channel_id),
    channelTitle: String(row.channel_title),
    thumbnailUrl: String(row.thumbnail_url),
    duration: String(row.duration || ''),
    notes: String(row.notes || ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapHistoryRow(row: Record<string, unknown>): WatchHistoryRecord {
  return {
    id: String(row.id),
    videoId: String(row.video_id),
    title: String(row.title),
    channelId: String(row.channel_id),
    channelTitle: String(row.channel_title),
    thumbnailUrl: String(row.thumbnail_url),
    duration: String(row.duration || ''),
    watchedAt: String(row.watched_at),
  };
}

function getWatchHistoryForUser(userKey: string): WatchHistoryRecord[] {
  const rows = sqliteDb
    .prepare(
      `SELECT id, video_id, title, channel_id, channel_title, thumbnail_url, duration, watched_at
       FROM watch_history
       WHERE user_key = ?
       ORDER BY watched_at DESC
       LIMIT 30`
    )
    .all(userKey) as Record<string, unknown>[];
  return rows.map(mapHistoryRow);
}

function getSearchHistoryForUser(userKey: string): SearchHistoryRecord[] {
  const rows = sqliteDb
    .prepare(
      `SELECT id, query, searched_at
       FROM search_history
       WHERE user_key = ?
       ORDER BY searched_at DESC
       LIMIT 15`
    )
    .all(userKey) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    query: String(row.query),
    searchedAt: String(row.searched_at),
  }));
}

function getWatchLaterForUser(userKey: string): WatchLaterRecord[] {
  const rows = sqliteDb
    .prepare(
      `SELECT video_id, title, channel_id, channel_title, thumbnail_url, duration, added_at
       FROM watch_later
       WHERE user_key = ?
       ORDER BY added_at DESC
       LIMIT 100`
    )
    .all(userKey) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: `${userKey}_${String(row.video_id)}`,
    videoId: String(row.video_id),
    title: String(row.title),
    channelId: String(row.channel_id),
    channelTitle: String(row.channel_title),
    thumbnailUrl: String(row.thumbnail_url),
    duration: String(row.duration || ''),
    addedAt: String(row.added_at),
  }));
}

function getCommentsForVideo(videoId: string): VideoCommentRecord[] {
  const rows = sqliteDb
    .prepare(
      `SELECT id, video_id, user_key, author_name, content, created_at
       FROM video_comments
       WHERE video_id = ?
       ORDER BY created_at DESC
       LIMIT 100`
    )
    .all(videoId) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    videoId: String(row.video_id),
    ownerId: String(row.user_key),
    authorName: String(row.author_name),
    content: String(row.content),
    createdAt: String(row.created_at),
  }));
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '4mb' }));
  app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d', index: false }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'camtube-api-gateway',
      storage: 'sqlite',
      youtubeSource: 'no-key-rss-oembed',
    });
  });

  // Zero-Key YouTube Shorts Feed
  app.get('/api/youtube/shorts', async (_req, res) => {
    try {
      const items = await getAutoFetchedShorts();
      return res.json({ items });
    } catch {
      return res.status(500).json({ error: 'Failed loading Shorts feed.' });
    }
  });

  // =========================================================================
  // Zero-Key YouTube Discovery & Metadata Proxy (Official RSS + oEmbed + SQLite Cache)
  // =========================================================================
  app.get('/api/youtube/search', async (req, res) => {
    const rateCheck = quotaManager.checkRateLimit(getClientRateKey(req));
    if (!rateCheck.allowed) {
      return res.status(429).json({
        error: 'Rate limit exceeded. Please try again later.',
        resetInSeconds: rateCheck.resetInSeconds,
      });
    }

    const rawQuery = typeof req.query.q === 'string' ? req.query.q : '';
    const rawCategory = typeof req.query.category === 'string' ? req.query.category : 'all';
    const category: VideoCategory = ALLOWED_CATEGORIES.includes(rawCategory as VideoCategory)
      ? (rawCategory as VideoCategory)
      : 'all';
    const pageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken.slice(0, 64) : 'first';

    // 1. Direct YouTube Video URL or 11-char Video ID -> official YouTube oEmbed (0 API key)
    const directVideoId = extractYouTubeVideoId(rawQuery);
    if (directVideoId) {
      const video = await fetchVideoViaOEmbed(directVideoId);
      if (video) {
        const log = quotaManager.recordUsage({
          bucketName: 'general_units',
          endpoint: `oembed (${directVideoId})`,
          unitsUsed: 1,
          cacheHit: false,
          source: 'youtube_auto_feed',
        });
        return res.json({
          items: [video],
          cacheHit: false,
          cacheKey: `yt:video:${directVideoId}`,
          circuitBreakerFallback: false,
          source: 'youtube_auto_feed',
          quotaLog: log,
        });
      }
    }

    // 2. Direct YouTube Channel URL or Channel ID -> official YouTube Atom RSS feed (0 API key)
    const directChannelId = extractYouTubeChannelId(rawQuery);
    if (directChannelId) {
      const channelVideos = await fetchChannelFeed(directChannelId);
      const log = quotaManager.recordUsage({
        bucketName: 'general_units',
        endpoint: `channel.feed (${directChannelId.slice(0, 12)})`,
        unitsUsed: 1,
        cacheHit: false,
        source: 'youtube_auto_feed',
      });
      return res.json({
        items: channelVideos,
        cacheHit: false,
        cacheKey: `yt:channel:${directChannelId}:uploads`,
        circuitBreakerFallback: false,
        source: 'youtube_auto_feed',
        quotaLog: log,
      });
    }

    const normalizedQuery = normalizeSearchQuery(rawQuery);
    const cacheKey = `yt:search:${normalizedQuery || '_home_'}:${category}:${pageToken}`;

    const cached = ytCache.get<YouTubeVideo[]>(cacheKey);
    if (cached) {
      const log = quotaManager.recordUsage({
        bucketName: 'search_list',
        endpoint: `search.list (${normalizedQuery || category})`,
        unitsUsed: 0,
        cacheHit: true,
        source: 'cache',
      });
      return res.json({
        items: cached.value,
        cacheHit: true,
        cacheKey,
        circuitBreakerFallback: false,
        source: 'cache',
        quotaLog: log,
      });
    }

    const breakerTripped = quotaManager.isCircuitBreakerTripped('search_list');

    // 3. Automatic Zero-API-Key Backend Fetch from Official YouTube Channel Atom Feeds
    let items: YouTubeVideo[] = [];
    let source: 'youtube_auto_feed' | 'fallback_catalog' = 'fallback_catalog';

    if (!breakerTripped) {
      const autoFeed = await getAutoFetchedYouTubeVideos(normalizedQuery ? 'all' : category);
      if (autoFeed.fromLiveFeeds && autoFeed.items.length > 0) {
        source = 'youtube_auto_feed';
        const pool = [...autoFeed.items];
        const existingIds = new Set(pool.map((v) => v.id));
        for (const fallbackVideo of VERIFIED_YOUTUBE_CATALOG) {
          if (!existingIds.has(fallbackVideo.id)) {
            pool.push(fallbackVideo);
          }
        }
        items = pool.filter((video) => {
          if (category !== 'all' && video.category !== category) return false;
          if (!normalizedQuery) return true;
          const haystack = [
            video.title,
            video.titleKm,
            video.description,
            video.descriptionKm,
            video.channelTitle,
            video.category,
            ...video.tags,
          ]
            .join(' ')
            .toLowerCase();
          return normalizedQuery.split(' ').every((term) => haystack.includes(term));
        });
      }
    }

    if (items.length === 0 && (breakerTripped || source === 'fallback_catalog')) {
      items = filterCatalog(normalizedQuery, category);
    }

    const cappedItems = items.slice(0, 36);
    ytCache.set(cacheKey, cappedItems, 1800, 1);
    const log = quotaManager.recordUsage({
      bucketName: 'search_list',
      endpoint: `auto.feed (${normalizedQuery || category})`,
      unitsUsed: breakerTripped ? 0 : 1,
      cacheHit: breakerTripped,
      source,
    });

    return res.json({
      items: cappedItems,
      cacheHit: false,
      cacheKey,
      circuitBreakerFallback: breakerTripped,
      source,
      quotaLog: log,
    });
  });

  // Batch Video Metadata Endpoint (SQLite-cached)
  app.get('/api/youtube/videos', (req, res) => {
    const rawIds = typeof req.query.ids === 'string' ? req.query.ids : '';
    const ids = rawIds
      .split(',')
      .map((id) => id.trim())
      .filter((id) => /^[a-zA-Z0-9_-]{6,32}$/.test(id))
      .slice(0, 50);

    if (ids.length === 0) {
      return res.status(400).json({ error: 'Provide at least one valid video ID.' });
    }

    const cacheKey = `yt:video:batch:${ids.join(',')}`;
    const cached = ytCache.get<YouTubeVideo[]>(cacheKey);
    if (cached) {
      const log = quotaManager.recordUsage({
        bucketName: 'general_units',
        endpoint: `videos.list (${ids.length} ids)`,
        unitsUsed: 0,
        cacheHit: true,
        source: 'cache',
      });
      return res.json({ items: cached.value, cacheHit: true, quotaLog: log });
    }

    const items = VERIFIED_YOUTUBE_CATALOG.filter((v) => ids.includes(v.id));
    ytCache.set(cacheKey, items, 6 * 3600, 1);
    const log = quotaManager.recordUsage({
      bucketName: 'general_units',
      endpoint: `videos.list (${ids.length} ids)`,
      unitsUsed: 1,
      cacheHit: false,
      source: 'fallback_catalog',
    });

    return res.json({ items, cacheHit: false, quotaLog: log });
  });

  // Channel Uploads via Official YouTube Atom Feed (0 API key, SQLite-cached)
  app.get('/api/youtube/channel/:channelId/uploads', async (req, res) => {
    const channelId = req.params.channelId;
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(channelId)) {
      return res.status(400).json({ error: 'Invalid channel ID format.' });
    }

    const cacheKey = `yt:channel:${channelId}:uploads`;
    const cached = ytCache.get<YouTubeVideo[]>(cacheKey);
    if (cached) {
      const log = quotaManager.recordUsage({
        bucketName: 'general_units',
        endpoint: 'channel.feed (uploads)',
        unitsUsed: 0,
        cacheHit: true,
        source: 'cache',
      });
      return res.json({ items: cached.value, cacheHit: true, cacheKey, quotaLog: log });
    }

    const liveFeedItems = await fetchChannelFeed(channelId);
    const items =
      liveFeedItems.length > 0
        ? liveFeedItems
        : VERIFIED_YOUTUBE_CATALOG.filter((v) => v.channelId === channelId);
    const source = liveFeedItems.length > 0 ? 'youtube_auto_feed' : 'fallback_catalog';

    ytCache.set(cacheKey, items, 45 * 60, 1);
    const log = quotaManager.recordUsage({
      bucketName: 'general_units',
      endpoint: 'channel.feed (uploads)',
      unitsUsed: 1,
      cacheHit: false,
      source,
    });

    return res.json({ items, cacheHit: false, cacheKey, quotaLog: log });
  });

  // Native Like / Dislike / None Proxy
  app.post('/api/youtube/rate', async (req, res) => {
    const { videoId, rating } = req.body as { videoId?: string; rating?: RatingState };
    if (!videoId || !/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.' });
    }
    if (!rating || !['like', 'dislike', 'none'].includes(rating)) {
      return res.status(400).json({ error: 'Invalid rating value.' });
    }

    const ytToken = req.headers['x-youtube-access-token'];
    let syncedToYouTube = false;
    if (typeof ytToken === 'string' && ytToken.length > 20) {
      encryptToken(ytToken);
      try {
        const rateUrl = new URL('https://www.googleapis.com/youtube/v3/videos/rate');
        rateUrl.searchParams.set('id', videoId);
        rateUrl.searchParams.set('rating', rating);
        const ytRes = await fetch(rateUrl.toString(), {
          method: 'POST',
          headers: { Authorization: `Bearer ${ytToken}` },
        });
        syncedToYouTube = ytRes.ok;
      } catch (err) {
        console.error('YouTube videos.rate call failed:', err);
      }
    }

    const log = quotaManager.recordUsage({
      bucketName: 'general_units',
      endpoint: `videos.rate (${rating})`,
      unitsUsed: 50,
      cacheHit: false,
      source: syncedToYouTube ? 'youtube_auto_feed' : 'fallback_catalog',
    });

    return res.json({ ok: true, videoId, rating, syncedToYouTube, quotaLog: log });
  });

  // Native Subscribe Proxy
  app.post('/api/youtube/subscribe', async (req, res) => {
    const { channelId } = req.body as { channelId?: string };
    if (!channelId || !/^[a-zA-Z0-9_-]{4,128}$/.test(channelId)) {
      return res.status(400).json({ error: 'Invalid channelId.' });
    }

    const ytToken = req.headers['x-youtube-access-token'];
    let syncedToYouTube = false;
    if (typeof ytToken === 'string' && ytToken.length > 20) {
      encryptToken(ytToken);
      try {
        const subRes = await fetch('https://www.googleapis.com/youtube/v3/subscriptions?part=snippet', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ytToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            snippet: {
              resourceId: {
                kind: 'youtube#channel',
                channelId,
              },
            },
          }),
        });
        syncedToYouTube = subRes.ok;
      } catch (err) {
        console.error('YouTube subscriptions.insert failed:', err);
      }
    }

    const log = quotaManager.recordUsage({
      bucketName: 'general_units',
      endpoint: 'subscriptions.insert',
      unitsUsed: 50,
      cacheHit: false,
      source: syncedToYouTube ? 'youtube_auto_feed' : 'fallback_catalog',
    });

    return res.json({ ok: true, channelId, syncedToYouTube, quotaLog: log });
  });

  // Native Unsubscribe Proxy
  app.delete('/api/youtube/subscribe/:channelId', (req, res) => {
    const { channelId } = req.params;
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(channelId)) {
      return res.status(400).json({ error: 'Invalid channelId.' });
    }

    const log = quotaManager.recordUsage({
      bucketName: 'general_units',
      endpoint: 'subscriptions.delete',
      unitsUsed: 50,
      cacheHit: false,
      source: 'fallback_catalog',
    });

    return res.json({ ok: true, channelId, quotaLog: log });
  });

  // Quota Dashboard Summary & Controls
  app.get('/api/youtube/quota', (_req, res) => {
    res.json(quotaManager.getSummary());
  });

  app.post('/api/youtube/quota/circuit-breaker', (req, res) => {
    const { enabled } = req.body as { enabled?: boolean };
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'enabled must be a boolean.' });
    }
    quotaManager.setManualCircuitBreaker(enabled);
    res.json(quotaManager.getSummary());
  });

  app.post('/api/youtube/cache/clear', (_req, res) => {
    ytCache.clear();
    res.json(quotaManager.getSummary());
  });

  // =========================================================================
  // Built-in Zero-Config SQLite Persistence: Watch History & User Library
  // =========================================================================
  app.get('/api/history', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    return res.json({ items: getWatchHistoryForUser(userKey) });
  });

  app.post('/api/history', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });

    const body = req.body as {
      videoId?: string;
      title?: string;
      channelId?: string;
      channelTitle?: string;
      thumbnailUrl?: string;
      duration?: string;
    };

    const videoId = typeof body.videoId === 'string' ? body.videoId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.' });
    }
    const title = String(body.title || 'YouTube Video').trim().slice(0, 200);
    const channelId = String(body.channelId || 'UC_unknown').trim().slice(0, 128);
    const channelTitle = String(body.channelTitle || 'YouTube').trim().slice(0, 120);
    const thumbnailUrl = sanitizeSafeUrl(body.thumbnailUrl) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const duration = String(body.duration || '').trim().slice(0, 32);
    const nowIso = new Date().toISOString();

    sqliteDb
      .prepare('DELETE FROM watch_history WHERE user_key = ? AND video_id = ?')
      .run(userKey, videoId);

    sqliteDb
      .prepare(
        `INSERT INTO watch_history
          (id, user_key, video_id, title, channel_id, channel_title, thumbnail_url, duration, watched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(crypto.randomUUID(), userKey, videoId, title, channelId, channelTitle, thumbnailUrl, duration, nowIso);

    // Keep latest 40 history records per user
    sqliteDb
      .prepare(
        `DELETE FROM watch_history
         WHERE user_key = ? AND id NOT IN (
           SELECT id FROM watch_history WHERE user_key = ? ORDER BY watched_at DESC LIMIT 40
         )`
      )
      .run(userKey, userKey);

    return res.status(201).json({ items: getWatchHistoryForUser(userKey) });
  });

  app.delete('/api/history/:videoId', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const videoId = req.params.videoId;
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.' });
    }
    sqliteDb
      .prepare('DELETE FROM watch_history WHERE user_key = ? AND video_id = ?')
      .run(userKey, videoId);
    return res.json({ items: getWatchHistoryForUser(userKey) });
  });

  app.delete('/api/history', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    sqliteDb.prepare('DELETE FROM watch_history WHERE user_key = ?').run(userKey);
    return res.json({ items: [] });
  });

  // Full SQLite user library snapshot (instant persistence for all users out-of-the-box)
  app.get('/api/local/state', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });

    const playlistRows = sqliteDb
      .prepare('SELECT * FROM local_playlists WHERE user_key = ? ORDER BY updated_at DESC')
      .all(userKey) as Record<string, unknown>[];

    const interactionRows = sqliteDb
      .prepare('SELECT * FROM local_interactions WHERE user_key = ?')
      .all(userKey) as Record<string, unknown>[];

    const subRows = sqliteDb
      .prepare('SELECT * FROM local_subscriptions WHERE user_key = ? ORDER BY created_at DESC')
      .all(userKey) as Record<string, unknown>[];

    const interactions: Record<string, VideoInteractionRecord> = {};
    for (const row of interactionRows) {
      const videoId = String(row.video_id);
      interactions[videoId] = {
        id: `${userKey}_${videoId}`,
        ownerId: userKey,
        videoId,
        videoTitle: String(row.video_title),
        channelId: String(row.channel_id),
        rating: String(row.rating) as RatingState,
        updatedAt: String(row.updated_at),
      };
    }

    const subscriptions: SubscriptionRecord[] = subRows.map((row) => ({
      id: `${userKey}_${String(row.channel_id)}`,
      ownerId: userKey,
      channelId: String(row.channel_id),
      channelTitle: String(row.channel_title),
      channelAvatarUrl: String(row.channel_avatar_url || ''),
      subscriberCount: String(row.subscriber_count || ''),
      uploadsPlaylistId: String(row.uploads_playlist_id || ''),
      createdAt: String(row.created_at),
    }));

    return res.json({
      playlists: playlistRows.map(mapPlaylistRow),
      interactions,
      subscriptions,
      history: getWatchHistoryForUser(userKey),
      searchHistory: getSearchHistoryForUser(userKey),
      watchLater: getWatchLaterForUser(userKey),
    });
  });

  // Watch Later Persistence (SQLite)
  app.get('/api/watch-later', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    return res.json({ items: getWatchLaterForUser(userKey) });
  });

  app.post('/api/watch-later', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const body = req.body as {
      videoId?: string;
      title?: string;
      channelId?: string;
      channelTitle?: string;
      thumbnailUrl?: string;
      duration?: string;
    };
    const videoId = String(body.videoId || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.' });
    }
    const title = String(body.title || 'YouTube Video').trim().slice(0, 200);
    const channelId = String(body.channelId || 'UC_unknown').trim().slice(0, 128);
    const channelTitle = String(body.channelTitle || 'YouTube').trim().slice(0, 120);
    const thumbnailUrl = sanitizeSafeUrl(body.thumbnailUrl) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const duration = String(body.duration || '').trim().slice(0, 32);
    const nowIso = new Date().toISOString();

    sqliteDb
      .prepare(
        `INSERT INTO watch_later
          (user_key, video_id, title, channel_id, channel_title, thumbnail_url, duration, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_key, video_id) DO UPDATE SET
          title = excluded.title,
          added_at = excluded.added_at`
      )
      .run(userKey, videoId, title, channelId, channelTitle, thumbnailUrl, duration, nowIso);

    return res.status(201).json({ items: getWatchLaterForUser(userKey) });
  });

  app.delete('/api/watch-later/:videoId', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const videoId = req.params.videoId;
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.' });
    }
    sqliteDb
      .prepare('DELETE FROM watch_later WHERE user_key = ? AND video_id = ?')
      .run(userKey, videoId);
    return res.json({ items: getWatchLaterForUser(userKey) });
  });

  // Video Comments Persistence (SQLite)
  app.get('/api/comments/:videoId', (req, res) => {
    const videoId = req.params.videoId;
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.' });
    }
    return res.json({ items: getCommentsForVideo(videoId) });
  });

  app.post('/api/comments', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const body = req.body as {
      videoId?: unknown;
      authorName?: unknown;
      content?: unknown;
    };
    const videoId = typeof body.videoId === 'string' ? body.videoId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.' });
    }
    if (typeof body.content !== 'string') {
      return res.status(400).json({ error: 'Comment content must be a string.' });
    }
    const cleanContent = body.content.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim();
    if (cleanContent.length < 1 || cleanContent.length > 600) {
      return res.status(400).json({ error: 'Comment must be 1–600 characters.' });
    }
    const rawAuthor = typeof body.authorName === 'string' ? body.authorName : 'You';
    const cleanAuthor = rawAuthor.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60) || 'You';
    const id = `cmt_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const nowIso = new Date().toISOString();

    sqliteDb
      .prepare(
        `INSERT INTO video_comments (id, video_id, user_key, author_name, content, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, videoId, userKey, cleanAuthor, cleanContent, nowIso);

    return res.status(201).json({ items: getCommentsForVideo(videoId) });
  });

  app.delete('/api/comments/:id', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const id = req.params.id;
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
      return res.status(400).json({ error: 'Invalid comment ID.' });
    }
    const row = sqliteDb
      .prepare('SELECT video_id FROM video_comments WHERE id = ? AND user_key = ?')
      .get(id, userKey) as { video_id?: string } | undefined;
    if (!row?.video_id) {
      return res.status(404).json({ error: 'Comment not found.' });
    }
    sqliteDb
      .prepare('DELETE FROM video_comments WHERE id = ? AND user_key = ?')
      .run(id, userKey);
    return res.json({ items: getCommentsForVideo(row.video_id) });
  });

  // Recent Searches Persistence (SQLite)
  app.get('/api/search-history', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    return res.json({ items: getSearchHistoryForUser(userKey) });
  });

  app.post('/api/search-history', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });

    const rawQuery = (req.body as { query?: unknown }).query;
    if (typeof rawQuery !== 'string') {
      return res.status(400).json({ error: 'Search query must be a string.' });
    }
    const cleanQuery = rawQuery.replace(/[\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim();
    if (cleanQuery.length < 1 || cleanQuery.length > 160) {
      return res.status(400).json({ error: 'Search query must be 1–160 characters.' });
    }

    const normalized = cleanQuery.toLowerCase();
    const nowIso = new Date().toISOString();

    sqliteDb
      .prepare('DELETE FROM search_history WHERE user_key = ? AND normalized_query = ?')
      .run(userKey, normalized);

    sqliteDb
      .prepare(
        `INSERT INTO search_history (id, user_key, query, normalized_query, searched_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(`sh_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`, userKey, cleanQuery, normalized, nowIso);

    sqliteDb
      .prepare(
        `DELETE FROM search_history
         WHERE user_key = ? AND id NOT IN (
           SELECT id FROM search_history WHERE user_key = ? ORDER BY searched_at DESC LIMIT 20
         )`
      )
      .run(userKey, userKey);

    return res.status(201).json({ items: getSearchHistoryForUser(userKey) });
  });

  app.delete('/api/search-history/:id', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const id = req.params.id;
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
      return res.status(400).json({ error: 'Invalid search history ID.' });
    }
    sqliteDb
      .prepare('DELETE FROM search_history WHERE id = ? AND user_key = ?')
      .run(id, userKey);
    return res.json({ items: getSearchHistoryForUser(userKey) });
  });

  app.delete('/api/search-history', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    sqliteDb.prepare('DELETE FROM search_history WHERE user_key = ?').run(userKey);
    return res.json({ items: [] });
  });

  // Local Playlists CRUD (SQLite)
  app.post('/api/local/playlists', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });

    const body = req.body as {
      title?: string;
      description?: string;
      category?: VideoCategory;
      coverImageUrl?: string;
      isPublic?: boolean;
    };

    const title = String(body.title || '').trim();
    if (title.length < 1 || title.length > 120) {
      return res.status(400).json({ error: 'Playlist title must be 1–120 characters.' });
    }
    const description = String(body.description || '').trim().slice(0, 500);
    const category: VideoCategory = ALLOWED_CATEGORIES.includes(body.category as VideoCategory)
      ? (body.category as VideoCategory)
      : 'tech';
    const coverImageUrl = sanitizeSafeUrl(body.coverImageUrl);
    const isPublic = body.isPublic ? 1 : 0;
    const id = `pl_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const nowIso = new Date().toISOString();

    sqliteDb
      .prepare(
        `INSERT INTO local_playlists
          (id, user_key, title, description, category, cover_image_url, is_public, video_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .run(id, userKey, title, description, category, coverImageUrl, isPublic, nowIso, nowIso);

    const created = sqliteDb
      .prepare('SELECT * FROM local_playlists WHERE id = ? AND user_key = ?')
      .get(id, userKey) as Record<string, unknown>;

    return res.status(201).json({ playlist: mapPlaylistRow(created) });
  });

  app.patch('/api/local/playlists/:id', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const id = req.params.id;
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
      return res.status(400).json({ error: 'Invalid playlist ID.' });
    }

    const body = req.body as {
      title?: string;
      description?: string;
      category?: VideoCategory;
      coverImageUrl?: string;
      isPublic?: boolean;
    };

    const title = String(body.title || '').trim();
    if (title.length < 1 || title.length > 120) {
      return res.status(400).json({ error: 'Playlist title must be 1–120 characters.' });
    }
    const description = String(body.description || '').trim().slice(0, 500);
    const category: VideoCategory = ALLOWED_CATEGORIES.includes(body.category as VideoCategory)
      ? (body.category as VideoCategory)
      : 'tech';
    const coverImageUrl = sanitizeSafeUrl(body.coverImageUrl);
    const isPublic = body.isPublic ? 1 : 0;
    const nowIso = new Date().toISOString();

    const info = sqliteDb
      .prepare(
        `UPDATE local_playlists
         SET title = ?, description = ?, category = ?, cover_image_url = ?, is_public = ?, updated_at = ?
         WHERE id = ? AND user_key = ?`
      )
      .run(title, description, category, coverImageUrl, isPublic, nowIso, id, userKey);

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Playlist not found.' });
    }

    const updated = sqliteDb
      .prepare('SELECT * FROM local_playlists WHERE id = ? AND user_key = ?')
      .get(id, userKey) as Record<string, unknown>;

    return res.json({ playlist: mapPlaylistRow(updated) });
  });

  app.delete('/api/local/playlists/:id', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const id = req.params.id;
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
      return res.status(400).json({ error: 'Invalid playlist ID.' });
    }
    sqliteDb
      .prepare('DELETE FROM local_playlists WHERE id = ? AND user_key = ?')
      .run(id, userKey);
    return res.json({ ok: true, id });
  });

  app.get('/api/local/playlists/:id/items', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const id = req.params.id;
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
      return res.status(400).json({ error: 'Invalid playlist ID.' });
    }
    const rows = sqliteDb
      .prepare(
        'SELECT * FROM local_playlist_items WHERE playlist_id = ? AND user_key = ? ORDER BY created_at DESC'
      )
      .all(id, userKey) as Record<string, unknown>[];
    return res.json({ items: rows.map(mapPlaylistItemRow) });
  });

  app.post('/api/local/playlists/:id/items', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const playlistId = req.params.id;
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(playlistId)) {
      return res.status(400).json({ error: 'Invalid playlist ID.' });
    }

    const exists = sqliteDb
      .prepare('SELECT id FROM local_playlists WHERE id = ? AND user_key = ?')
      .get(playlistId, userKey);
    if (!exists) return res.status(404).json({ error: 'Playlist not found.' });

    const body = req.body as {
      videoId?: string;
      title?: string;
      channelId?: string;
      channelTitle?: string;
      thumbnailUrl?: string;
      duration?: string;
      notes?: string;
    };

    const videoId = String(body.videoId || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.' });
    }
    const title = String(body.title || 'YouTube Video').trim().slice(0, 200);
    const channelId = String(body.channelId || 'UC_unknown').trim().slice(0, 128);
    const channelTitle = String(body.channelTitle || 'YouTube').trim().slice(0, 120);
    const thumbnailUrl = sanitizeSafeUrl(body.thumbnailUrl) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const duration = String(body.duration || '').trim().slice(0, 32);
    const notes = String(body.notes || '').trim().slice(0, 500);
    const nowIso = new Date().toISOString();
    const itemId = `pli_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    sqliteDb
      .prepare(
        `INSERT INTO local_playlist_items
          (id, playlist_id, user_key, video_id, title, channel_id, channel_title, thumbnail_url, duration, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(playlist_id, video_id) DO UPDATE SET
          title = excluded.title,
          notes = excluded.notes,
          updated_at = excluded.updated_at`
      )
      .run(
        itemId,
        playlistId,
        userKey,
        videoId,
        title,
        channelId,
        channelTitle,
        thumbnailUrl,
        duration,
        notes,
        nowIso,
        nowIso
      );

    const countRow = sqliteDb
      .prepare('SELECT COUNT(*) AS cnt FROM local_playlist_items WHERE playlist_id = ?')
      .get(playlistId) as { cnt: number };

    sqliteDb
      .prepare('UPDATE local_playlists SET video_count = ?, updated_at = ? WHERE id = ? AND user_key = ?')
      .run(Number(countRow.cnt || 0), nowIso, playlistId, userKey);

    const items = sqliteDb
      .prepare('SELECT * FROM local_playlist_items WHERE playlist_id = ? AND user_key = ? ORDER BY created_at DESC')
      .all(playlistId, userKey) as Record<string, unknown>[];

    return res.status(201).json({ items: items.map(mapPlaylistItemRow), videoCount: Number(countRow.cnt || 0) });
  });

  app.patch('/api/local/playlists/:id/items/:itemId', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const playlistId = req.params.id;
    const itemId = req.params.itemId;
    const notes = String((req.body as { notes?: string }).notes || '').trim().slice(0, 500);
    const nowIso = new Date().toISOString();

    const info = sqliteDb
      .prepare(
        'UPDATE local_playlist_items SET notes = ?, updated_at = ? WHERE id = ? AND playlist_id = ? AND user_key = ?'
      )
      .run(notes, nowIso, itemId, playlistId, userKey);

    if (info.changes === 0) return res.status(404).json({ error: 'Playlist item not found.' });
    return res.json({ ok: true, id: itemId, notes });
  });

  app.delete('/api/local/playlists/:id/items/:itemId', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const playlistId = req.params.id;
    const itemId = req.params.itemId;
    const nowIso = new Date().toISOString();

    sqliteDb
      .prepare('DELETE FROM local_playlist_items WHERE id = ? AND playlist_id = ? AND user_key = ?')
      .run(itemId, playlistId, userKey);

    const countRow = sqliteDb
      .prepare('SELECT COUNT(*) AS cnt FROM local_playlist_items WHERE playlist_id = ?')
      .get(playlistId) as { cnt: number };

    sqliteDb
      .prepare('UPDATE local_playlists SET video_count = ?, updated_at = ? WHERE id = ? AND user_key = ?')
      .run(Number(countRow.cnt || 0), nowIso, playlistId, userKey);

    return res.json({ ok: true, videoCount: Number(countRow.cnt || 0) });
  });

  // Local Interactions (Like / Dislike / None in SQLite)
  app.post('/api/local/interactions', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const body = req.body as {
      videoId?: string;
      videoTitle?: string;
      channelId?: string;
      rating?: RatingState;
    };
    const videoId = String(body.videoId || '').trim();
    if (!/^[a-zA-Z0-9_-]{6,32}$/.test(videoId)) {
      return res.status(400).json({ error: 'Invalid videoId.' });
    }
    if (!body.rating || !['like', 'dislike', 'none'].includes(body.rating)) {
      return res.status(400).json({ error: 'Invalid rating.' });
    }
    const videoTitle = String(body.videoTitle || '').trim().slice(0, 200);
    const channelId = String(body.channelId || 'UC_unknown').trim().slice(0, 128);
    const nowIso = new Date().toISOString();

    sqliteDb
      .prepare(
        `INSERT INTO local_interactions (user_key, video_id, video_title, channel_id, rating, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_key, video_id) DO UPDATE SET
           video_title = excluded.video_title,
           rating = excluded.rating,
           updated_at = excluded.updated_at`
      )
      .run(userKey, videoId, videoTitle, channelId, body.rating, nowIso);

    return res.json({
      interaction: {
        id: `${userKey}_${videoId}`,
        ownerId: userKey,
        videoId,
        videoTitle,
        channelId,
        rating: body.rating,
        updatedAt: nowIso,
      },
    });
  });

  // Local Subscriptions (SQLite)
  app.post('/api/local/subscriptions', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const body = req.body as {
      channelId?: string;
      channelTitle?: string;
      channelAvatarUrl?: string;
      subscriberCount?: string;
      uploadsPlaylistId?: string;
    };
    const channelId = String(body.channelId || '').trim();
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(channelId)) {
      return res.status(400).json({ error: 'Invalid channelId.' });
    }
    const channelTitle = String(body.channelTitle || 'YouTube Channel').trim().slice(0, 120);
    const channelAvatarUrl = sanitizeSafeUrl(body.channelAvatarUrl);
    const subscriberCount = String(body.subscriberCount || '').trim().slice(0, 40);
    const uploadsPlaylistId = String(body.uploadsPlaylistId || '').trim().slice(0, 128);
    const nowIso = new Date().toISOString();

    sqliteDb
      .prepare(
        `INSERT INTO local_subscriptions
          (user_key, channel_id, channel_title, channel_avatar_url, subscriber_count, uploads_playlist_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_key, channel_id) DO UPDATE SET
          channel_title = excluded.channel_title,
          channel_avatar_url = excluded.channel_avatar_url,
          subscriber_count = excluded.subscriber_count`
      )
      .run(userKey, channelId, channelTitle, channelAvatarUrl, subscriberCount, uploadsPlaylistId, nowIso);

    return res.status(201).json({
      subscription: {
        id: `${userKey}_${channelId}`,
        ownerId: userKey,
        channelId,
        channelTitle,
        channelAvatarUrl,
        subscriberCount,
        uploadsPlaylistId,
        createdAt: nowIso,
      },
    });
  });

  app.delete('/api/local/subscriptions/:channelId', (req, res) => {
    const userKey = extractValidatedUserKey(req);
    if (!userKey) return res.status(400).json({ error: 'Valid x-user-key header is required.' });
    const channelId = req.params.channelId;
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(channelId)) {
      return res.status(400).json({ error: 'Invalid channelId.' });
    }
    sqliteDb
      .prepare('DELETE FROM local_subscriptions WHERE user_key = ? AND channel_id = ?')
      .run(userKey, channelId);
    return res.json({ ok: true, channelId });
  });

  // Secure Cover Image Upload Endpoint (validates magic bytes, max 2MB, strict path confinement)
  app.post('/api/uploads', (req, res) => {
    const { dataUrl } = req.body as { dataUrl?: string };
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return res.status(400).json({ error: 'Invalid image payload.' });
    }
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) {
      return res.status(400).json({ error: 'Malformed base64 image data.' });
    }
    const base64Data = dataUrl.slice(commaIdx + 1);
    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
      return res.status(400).json({ error: 'Image size must be under 2 MB.' });
    }

    const detected = detectImageExtension(buffer);
    if (!detected) {
      return res.status(400).json({ error: 'Only PNG, JPEG, and WebP images are supported.' });
    }

    const safeFileName = `cover_${crypto.randomUUID().replace(/-/g, '')}.${detected.ext}`;
    const resolvedTarget = path.resolve(UPLOADS_DIR, safeFileName);
    if (!resolvedTarget.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid upload destination.' });
    }

    fs.writeFileSync(resolvedTarget, buffer);
    return res.status(201).json({
      url: `/uploads/${safeFileName}`,
      mime: detected.mime,
      size: buffer.length,
    });
  });

  // Mount Vite dev server or production static bundle
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CamTube server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
