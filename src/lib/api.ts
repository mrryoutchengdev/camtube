import type {
  AdminStatusResponse,
  PlaylistItemRecord,
  PlaylistRecord,
  QuotaSummaryResponse,
  RatingState,
  SearchHistoryRecord,
  ServerQuotaLog,
  SubscriptionRecord,
  VideoCategory,
  VideoCommentRecord,
  VideoInteractionRecord,
  WatchHistoryRecord,
  WatchLaterRecord,
  YouTubeChannelResult,
  YouTubeVideo,
} from '../types.ts';
import { getInMemoryOAuthToken } from './firebase.ts';
import { isNativeOrWebViewEnvironment } from './localProfile.ts';
import { enqueueOfflineAction, type OfflineActionType } from './offlineQueue.ts';
import { offlineStore } from './offlineStore.ts';

const DEVICE_KEY_STORAGE = 'camtube_device_profile_id';
const LEGACY_DEVICE_KEY_STORAGE = 'khmtube_device_profile_id';

/**
 * Returns the authenticated Firebase UID when signed in, then the built-in Local Profile ID,
 * or an auto-generated non-secret device profile key stored in localStorage.
 */
export function getOrCreateClientUserKey(
  uid?: string | null,
  localProfileId?: string | null
): string {
  if (uid && /^[a-zA-Z0-9_-]{4,128}$/.test(uid)) {
    return uid;
  }
  if (localProfileId && /^[a-zA-Z0-9_-]{4,128}$/.test(localProfileId)) {
    return localProfileId;
  }
  try {
    const existing =
      window.localStorage.getItem(DEVICE_KEY_STORAGE) ||
      window.localStorage.getItem(LEGACY_DEVICE_KEY_STORAGE);
    if (existing && /^[a-zA-Z0-9_-]{4,128}$/.test(existing)) {
      window.localStorage.setItem(DEVICE_KEY_STORAGE, existing);
      return existing;
    }
    const generated =
      'guest_' +
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`);
    window.localStorage.setItem(DEVICE_KEY_STORAGE, generated);
    return generated;
  } catch {
    return 'guest_session_default';
  }
}

export interface SearchResponse {
  items: YouTubeVideo[];
  channels?: YouTubeChannelResult[];
  cacheHit: boolean;
  cacheKey: string;
  circuitBreakerFallback: boolean;
  source: 'youtube_api_v3' | 'youtube_auto_feed' | 'cache' | 'fallback_catalog';
  quotaLog?: ServerQuotaLog;
}

export interface LocalLibraryState {
  playlists: PlaylistRecord[];
  interactions: Record<string, VideoInteractionRecord>;
  subscriptions: SubscriptionRecord[];
  history: WatchHistoryRecord[];
  searchHistory: SearchHistoryRecord[];
  watchLater: WatchLaterRecord[];
}

async function fetchJsonOrNull<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T | null> {
  if (isNativeOrWebViewEnvironment()) {
    return null;
  }
  try {
    const res = await fetch(input, init);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

interface OfflineQueueMeta {
  actionType: OfflineActionType;
  dedupeKey?: string;
}

/**
 * Executes a mutation API request and automatically stores failed/offline requests
 * in the IndexedDB Offline Actions Queue for automatic resync when online.
 */
async function mutateWithOfflineQueue<T>(
  url: string,
  init: {
    method: 'POST' | 'PATCH' | 'DELETE';
    headers?: Record<string, string>;
    body?: string;
  },
  queueMeta: OfflineQueueMeta
): Promise<{ data: T | null; queued: boolean }> {
  // Standalone Capacitor Android APK runs without an external API server; use local offlineStore directly.
  if (isNativeOrWebViewEnvironment()) {
    return { data: null, queued: false };
  }

  const shouldQueue = async (): Promise<{ data: null; queued: boolean }> => {
    const record = await enqueueOfflineAction({
      actionType: queueMeta.actionType,
      dedupeKey: queueMeta.dedupeKey,
      url,
      method: init.method,
      headers: init.headers,
      body: init.body,
    });
    return { data: null, queued: Boolean(record) };
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return shouldQueue();
  }

  try {
    const res = await fetch(url, init);
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        return { data: (await res.json()) as T, queued: false };
      }
      return { data: null, queued: false };
    }

    // Retryable server/gateway failure -> enqueue for automatic resync
    if (res.status >= 500 || res.status === 408 || res.status === 429) {
      return shouldQueue();
    }

    return { data: null, queued: false };
  } catch {
    // Network error / offline drop -> store in IndexedDB offline actions queue
    return shouldQueue();
  }
}

export async function fetchShorts(forceRefresh = false): Promise<YouTubeVideo[]> {
  const queryStr = forceRefresh ? `?refresh=1&t=${Date.now()}` : '';
  const data = await fetchJsonOrNull<{ items: YouTubeVideo[] }>(`/api/youtube/shorts${queryStr}`);
  if (data && Array.isArray(data.items) && data.items.length > 0) {
    return data.items;
  }
  return offlineStore.getShorts();
}

export async function searchVideos(
  query: string,
  category: VideoCategory,
  options?: { forceRefresh?: boolean; excludeIds?: string[] }
): Promise<SearchResponse> {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  params.set('category', category);
  if (options?.forceRefresh) {
    params.set('refresh', '1');
    params.set('t', String(Date.now()));
  }
  if (options?.excludeIds && options.excludeIds.length > 0) {
    params.set('exclude', options.excludeIds.slice(0, 40).join(','));
  }

  const remote = await fetchJsonOrNull<SearchResponse>(`/api/youtube/search?${params.toString()}`);
  if (remote && Array.isArray(remote.items)) {
    return remote;
  }

  const fallbackItems = await offlineStore.searchVideos(query, category);
  return {
    items: fallbackItems,
    channels: [],
    cacheHit: false,
    cacheKey: `offline:${query}:${category}`,
    circuitBreakerFallback: false,
    source: 'fallback_catalog',
  };
}

export async function fetchChannelUploads(channelId: string): Promise<{
  items: YouTubeVideo[];
  cacheHit: boolean;
  cacheKey: string;
  quotaLog?: ServerQuotaLog;
}> {
  const remote = await fetchJsonOrNull<{
    items: YouTubeVideo[];
    cacheHit: boolean;
    cacheKey: string;
    quotaLog?: ServerQuotaLog;
  }>(`/api/youtube/channel/${encodeURIComponent(channelId)}/uploads`);
  if (remote && Array.isArray(remote.items)) {
    return remote;
  }
  return {
    items: offlineStore.getChannelUploads(channelId),
    cacheHit: false,
    cacheKey: `offline:channel:${channelId}`,
  };
}

export async function proxyVideoRating(videoId: string, rating: RatingState): Promise<{
  ok: boolean;
  syncedToYouTube: boolean;
  queuedOffline?: boolean;
  quotaLog?: ServerQuotaLog;
}> {
  const token = getInMemoryOAuthToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['x-youtube-access-token'] = token;

  const { data: remote, queued } = await mutateWithOfflineQueue<{
    ok: boolean;
    syncedToYouTube: boolean;
    quotaLog?: ServerQuotaLog;
  }>(
    '/api/youtube/rate',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ videoId, rating }),
    },
    {
      actionType: 'rate_video',
      dedupeKey: `proxy_rate:${videoId}`,
    }
  );

  return remote ?? { ok: true, syncedToYouTube: false, queuedOffline: queued };
}

export async function proxySubscribeChannel(channelId: string): Promise<{
  ok: boolean;
  syncedToYouTube: boolean;
  queuedOffline?: boolean;
  quotaLog?: ServerQuotaLog;
}> {
  const token = getInMemoryOAuthToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['x-youtube-access-token'] = token;

  const { data: remote, queued } = await mutateWithOfflineQueue<{
    ok: boolean;
    syncedToYouTube: boolean;
    quotaLog?: ServerQuotaLog;
  }>(
    '/api/youtube/subscribe',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ channelId }),
    },
    {
      actionType: 'subscribe_channel',
      dedupeKey: `proxy_sub:${channelId}`,
    }
  );

  return remote ?? { ok: true, syncedToYouTube: false, queuedOffline: queued };
}

export async function proxyUnsubscribeChannel(channelId: string): Promise<{
  ok: boolean;
  queuedOffline?: boolean;
  quotaLog?: ServerQuotaLog;
}> {
  const { data: remote, queued } = await mutateWithOfflineQueue<{
    ok: boolean;
    quotaLog?: ServerQuotaLog;
  }>(
    `/api/youtube/subscribe/${encodeURIComponent(channelId)}`,
    {
      method: 'DELETE',
    },
    {
      actionType: 'unsubscribe_channel',
      dedupeKey: `proxy_sub:${channelId}`,
    }
  );
  return remote ?? { ok: true, queuedOffline: queued };
}

export async function fetchQuotaSummary(): Promise<QuotaSummaryResponse> {
  const res = await fetch('/api/youtube/quota');
  if (!res.ok) {
    throw new Error('Failed to fetch quota metrics.');
  }
  return res.json();
}

export async function toggleCircuitBreaker(enabled: boolean): Promise<QuotaSummaryResponse> {
  const res = await fetch('/api/youtube/quota/circuit-breaker', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  if (!res.ok) {
    throw new Error('Failed to update circuit breaker state.');
  }
  return res.json();
}

export async function clearServerCache(): Promise<QuotaSummaryResponse> {
  const res = await fetch('/api/youtube/cache/clear', { method: 'POST' });
  if (!res.ok) {
    throw new Error('Failed to clear server cache.');
  }
  return res.json();
}

export async function fetchAdminStatus(idToken: string): Promise<AdminStatusResponse | null> {
  return fetchJsonOrNull<AdminStatusResponse>('/api/admin/status', {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
}

export async function adminClearCache(idToken: string): Promise<AdminStatusResponse | null> {
  return fetchJsonOrNull<AdminStatusResponse>('/api/admin/cache/clear', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
}

export async function adminToggleCircuitBreaker(
  idToken: string,
  enabled: boolean
): Promise<AdminStatusResponse | null> {
  return fetchJsonOrNull<AdminStatusResponse>('/api/admin/circuit-breaker', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ enabled }),
  });
}

export async function uploadCoverImage(file: File): Promise<{ url: string; mime: string; size: number }> {
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('Image must be 2 MB or smaller.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });

  const remote = await fetchJsonOrNull<{ url: string; mime: string; size: number }>('/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataUrl }),
  });
  if (remote) return remote;

  // Standalone APK / offline fallback: store validated image data URL directly
  return { url: dataUrl, mime: file.type || 'image/jpeg', size: file.size };
}

// =========================================================================
// SQLite Zero-Config Watch History & Library Persistence Client API
// (Automatically queues failed mutations in IndexedDB + falls back to offlineStore)
// =========================================================================
export async function fetchLocalState(userKey: string): Promise<LocalLibraryState> {
  const remote = await fetchJsonOrNull<LocalLibraryState>('/api/local/state', {
    headers: { 'x-user-key': userKey },
  });
  return remote ?? offlineStore.getLocalState(userKey);
}

export async function recordWatchHistory(
  userKey: string,
  video: YouTubeVideo
): Promise<WatchHistoryRecord[]> {
  const { data: remote } = await mutateWithOfflineQueue<{ items: WatchHistoryRecord[] }>(
    '/api/history',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-key': userKey,
      },
      body: JSON.stringify({
        videoId: video.id,
        title: video.title,
        channelId: video.channelId,
        channelTitle: video.channelTitle,
        thumbnailUrl: video.thumbnailUrl,
        duration: video.duration,
      }),
    },
    {
      actionType: 'watch_history_add',
      dedupeKey: `history:${userKey}:${video.id}`,
    }
  );
  if (remote) return remote.items;
  return offlineStore.recordWatchHistory(userKey, video);
}

export async function removeWatchHistoryItem(
  userKey: string,
  videoId: string
): Promise<WatchHistoryRecord[]> {
  const { data: remote } = await mutateWithOfflineQueue<{ items: WatchHistoryRecord[] }>(
    `/api/history/${encodeURIComponent(videoId)}`,
    {
      method: 'DELETE',
      headers: { 'x-user-key': userKey },
    },
    {
      actionType: 'watch_history_remove',
      dedupeKey: `history:${userKey}:${videoId}`,
    }
  );
  if (remote) return remote.items;
  return offlineStore.removeWatchHistoryItem(userKey, videoId);
}

export async function clearWatchHistory(userKey: string): Promise<void> {
  const { data: remote } = await mutateWithOfflineQueue<{ items: WatchHistoryRecord[] }>(
    '/api/history',
    {
      method: 'DELETE',
      headers: { 'x-user-key': userKey },
    },
    {
      actionType: 'watch_history_clear',
      dedupeKey: `history_clear:${userKey}`,
    }
  );
  if (!remote) {
    offlineStore.clearWatchHistory(userKey);
  }
}

export async function recordSearchHistory(
  userKey: string,
  query: string
): Promise<SearchHistoryRecord[]> {
  const { data: remote } = await mutateWithOfflineQueue<{ items: SearchHistoryRecord[] }>(
    '/api/search-history',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-key': userKey,
      },
      body: JSON.stringify({ query }),
    },
    {
      actionType: 'search_history_add',
      dedupeKey: `search_add:${userKey}:${query.trim().toLowerCase()}`,
    }
  );
  if (remote) return remote.items;
  return offlineStore.recordSearchHistory(userKey, query);
}

export async function removeSearchHistoryItem(
  userKey: string,
  id: string
): Promise<SearchHistoryRecord[]> {
  const { data: remote } = await mutateWithOfflineQueue<{ items: SearchHistoryRecord[] }>(
    `/api/search-history/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers: { 'x-user-key': userKey },
    },
    {
      actionType: 'search_history_remove',
      dedupeKey: `search_rm:${userKey}:${id}`,
    }
  );
  if (remote) return remote.items;
  return offlineStore.removeSearchHistoryItem(userKey, id);
}

export async function clearSearchHistory(userKey: string): Promise<void> {
  const { data: remote } = await mutateWithOfflineQueue<{ items: SearchHistoryRecord[] }>(
    '/api/search-history',
    {
      method: 'DELETE',
      headers: { 'x-user-key': userKey },
    },
    {
      actionType: 'search_history_clear',
      dedupeKey: `search_clear:${userKey}`,
    }
  );
  if (!remote) {
    offlineStore.clearSearchHistory(userKey);
  }
}

export async function addToWatchLater(
  userKey: string,
  video: YouTubeVideo
): Promise<WatchLaterRecord[]> {
  const { data: remote } = await mutateWithOfflineQueue<{ items: WatchLaterRecord[] }>(
    '/api/watch-later',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-key': userKey,
      },
      body: JSON.stringify({
        videoId: video.id,
        title: video.title,
        channelId: video.channelId,
        channelTitle: video.channelTitle,
        thumbnailUrl: video.thumbnailUrl,
        duration: video.duration,
      }),
    },
    {
      actionType: 'watch_later_add',
      dedupeKey: `watch_later:${userKey}:${video.id}`,
    }
  );
  if (remote) return remote.items;
  return offlineStore.addToWatchLater(userKey, video);
}

export async function removeFromWatchLater(
  userKey: string,
  videoId: string
): Promise<WatchLaterRecord[]> {
  const { data: remote } = await mutateWithOfflineQueue<{ items: WatchLaterRecord[] }>(
    `/api/watch-later/${encodeURIComponent(videoId)}`,
    {
      method: 'DELETE',
      headers: { 'x-user-key': userKey },
    },
    {
      actionType: 'watch_later_remove',
      dedupeKey: `watch_later:${userKey}:${videoId}`,
    }
  );
  if (remote) return remote.items;
  return offlineStore.removeFromWatchLater(userKey, videoId);
}

export async function fetchVideoComments(videoId: string): Promise<VideoCommentRecord[]> {
  const remote = await fetchJsonOrNull<{ items?: VideoCommentRecord[] }>(
    `/api/comments/${encodeURIComponent(videoId)}`
  );
  if (remote && Array.isArray(remote.items)) return remote.items;
  return offlineStore.getComments(videoId);
}

export async function postVideoComment(
  userKey: string,
  videoId: string,
  authorName: string,
  content: string
): Promise<VideoCommentRecord[]> {
  const { data: remote } = await mutateWithOfflineQueue<{ items: VideoCommentRecord[] }>(
    '/api/comments',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-key': userKey,
      },
      body: JSON.stringify({ videoId, authorName, content }),
    },
    {
      actionType: 'post_comment',
    }
  );
  if (remote) return remote.items;
  return offlineStore.postComment(userKey, videoId, authorName, content);
}

export async function deleteVideoComment(
  userKey: string,
  commentId: string
): Promise<VideoCommentRecord[]> {
  const { data: remote } = await mutateWithOfflineQueue<{ items: VideoCommentRecord[] }>(
    `/api/comments/${encodeURIComponent(commentId)}`,
    {
      method: 'DELETE',
      headers: { 'x-user-key': userKey },
    },
    {
      actionType: 'delete_comment',
      dedupeKey: `comment_del:${userKey}:${commentId}`,
    }
  );
  if (remote) return remote.items;
  return offlineStore.deleteComment(userKey, commentId);
}

export async function saveLocalInteraction(
  userKey: string,
  video: YouTubeVideo,
  rating: RatingState
): Promise<VideoInteractionRecord> {
  const { data: remote } = await mutateWithOfflineQueue<{ interaction: VideoInteractionRecord }>(
    '/api/local/interactions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-key': userKey,
      },
      body: JSON.stringify({
        videoId: video.id,
        videoTitle: video.title,
        channelId: video.channelId,
        rating,
      }),
    },
    {
      actionType: 'save_interaction',
      dedupeKey: `local_interaction:${userKey}:${video.id}`,
    }
  );
  if (remote) return remote.interaction;
  return offlineStore.saveInteraction(userKey, video, rating);
}

export async function saveLocalSubscription(
  userKey: string,
  channel: {
    channelId: string;
    channelTitle: string;
    channelAvatarUrl: string;
    subscriberCount: string;
    uploadsPlaylistId: string;
  }
): Promise<SubscriptionRecord> {
  const { data: remote } = await mutateWithOfflineQueue<{ subscription: SubscriptionRecord }>(
    '/api/local/subscriptions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-key': userKey,
      },
      body: JSON.stringify(channel),
    },
    {
      actionType: 'save_subscription',
      dedupeKey: `local_sub:${userKey}:${channel.channelId}`,
    }
  );
  if (remote) return remote.subscription;
  return offlineStore.saveSubscription(userKey, channel);
}

export async function removeLocalSubscription(userKey: string, channelId: string): Promise<void> {
  const { data: remote } = await mutateWithOfflineQueue<{ ok: boolean }>(
    `/api/local/subscriptions/${encodeURIComponent(channelId)}`,
    {
      method: 'DELETE',
      headers: { 'x-user-key': userKey },
    },
    {
      actionType: 'remove_subscription',
      dedupeKey: `local_sub:${userKey}:${channelId}`,
    }
  );
  if (!remote) {
    offlineStore.removeSubscription(userKey, channelId);
  }
}

export async function createLocalPlaylist(
  userKey: string,
  input: {
    title: string;
    description: string;
    category: VideoCategory;
    coverImageUrl: string;
    isPublic: boolean;
  }
): Promise<PlaylistRecord> {
  const { data: remote } = await mutateWithOfflineQueue<{ playlist: PlaylistRecord }>(
    '/api/local/playlists',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-key': userKey,
      },
      body: JSON.stringify(input),
    },
    {
      actionType: 'playlist_create',
    }
  );
  if (remote) return remote.playlist;
  return offlineStore.createPlaylist(userKey, input);
}

export async function updateLocalPlaylist(
  userKey: string,
  playlistId: string,
  input: {
    title: string;
    description: string;
    category: VideoCategory;
    coverImageUrl: string;
    isPublic: boolean;
  }
): Promise<PlaylistRecord> {
  const { data: remote } = await mutateWithOfflineQueue<{ playlist: PlaylistRecord }>(
    `/api/local/playlists/${encodeURIComponent(playlistId)}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-user-key': userKey,
      },
      body: JSON.stringify(input),
    },
    {
      actionType: 'playlist_update',
      dedupeKey: `playlist:${userKey}:${playlistId}`,
    }
  );
  if (remote) return remote.playlist;
  return offlineStore.updatePlaylist(userKey, playlistId, input);
}

export async function deleteLocalPlaylist(userKey: string, playlistId: string): Promise<void> {
  const { data: remote } = await mutateWithOfflineQueue<{ ok: boolean }>(
    `/api/local/playlists/${encodeURIComponent(playlistId)}`,
    {
      method: 'DELETE',
      headers: { 'x-user-key': userKey },
    },
    {
      actionType: 'playlist_delete',
      dedupeKey: `playlist:${userKey}:${playlistId}`,
    }
  );
  if (!remote) {
    offlineStore.deletePlaylist(userKey, playlistId);
  }
}

export async function fetchLocalPlaylistItems(
  userKey: string,
  playlistId: string
): Promise<PlaylistItemRecord[]> {
  const remote = await fetchJsonOrNull<{ items: PlaylistItemRecord[] }>(
    `/api/local/playlists/${encodeURIComponent(playlistId)}/items`,
    {
      headers: { 'x-user-key': userKey },
    }
  );
  if (remote) return remote.items;
  return offlineStore.getPlaylistItems(userKey, playlistId);
}

export async function addLocalPlaylistItem(
  userKey: string,
  playlistId: string,
  video: YouTubeVideo,
  notes: string
): Promise<{ items: PlaylistItemRecord[]; videoCount: number }> {
  const { data: remote } = await mutateWithOfflineQueue<{
    items: PlaylistItemRecord[];
    videoCount: number;
  }>(
    `/api/local/playlists/${encodeURIComponent(playlistId)}/items`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-key': userKey,
      },
      body: JSON.stringify({
        videoId: video.id,
        title: video.title,
        channelId: video.channelId,
        channelTitle: video.channelTitle,
        thumbnailUrl: video.thumbnailUrl,
        duration: video.duration,
        notes,
      }),
    },
    {
      actionType: 'playlist_item_add',
      dedupeKey: `pli_add:${userKey}:${playlistId}:${video.id}`,
    }
  );
  if (remote) return remote;
  return offlineStore.addPlaylistItem(userKey, playlistId, video, notes);
}

export async function updateLocalPlaylistItemNotes(
  userKey: string,
  playlistId: string,
  itemId: string,
  notes: string
): Promise<void> {
  const { data: remote } = await mutateWithOfflineQueue<{ ok: boolean }>(
    `/api/local/playlists/${encodeURIComponent(playlistId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-user-key': userKey,
      },
      body: JSON.stringify({ notes }),
    },
    {
      actionType: 'playlist_item_update',
      dedupeKey: `pli:${userKey}:${playlistId}:${itemId}`,
    }
  );
  if (!remote) {
    offlineStore.updatePlaylistItemNotes(userKey, playlistId, itemId, notes);
  }
}

export async function removeLocalPlaylistItem(
  userKey: string,
  playlistId: string,
  itemId: string
): Promise<{ ok: boolean; videoCount: number }> {
  const { data: remote } = await mutateWithOfflineQueue<{ ok: boolean; videoCount: number }>(
    `/api/local/playlists/${encodeURIComponent(playlistId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: 'DELETE',
      headers: { 'x-user-key': userKey },
    },
    {
      actionType: 'playlist_item_remove',
      dedupeKey: `pli:${userKey}:${playlistId}:${itemId}`,
    }
  );
  if (remote) return remote;
  return offlineStore.removePlaylistItem(userKey, playlistId, itemId);
}
