import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Bell,
  Clock,
  Flame,
  FolderPlus,
  Home,
  ListVideo,
  Menu,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Tv,
  User as UserIcon,
  X,
} from 'lucide-react';
import { LibraryView } from './components/LibraryView.tsx';
import { LocalProfileModal } from './components/LocalProfileModal.tsx';
import { OfflineIndicator } from './components/PWAInstallButton.tsx';
import { PlaylistsView } from './components/PlaylistsView.tsx';
import { ShortsPlayerView } from './components/ShortsPlayerView.tsx';
import { SubscriptionsView } from './components/SubscriptionsView.tsx';
import { VideoCard } from './components/VideoCard.tsx';
import { VideoPlayerView } from './components/VideoPlayerView.tsx';
import {
  addLocalPlaylistItem,
  addToWatchLater,
  clearSearchHistory,
  clearWatchHistory,
  createLocalPlaylist,
  fetchChannelUploads,
  fetchLocalState,
  fetchShorts,
  getOrCreateClientUserKey,
  proxySubscribeChannel,
  proxyUnsubscribeChannel,
  proxyVideoRating,
  recordSearchHistory,
  recordWatchHistory,
  removeFromWatchLater,
  removeLocalSubscription,
  removeSearchHistoryItem,
  removeWatchHistoryItem,
  saveLocalInteraction,
  saveLocalSubscription,
  searchVideos,
} from './lib/api.ts';
import { signInWithGoogle, signOutUser, subscribeAuthState } from './lib/firebase.ts';
import {
  canUseGooglePopupAuth,
  hydrateLocalProfileFromIDB,
  loadLocalProfile,
  saveLocalProfile,
  type LocalProfile,
} from './lib/localProfile.ts';
import { startOfflineQueueAutoSync } from './lib/offlineQueue.ts';
import {
  addVideoToPlaylist,
  createPlaylist,
  logQuotaEventToFirestore,
  persistSubscribeChannel,
  persistUnsubscribeChannel,
  persistVideoRating,
  subscribeSubscriptions,
  subscribeUserPlaylists,
  subscribeVideoInteractions,
  syncUserProfile,
  updateUserLanguage,
} from './lib/firestore.ts';
import { CATEGORY_LABELS, formatCompactNumber, HOME_CATEGORY_CHIPS, t } from './lib/i18n.ts';
import type {
  Language,
  PlaylistRecord,
  RatingState,
  SearchHistoryRecord,
  ServerQuotaLog,
  SubscriptionRecord,
  UserProfile,
  VideoCategory,
  VideoInteractionRecord,
  WatchHistoryRecord,
  WatchLaterRecord,
  YouTubeChannelResult,
  YouTubeVideo,
} from './types.ts';

type ActiveTab = 'home' | 'shorts' | 'subscriptions' | 'playlists' | 'you';

const AUTOPLAY_STORAGE_KEY = 'camtube_autoplay';
const LEGACY_AUTOPLAY_STORAGE_KEY = 'khmtube_autoplay';
const THEME_STORAGE_KEY = 'camtube_theme';
const LEGACY_THEME_STORAGE_KEY = 'khmtube_theme';

export default function App() {
  const [lang, setLang] = useState<Language>('km');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved =
        window.localStorage.getItem(THEME_STORAGE_KEY) ??
        window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
      return saved === null ? true : saved === 'dark';
    } catch {
      return true;
    }
  });
  const [autoPlay, setAutoPlay] = useState<boolean>(() => {
    try {
      const saved =
        window.localStorage.getItem(AUTOPLAY_STORAGE_KEY) ??
        window.localStorage.getItem(LEGACY_AUTOPLAY_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [sidebarExpanded, setSidebarExpanded] = useState<boolean>(true);

  // Auth & Local Profile State
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [localProfile, setLocalProfile] = useState<LocalProfile | null>(() => loadLocalProfile());
  const [localProfileModalOpen, setLocalProfileModalOpen] = useState(false);
  const [localProfileFallbackNotice, setLocalProfileFallbackNotice] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  // Home Feed, Shorts, Search Channels & Pull-to-Refresh State
  const [searchInput, setSearchInput] = useState('');
  const [committedQuery, setCommittedQuery] = useState('');
  const [category, setCategory] = useState<VideoCategory>('all');
  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [searchChannels, setSearchChannels] = useState<YouTubeChannelResult[]>([]);
  const [activeChannel, setActiveChannel] = useState<YouTubeChannelResult | null>(null);
  const [channelVideos, setChannelVideos] = useState<YouTubeVideo[]>([]);
  const [loadingChannel, setLoadingChannel] = useState(false);
  const [shorts, setShorts] = useState<YouTubeVideo[]>([]);
  const [initialShortId, setInitialShortId] = useState<string | null>(null);
  const [loadingVideos, setLoadingVideos] = useState(true);
  const [refreshingFeed, setRefreshingFeed] = useState(false);
  const [loadingMoreFeed, setLoadingMoreFeed] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [feedGeneration, setFeedGeneration] = useState(0);
  const [activeVideo, setActiveVideo] = useState<YouTubeVideo | null>(null);
  const [isMiniplayer, setIsMiniplayer] = useState(false);

  const pullStartYRef = useRef<number | null>(null);
  const isPullingRef = useRef(false);

  // Search Overlay (Mobile) & Recent Searches Dropdown (Desktop)
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [highlightedSearchIdx, setHighlightedSearchIdx] = useState(-1);
  const desktopSearchRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);

  // Persisted State (SQLite out-of-the-box + Firebase Firestore when signed in + LocalStorage in APK)
  const [playlists, setPlaylists] = useState<PlaylistRecord[]>([]);
  const [interactions, setInteractions] = useState<Record<string, VideoInteractionRecord>>({});
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryRecord[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryRecord[]>([]);
  const [watchLater, setWatchLater] = useState<WatchLaterRecord[]>([]);

  // Shared "Add to Playlist" Modal
  const [playlistModalVideo, setPlaylistModalVideo] = useState<YouTubeVideo | null>(null);
  const [quickPlaylistTitle, setQuickPlaylistTitle] = useState('');
  const [savingToPlaylist, setSavingToPlaylist] = useState(false);

  // Toast Feedback
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const copy = t(lang);
  const allowGooglePopup = canUseGooglePopupAuth();
  const clientUserKey = getOrCreateClientUserKey(firebaseUser?.uid, localProfile?.id);
  const authorDisplayName =
    userProfile?.displayName ||
    firebaseUser?.displayName ||
    localProfile?.displayName ||
    copy.youProfileName;
  const headerAvatarColor = localProfile?.avatarColor || '#FF0000';
  const headerAvatarText =
    localProfile?.avatarBadge || authorDisplayName.slice(0, 1).toUpperCase();

  // Hydrate Local Profile from IndexedDB if LocalStorage was cleared in Android WebView
  useEffect(() => {
    let active = true;
    void hydrateLocalProfileFromIDB().then((hydrated) => {
      if (active && hydrated) {
        setLocalProfile((prev) => prev ?? hydrated);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const notify = (message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3000);
  };

  // Sync Tailwind dark class on <html> and persist preference
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Focus mobile search input when overlay opens
  useEffect(() => {
    if (mobileSearchOpen) {
      window.setTimeout(() => mobileSearchInputRef.current?.focus(), 40);
    }
  }, [mobileSearchOpen]);

  // Auth listener
  useEffect(() => {
    const unsub = subscribeAuthState(async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          const profile = await syncUserProfile(user, lang);
          setUserProfile(profile);
          if (profile.language === 'km' || profile.language === 'en') {
            setLang(profile.language);
          }
        } catch (err) {
          console.error('Failed syncing user profile:', err);
        }
      } else {
        setUserProfile(null);
      }
    });
    return () => unsub();
  }, []);

  // Load SQLite persisted state (history, search history, watch later for everyone + library for guests)
  const refreshLocalState = useCallback(async () => {
    try {
      const state = await fetchLocalState(clientUserKey);
      setWatchHistory(state.history ?? []);
      setSearchHistory(state.searchHistory ?? []);
      setWatchLater(state.watchLater ?? []);
      if (!firebaseUser) {
        setPlaylists(state.playlists ?? []);
        setInteractions(state.interactions ?? {});
        setSubscriptions(state.subscriptions ?? []);
      }
    } catch (err) {
      console.error('Failed loading SQLite state:', err);
    }
  }, [clientUserKey, firebaseUser]);

  useEffect(() => {
    void refreshLocalState();
  }, [refreshLocalState]);

  // Automatic Offline Actions Queue resync when browser comes back online
  useEffect(() => {
    return startOfflineQueueAutoSync((result) => {
      if (result.syncedCount > 0) {
        void refreshLocalState();
        notify(
          `${t(lang).offlineSyncedToast} (${result.syncedCount})`,
          'success'
        );
      }
    });
  }, [lang, refreshLocalState]);

  // Firestore real-time subscriptions when signed in with Google
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    const unsubPl = subscribeUserPlaylists(uid, setPlaylists);
    const unsubInt = subscribeVideoInteractions(uid, setInteractions);
    const unsubSub = subscribeSubscriptions(uid, setSubscriptions);
    return () => {
      unsubPl();
      unsubInt();
      unsubSub();
    };
  }, [firebaseUser]);

  // Close desktop Recent Searches dropdown on outside click
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        desktopSearchRef.current &&
        !desktopSearchRef.current.contains(event.target as Node)
      ) {
        setSearchDropdownOpen(false);
        setHighlightedSearchIdx(-1);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  const recordQuotaLogIfSignedIn = (log?: ServerQuotaLog) => {
    if (!firebaseUser || !log) return;
    void logQuotaEventToFirestore(firebaseUser.uid, {
      quotaDatePt: log.quotaDatePt,
      bucketName: log.bucketName,
      endpoint: log.endpoint,
      unitsUsed: log.unitsUsed,
      cacheHit: log.cacheHit,
    }).catch(() => {});
  };

  // Load Home Videos & Live Search Results (All YouTube Videos + Channels)
  useEffect(() => {
    let active = true;
    setLoadingVideos(true);
    setActiveChannel(null);
    searchVideos(committedQuery, category)
      .then((res) => {
        if (!active) return;
        setVideos(res.items);
        setSearchChannels(res.channels ?? []);
        setFeedGeneration((g) => g + 1);
        recordQuotaLogIfSignedIn(res.quotaLog);
      })
      .catch((err) => {
        if (!active) return;
        notify(err instanceof Error ? err.message : 'Failed loading videos', 'error');
      })
      .finally(() => {
        if (active) setLoadingVideos(false);
      });
    return () => {
      active = false;
    };
  }, [committedQuery, category]);

  // Load Fresh Randomized Shorts Feed
  useEffect(() => {
    let active = true;
    fetchShorts()
      .then((items) => {
        if (active) setShorts(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Pull-to-Refresh / Instant Fresh Random Videos Update (like real YouTube)
  const handleRefreshFreshFeed = useCallback(async () => {
    if (refreshingFeed) return;
    setRefreshingFeed(true);
    setActiveChannel(null);
    try {
      const currentIds = videos.map((v) => v.id);
      const [res, freshShorts] = await Promise.all([
        searchVideos(committedQuery, category, {
          forceRefresh: true,
          excludeIds: committedQuery ? undefined : currentIds,
        }),
        !committedQuery ? fetchShorts(true) : Promise.resolve(null),
      ]);
      setVideos(res.items);
      setSearchChannels(res.channels ?? []);
      setFeedGeneration((g) => g + 1);
      if (freshShorts && freshShorts.length > 0) {
        setShorts(freshShorts);
      }
      recordQuotaLogIfSignedIn(res.quotaLog);
    } catch {
      notify(lang === 'km' ? 'មិនអាចផ្ទុកវីដេអូថ្មីៗបានទេ' : 'Failed to refresh videos', 'error');
    } finally {
      setRefreshingFeed(false);
    }
  }, [refreshingFeed, videos, committedQuery, category, lang]);

  // Load More Fresh Random Videos at bottom of Home feed
  const handleLoadMoreFreshVideos = useCallback(async () => {
    if (loadingMoreFeed || loadingVideos || refreshingFeed || committedQuery) return;
    setLoadingMoreFeed(true);
    try {
      const existingIds = videos.map((v) => v.id);
      const res = await searchVideos('', category, {
        forceRefresh: true,
        excludeIds: existingIds,
      });
      const existingSet = new Set(existingIds);
      const uniqueNew = res.items.filter((v) => !existingSet.has(v.id));
      if (uniqueNew.length > 0) {
        setVideos((prev) => [...prev, ...uniqueNew]);
      } else if (res.items.length > 0) {
        setVideos(res.items);
        setFeedGeneration((g) => g + 1);
      }
    } finally {
      setLoadingMoreFeed(false);
    }
  }, [loadingMoreFeed, loadingVideos, refreshingFeed, committedQuery, videos, category]);

  // Open a YouTube Channel from Search Results to browse all its real videos
  const handleOpenChannel = async (channel: YouTubeChannelResult) => {
    setActiveChannel(channel);
    setLoadingChannel(true);
    setChannelVideos([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      const res = await fetchChannelUploads(channel.channelId);
      if (res.items.length > 0) {
        setChannelVideos(res.items);
      } else {
        // Fallback: live search for that channel's videos if RSS feed is unavailable
        const searchRes = await searchVideos(channel.title, 'all');
        setChannelVideos(searchRes.items);
      }
    } catch {
      setChannelVideos([]);
    } finally {
      setLoadingChannel(false);
    }
  };

  // Authentic YouTube Touch Pull-to-Refresh Gesture Handlers
  const PULL_THRESHOLD = 68;
  const handleFeedTouchStart = (e: React.TouchEvent) => {
    if (refreshingFeed || loadingVideos || activeChannel) return;
    if (window.scrollY <= 2 && e.touches.length === 1) {
      pullStartYRef.current = e.touches[0].clientY;
      isPullingRef.current = true;
    }
  };

  const handleFeedTouchMove = (e: React.TouchEvent) => {
    if (!isPullingRef.current || pullStartYRef.current === null || refreshingFeed) return;
    if (window.scrollY > 2) {
      isPullingRef.current = false;
      pullStartYRef.current = null;
      setPullDistance(0);
      return;
    }
    const deltaY = e.touches[0].clientY - pullStartYRef.current;
    if (deltaY > 8) {
      // Dampened elastic pull like native YouTube mobile app
      const damped = Math.min(105, Math.round((deltaY - 8) * 0.55));
      setPullDistance(damped);
    } else {
      setPullDistance(0);
    }
  };

  const handleFeedTouchEnd = () => {
    if (!isPullingRef.current) return;
    const triggered = pullDistance >= PULL_THRESHOLD;
    isPullingRef.current = false;
    pullStartYRef.current = null;
    setPullDistance(0);
    if (triggered) {
      void handleRefreshFreshFeed();
    }
  };

  const handleWatchVideo = (video: YouTubeVideo) => {
    setActiveVideo(video);
    setIsMiniplayer(false);
    if (activeTab === 'shorts') {
      setActiveTab('home');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void recordWatchHistory(clientUserKey, video)
      .then((updated) => setWatchHistory(updated))
      .catch((err) => console.error('Watch history save error:', err));
  };

  const handleMinimizeToMiniplayer = () => {
    if (activeVideo) {
      setIsMiniplayer(true);
    }
  };

  const handleExpandFromMiniplayer = () => {
    if (activeVideo) {
      setIsMiniplayer(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleCloseMiniplayer = () => {
    setActiveVideo(null);
    setIsMiniplayer(false);
  };

  const handleOpenShort = (shortId: string) => {
    setActiveVideo(null);
    setIsMiniplayer(false);
    setInitialShortId(shortId);
    setActiveTab('shorts');
  };

  const handleRemoveHistoryItem = async (videoId: string) => {
    try {
      const updated = await removeWatchHistoryItem(clientUserKey, videoId);
      setWatchHistory(updated);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed removing history item', 'error');
    }
  };

  const handleClearHistory = async () => {
    try {
      await clearWatchHistory(clientUserKey);
      setWatchHistory([]);
      notify(copy.toastDeleted, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed clearing history', 'error');
    }
  };

  const handleToggleWatchLater = async (video: YouTubeVideo) => {
    const exists = watchLater.some((w) => w.videoId === video.id);
    try {
      if (exists) {
        const updated = await removeFromWatchLater(clientUserKey, video.id);
        setWatchLater(updated);
        notify(copy.toastRemovedWatchLater, 'success');
      } else {
        const updated = await addToWatchLater(clientUserKey, video);
        setWatchLater(updated);
        notify(copy.toastSavedWatchLater, 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Watch Later failed', 'error');
    }
  };

  const handleRemoveWatchLaterById = async (videoId: string) => {
    try {
      const updated = await removeFromWatchLater(clientUserKey, videoId);
      setWatchLater(updated);
      notify(copy.toastRemovedWatchLater, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed removing Watch Later item', 'error');
    }
  };

  const handleShareVideo = (video: YouTubeVideo) => {
    const shareUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
    const shareTitle = lang === 'km' && video.titleKm ? video.titleKm : video.title;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      void navigator
        .share({ title: shareTitle, url: shareUrl })
        .catch(() => {
          // User cancelled native share sheet
        });
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard
        .writeText(shareUrl)
        .then(() => notify(copy.toastLinkCopied, 'success'))
        .catch(() => notify(shareUrl, 'success'));
    }
  };

  const openLocalProfileModal = (showFallbackNotice = false) => {
    setLocalProfileFallbackNotice(showFallbackNotice);
    setLocalProfileModalOpen(true);
  };

  const handleSaveLocalProfile = (input: {
    displayName: string;
    avatarColor: string;
    avatarBadge: string;
  }) => {
    const saved = saveLocalProfile({
      displayName: input.displayName,
      avatarColor: input.avatarColor,
      avatarBadge: input.avatarBadge,
      existing: localProfile,
    });
    setLocalProfile(saved);
    setLocalProfileModalOpen(false);
    setLocalProfileFallbackNotice(false);
    notify(copy.localProfileSavedToast, 'success');
  };

  const handleSignIn = async () => {
    // Inside Capacitor / Android WebView / standalone APK on localhost: NEVER launch Firebase popup
    if (!allowGooglePopup) {
      openLocalProfileModal(false);
      return;
    }

    setSigningIn(true);
    try {
      await signInWithGoogle();
      notify(lang === 'km' ? 'បានចូលគណនី Google ដោយជោគជ័យ' : 'Signed in with Google', 'success');
    } catch {
      // Automatic fallback to built-in Local Profile if popup is blocked or fails
      openLocalProfileModal(true);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    notify(lang === 'km' ? 'បានចាកចេញពីគណនី' : 'Signed out', 'success');
  };

  const handleToggleLanguage = () => {
    const next: Language = lang === 'km' ? 'en' : 'km';
    setLang(next);
    if (firebaseUser) {
      void updateUserLanguage(firebaseUser.uid, next).catch(() => {});
    }
  };

  const handleToggleAutoPlay = () => {
    setAutoPlay((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTOPLAY_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      notify(next ? copy.autoPlayEnabledToast : copy.autoPlayDisabledToast, 'success');
      return next;
    });
  };

  const filteredRecentSearches = searchHistory
    .filter((item) => {
      const needle = searchInput.trim().toLowerCase();
      if (!needle) return true;
      return item.query.toLowerCase().includes(needle);
    })
    .slice(0, 10);

  const executeSearch = (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    setSearchInput(trimmed);
    if (activeVideo) {
      setIsMiniplayer(true);
    }
    setActiveTab('home');
    setCommittedQuery(trimmed);
    setSearchDropdownOpen(false);
    setMobileSearchOpen(false);
    setHighlightedSearchIdx(-1);
    if (trimmed.length > 0) {
      void recordSearchHistory(clientUserKey, trimmed)
        .then((updated) => setSearchHistory(updated))
        .catch((err) => console.error('Search history save error:', err));
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      searchDropdownOpen &&
      highlightedSearchIdx >= 0 &&
      highlightedSearchIdx < filteredRecentSearches.length
    ) {
      executeSearch(filteredRecentSearches[highlightedSearchIdx].query);
      return;
    }
    executeSearch(searchInput);
  };

  const handleRemoveSearchHistory = async (id: string) => {
    try {
      const updated = await removeSearchHistoryItem(clientUserKey, id);
      setSearchHistory(updated);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed removing search item', 'error');
    }
  };

  const handleClearSearchHistory = async () => {
    try {
      await clearSearchHistory(clientUserKey);
      setSearchHistory([]);
      setSearchDropdownOpen(false);
      setHighlightedSearchIdx(-1);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed clearing search history', 'error');
    }
  };

  const handleRateVideo = async (video: YouTubeVideo, nextRating: RatingState) => {
    try {
      let queuedOffline = false;
      if (firebaseUser) {
        const [proxyRes] = await Promise.all([
          proxyVideoRating(video.id, nextRating),
          persistVideoRating(firebaseUser.uid, video, nextRating),
        ]);
        queuedOffline = Boolean(proxyRes.queuedOffline);
        recordQuotaLogIfSignedIn(proxyRes.quotaLog);
      } else {
        const [proxyRes, saved] = await Promise.all([
          proxyVideoRating(video.id, nextRating),
          saveLocalInteraction(clientUserKey, video, nextRating),
        ]);
        queuedOffline = Boolean(proxyRes.queuedOffline);
        recordQuotaLogIfSignedIn(proxyRes.quotaLog);
        setInteractions((prev) => ({ ...prev, [video.id]: saved }));
      }
      notify(
        queuedOffline
          ? copy.offlineQueuedToast
          : nextRating === 'like'
            ? copy.toastLiked
            : copy.toastDisliked,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rating failed', 'error');
    }
  };

  const handleToggleSubscribe = async (video: YouTubeVideo) => {
    const alreadySubscribed = subscriptions.some((s) => s.channelId === video.channelId);
    try {
      let queuedOffline = false;
      if (alreadySubscribed) {
        if (firebaseUser) {
          const [proxyRes] = await Promise.all([
            proxyUnsubscribeChannel(video.channelId),
            persistUnsubscribeChannel(firebaseUser.uid, video.channelId),
          ]);
          queuedOffline = Boolean(proxyRes.queuedOffline);
          recordQuotaLogIfSignedIn(proxyRes.quotaLog);
        } else {
          const [proxyRes] = await Promise.all([
            proxyUnsubscribeChannel(video.channelId),
            removeLocalSubscription(clientUserKey, video.channelId),
          ]);
          queuedOffline = Boolean(proxyRes.queuedOffline);
          setSubscriptions((prev) => prev.filter((s) => s.channelId !== video.channelId));
        }
        notify(queuedOffline ? copy.offlineQueuedToast : copy.toastUnsubscribed, 'success');
      } else {
        const channelPayload = {
          channelId: video.channelId,
          channelTitle: video.channelTitle,
          channelAvatarUrl: video.channelAvatarUrl,
          subscriberCount: video.subscriberCount,
          uploadsPlaylistId: video.uploadsPlaylistId,
        };
        if (firebaseUser) {
          const [proxyRes] = await Promise.all([
            proxySubscribeChannel(video.channelId),
            persistSubscribeChannel(firebaseUser.uid, channelPayload),
          ]);
          queuedOffline = Boolean(proxyRes.queuedOffline);
          recordQuotaLogIfSignedIn(proxyRes.quotaLog);
        } else {
          const [proxyRes, saved] = await Promise.all([
            proxySubscribeChannel(video.channelId),
            saveLocalSubscription(clientUserKey, channelPayload),
          ]);
          queuedOffline = Boolean(proxyRes.queuedOffline);
          setSubscriptions((prev) => [saved, ...prev.filter((s) => s.channelId !== saved.channelId)]);
        }
        notify(queuedOffline ? copy.offlineQueuedToast : copy.toastSubscribed, 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Subscription action failed', 'error');
    }
  };

  const handleUnsubscribeFromList = async (channelId: string) => {
    try {
      if (firebaseUser) {
        const [proxyRes] = await Promise.all([
          proxyUnsubscribeChannel(channelId),
          persistUnsubscribeChannel(firebaseUser.uid, channelId),
        ]);
        recordQuotaLogIfSignedIn(proxyRes.quotaLog);
      } else {
        await Promise.all([
          proxyUnsubscribeChannel(channelId),
          removeLocalSubscription(clientUserKey, channelId),
        ]);
        setSubscriptions((prev) => prev.filter((s) => s.channelId !== channelId));
      }
      notify(copy.toastUnsubscribed, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unsubscribe failed', 'error');
    }
  };

  const handleSaveToExistingPlaylist = async (playlistId: string) => {
    if (!playlistModalVideo) return;
    setSavingToPlaylist(true);
    try {
      if (firebaseUser) {
        await addVideoToPlaylist(playlistId, firebaseUser.uid, playlistModalVideo, '');
      } else {
        await addLocalPlaylistItem(clientUserKey, playlistId, playlistModalVideo, '');
        await refreshLocalState();
      }
      setPlaylistModalVideo(null);
      notify(copy.toastAddedToPlaylist, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed saving video', 'error');
    } finally {
      setSavingToPlaylist(false);
    }
  };

  const handleQuickCreateAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickPlaylistTitle.trim();
    if (!title || !playlistModalVideo) return;
    setSavingToPlaylist(true);
    try {
      let newId: string;
      if (firebaseUser) {
        newId = await createPlaylist(firebaseUser.uid, {
          title,
          description: '',
          category: 'music',
          coverImageUrl: playlistModalVideo.thumbnailUrl,
          isPublic: false,
        });
        await addVideoToPlaylist(newId, firebaseUser.uid, playlistModalVideo, '');
      } else {
        const created = await createLocalPlaylist(clientUserKey, {
          title,
          description: '',
          category: 'music',
          coverImageUrl: playlistModalVideo.thumbnailUrl,
          isPublic: false,
        });
        await addLocalPlaylistItem(clientUserKey, created.id, playlistModalVideo, '');
        await refreshLocalState();
      }
      setQuickPlaylistTitle('');
      setPlaylistModalVideo(null);
      notify(copy.toastAddedToPlaylist, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed creating playlist', 'error');
    } finally {
      setSavingToPlaylist(false);
    }
  };

  // Authentic 5-Tab YouTube Navigation
  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: copy.navHome, icon: <Home className="w-5 h-5" /> },
    { id: 'shorts', label: copy.navShorts, icon: <Flame className="w-5 h-5" /> },
    { id: 'subscriptions', label: copy.navSubscriptions, icon: <Tv className="w-5 h-5" /> },
    { id: 'playlists', label: copy.navPlaylists, icon: <ListVideo className="w-5 h-5" /> },
    { id: 'you', label: copy.navYou, icon: <UserIcon className="w-5 h-5" /> },
  ];

  const handleNavSelect = (tab: ActiveTab) => {
    const alreadyOnHome =
      tab === 'home' && activeTab === 'home' && !isFullWatchPage && !activeChannel;
    setActiveTab(tab);
    if (tab === 'shorts') {
      // Stop miniplayer when entering full-screen vertical Shorts player to avoid dual audio
      setActiveVideo(null);
      setIsMiniplayer(false);
    } else {
      setInitialShortId(null);
      if (activeVideo) {
        setIsMiniplayer(true);
      }
      if (alreadyOnHome) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        void handleRefreshFreshFeed();
      }
    }
  };

  const isFullWatchPage = Boolean(activeVideo && !isMiniplayer);
  const feedAnimationKey = `${category}::${committedQuery}::${feedGeneration}`;
  const topFeedVideos = videos.slice(0, 4);
  const restFeedVideos = videos.slice(4);
  const showShortsShelf = !loadingVideos && !committedQuery && shorts.length > 0;

  return (
    <div className="min-h-screen bg-white dark:bg-[#0F0F0F] text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors">
      {/* Sticky Top App Bar (Authentic YouTube Header) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur-md border-b border-[#E5E5E5] dark:border-[#272727] px-3 sm:px-4 flex items-center justify-between gap-3">
        {/* Left: Desktop Sidebar Hamburger + CamTube Red Play Logo */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarExpanded((prev) => !prev)}
            aria-label="Toggle navigation sidebar"
            className="hidden lg:inline-flex items-center justify-center w-10 h-10 rounded-full hover:bg-[#F2F2F2] dark:hover:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              const alreadyOnHome = activeTab === 'home' && !committedQuery && category === 'all' && !activeChannel;
              setActiveTab('home');
              setActiveChannel(null);
              if (activeVideo) {
                setIsMiniplayer(true);
              }
              setCommittedQuery('');
              setSearchInput('');
              setCategory('all');
              window.scrollTo({ top: 0, behavior: 'smooth' });
              if (alreadyOnHome) {
                void handleRefreshFreshFeed();
              }
            }}
            className="inline-flex items-center gap-2 py-1 pr-1 cursor-pointer"
          >
            <span className="w-8 h-6 rounded-lg bg-[#FF0000] text-white flex items-center justify-center shadow-xs shrink-0">
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            </span>
            <span className="text-lg font-extrabold tracking-tight text-[#0F0F0F] dark:text-white whitespace-nowrap">
              {copy.brand}
            </span>
          </button>
        </div>

        {/* Center: Desktop YouTube Search Bar + SQLite Recent Searches Dropdown */}
        <div ref={desktopSearchRef} className="hidden md:block relative flex-1 max-w-xl mx-auto">
          <form onSubmit={handleSearchSubmit} className="flex items-center">
            <div className="relative flex-1">
              <input
                type="search"
                role="combobox"
                aria-expanded={searchDropdownOpen && filteredRecentSearches.length > 0}
                aria-autocomplete="list"
                aria-controls="desktop-recent-searches"
                value={searchInput}
                onFocus={() => setSearchDropdownOpen(true)}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setSearchDropdownOpen(true);
                  setHighlightedSearchIdx(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchDropdownOpen(false);
                    setHighlightedSearchIdx(-1);
                    return;
                  }
                  if (!searchDropdownOpen || filteredRecentSearches.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlightedSearchIdx((prev) =>
                      prev < filteredRecentSearches.length - 1 ? prev + 1 : 0
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlightedSearchIdx((prev) =>
                      prev > 0 ? prev - 1 : filteredRecentSearches.length - 1
                    );
                  }
                }}
                placeholder={copy.searchPlaceholder}
                className="w-full h-10 pl-4 pr-9 rounded-l-full border border-[#CCCCCC] dark:border-[#303030] bg-white dark:bg-[#121212] text-sm text-[#0F0F0F] dark:text-[#F1F1F1] placeholder:text-[#606060] dark:placeholder:text-[#888888] focus:outline-none focus:border-[#1C62B9] dark:focus:border-[#3EA6FF]"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setCommittedQuery('');
                    setHighlightedSearchIdx(-1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-[#606060] dark:text-[#AAAAAA] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              aria-label={copy.searchBtn}
              className="h-10 px-5 rounded-r-full border border-l-0 border-[#CCCCCC] dark:border-[#303030] bg-[#F8F8F8] dark:bg-[#222222] hover:bg-[#F0F0F0] dark:hover:bg-[#303030] text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <Search className="w-4 h-4" />
            </button>
          </form>

          {searchDropdownOpen && filteredRecentSearches.length > 0 && (
            <div
              id="desktop-recent-searches"
              role="listbox"
              aria-label={copy.recentSearches}
              className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-2xl border border-[#E5E5E5] dark:border-[#303030] bg-white dark:bg-[#212121] shadow-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#E5E5E5] dark:border-[#303030]">
                <span className="text-xs font-semibold text-[#606060] dark:text-[#AAAAAA]">
                  {copy.recentSearches}
                </span>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void handleClearSearchHistory()}
                  className="text-xs font-medium text-[#606060] dark:text-[#AAAAAA] hover:text-[#FF0000] cursor-pointer"
                >
                  {copy.clearRecentSearches}
                </button>
              </div>
              <ul className="py-1 max-h-72 overflow-y-auto">
                {filteredRecentSearches.map((item, idx) => {
                  const highlighted = idx === highlightedSearchIdx;
                  return (
                    <li
                      key={item.id}
                      role="option"
                      aria-selected={highlighted}
                      className={`flex items-center justify-between gap-2 px-2 ${
                        highlighted
                          ? 'bg-[#F2F2F2] dark:bg-[#3F3F3F]'
                          : 'hover:bg-[#F2F2F2] dark:hover:bg-[#333333]'
                      }`}
                    >
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => executeSearch(item.query)}
                        className="flex-1 min-w-0 min-h-[42px] flex items-center gap-3 px-2 text-left text-sm text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer"
                      >
                        <Clock className="w-4 h-4 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                        <span className="truncate font-medium">{item.query}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={copy.removeSearchItem}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleRemoveSearchHistory(item.id);
                        }}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-[#606060] dark:text-[#AAAAAA] hover:text-[#FF0000] cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Right: Mobile Search Icon, Language Toggle (KM/EN), Dark/Light Theme Toggle */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Mobile Search Button */}
          <button
            type="button"
            onClick={() => setMobileSearchOpen(true)}
            aria-label={copy.searchBtn}
            className="md:hidden w-10 h-10 rounded-full flex items-center justify-center text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] transition-colors cursor-pointer"
          >
            <Search className="w-5 h-5" />
          </button>

          {/* Language Toggle (KM/EN) */}
          <button
            type="button"
            onClick={handleToggleLanguage}
            className="min-h-[36px] px-3 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
          >
            {lang === 'km' ? 'KM' : 'EN'}
          </button>

          {/* Dark / Light Mode Toggle */}
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={copy.darkModeLabel}
            className="w-10 h-10 rounded-full flex items-center justify-center text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>

          {/* Quick Account Avatar on Desktop */}
          <button
            type="button"
            onClick={() => handleNavSelect('you')}
            aria-label={copy.navYou}
            style={!firebaseUser?.photoURL ? { backgroundColor: headerAvatarColor } : undefined}
            className="hidden sm:inline-flex w-9 h-9 rounded-full text-white items-center justify-center text-xs font-extrabold overflow-hidden ml-1 cursor-pointer shrink-0"
          >
            {firebaseUser?.photoURL ? (
              <img
                src={firebaseUser.photoURL}
                alt={authorDisplayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              headerAvatarText
            )}
          </button>
        </div>
      </header>

      {/* Full-Screen YouTube Mobile Search Overlay (with SQLite Recent Search History) */}
      {mobileSearchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-white dark:bg-[#0F0F0F] flex flex-col md:hidden"
        >
          <div className="h-14 px-2 flex items-center gap-2 border-b border-[#E5E5E5] dark:border-[#272727]">
            <button
              type="button"
              onClick={() => setMobileSearchOpen(false)}
              aria-label={copy.backToExplore}
              className="w-10 h-10 rounded-full flex items-center justify-center text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <form onSubmit={handleSearchSubmit} className="flex-1 flex items-center gap-1.5">
              <div className="relative flex-1">
                <input
                  ref={mobileSearchInputRef}
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={copy.searchPlaceholder}
                  className="w-full h-10 pl-4 pr-9 rounded-full bg-[#F2F2F2] dark:bg-[#272727] text-sm text-[#0F0F0F] dark:text-[#F1F1F1] placeholder:text-[#606060] dark:placeholder:text-[#AAAAAA] focus:outline-none"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setCommittedQuery('');
                    }}
                    aria-label="Clear"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-[#606060] dark:text-[#AAAAAA]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                aria-label={copy.searchBtn}
                className="w-10 h-10 rounded-full bg-[#F2F2F2] dark:bg-[#272727] flex items-center justify-center text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0 cursor-pointer"
              >
                <Search className="w-4 h-4" />
              </button>
            </form>
          </div>

          <div className="flex-1 overflow-y-auto px-3 py-3">
            {filteredRecentSearches.length > 0 ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between px-2 py-1.5">
                  <span className="text-xs font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    {copy.recentSearches}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleClearSearchHistory()}
                    className="text-xs font-medium text-[#606060] dark:text-[#AAAAAA] hover:text-[#FF0000] cursor-pointer"
                  >
                    {copy.clearRecentSearches}
                  </button>
                </div>
                {filteredRecentSearches.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl hover:bg-[#F2F2F2] dark:hover:bg-[#272727] px-2"
                  >
                    <button
                      type="button"
                      onClick={() => executeSearch(item.query)}
                      className="flex-1 min-h-[46px] flex items-center gap-3 text-left text-sm text-[#0F0F0F] dark:text-[#F1F1F1] min-w-0 cursor-pointer"
                    >
                      <Clock className="w-4 h-4 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                      <span className="truncate font-medium">{item.query}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={copy.removeSearchItem}
                      onClick={() => void handleRemoveSearchHistory(item.id)}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-[#606060] dark:text-[#AAAAAA] hover:text-[#FF0000] cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-center text-xs text-[#606060] dark:text-[#AAAAAA] py-12">
                {copy.searchPlaceholder}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Body Layout: Collapsible Desktop Left Sidebar + Main Viewport */}
      <div className="flex min-h-[calc(100vh-3.5rem)]">
        {/* Collapsible YouTube Desktop Sidebar (Hidden on Mobile & Full Watch Page) */}
        {!isFullWatchPage && (
          <aside
            className={`hidden lg:flex lg:flex-col lg:fixed lg:top-14 lg:bottom-0 lg:left-0 z-20 bg-white dark:bg-[#0F0F0F] border-r border-[#E5E5E5] dark:border-[#272727] transition-all duration-200 ${
              sidebarExpanded ? 'w-56 px-3 py-3' : 'w-[72px] px-1.5 py-3'
            }`}
          >
            <nav className="space-y-1">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavSelect(item.id)}
                    title={item.label}
                    className={`w-full rounded-xl transition-colors cursor-pointer ${
                      sidebarExpanded
                        ? 'flex items-center gap-4 min-h-[44px] px-3 text-sm'
                        : 'flex flex-col items-center justify-center gap-1 py-3 px-1 text-[10px]'
                    } ${
                      active
                        ? 'bg-[#F2F2F2] dark:bg-[#272727] font-semibold text-[#0F0F0F] dark:text-white'
                        : 'text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727]'
                    }`}
                  >
                    <span className={active ? 'text-[#FF0000]' : ''}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Quick Subscribed Channels in Expanded Desktop Sidebar */}
            {sidebarExpanded && subscriptions.length > 0 && (
              <div className="mt-5 pt-4 border-t border-[#E5E5E5] dark:border-[#272727] space-y-1 overflow-y-auto no-scrollbar">
                <p className="px-3 pb-1 text-xs font-semibold text-[#606060] dark:text-[#AAAAAA]">
                  {copy.navSubscriptions}
                </p>
                {subscriptions.slice(0, 8).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => handleNavSelect('subscriptions')}
                    className="w-full flex items-center gap-3 min-h-[40px] px-3 rounded-xl text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] transition-colors cursor-pointer"
                  >
                    <span className="w-6 h-6 rounded-full overflow-hidden bg-[#272727] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                      {sub.channelAvatarUrl ? (
                        <img
                          src={sub.channelAvatarUrl}
                          alt={sub.channelTitle}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        sub.channelTitle.slice(0, 1).toUpperCase()
                      )}
                    </span>
                    <span className="truncate">{sub.channelTitle}</span>
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}

        {/* Main Viewport */}
        <main
          className={`flex-1 min-w-0 pb-20 lg:pb-6 transition-all duration-200 ${
            isFullWatchPage ? 'lg:pl-0' : sidebarExpanded ? 'lg:pl-56' : 'lg:pl-[72px]'
          }`}
        >
          {/* Persistent Watch Page & Draggable Floating Miniplayer */}
          {activeVideo && (
            <VideoPlayerView
              lang={lang}
              video={activeVideo}
              isMiniplayer={isMiniplayer}
              userKey={clientUserKey}
              authorName={authorDisplayName}
              currentRating={interactions[activeVideo.id]?.rating ?? 'none'}
              isSubscribed={subscriptions.some((s) => s.channelId === activeVideo.channelId)}
              isInWatchLater={watchLater.some((w) => w.videoId === activeVideo.id)}
              recommendedVideos={videos}
              autoPlay={autoPlay}
              onToggleAutoPlay={handleToggleAutoPlay}
              onBack={handleMinimizeToMiniplayer}
              onExpandFromMiniplayer={handleExpandFromMiniplayer}
              onCloseMiniplayer={handleCloseMiniplayer}
              onSelectVideo={handleWatchVideo}
              onRate={handleRateVideo}
              onToggleSubscribe={handleToggleSubscribe}
              onToggleWatchLater={(v) => void handleToggleWatchLater(v)}
              onOpenPlaylistModal={(v) => setPlaylistModalVideo(v)}
              onShare={handleShareVideo}
              onNotify={notify}
              onQuotaEvent={recordQuotaLogIfSignedIn}
            />
          )}

          {/* Active Tab View (shown when not in full Watch Page mode) */}
          {!isFullWatchPage && (activeTab === 'home' ? (
            <div
              onTouchStart={handleFeedTouchStart}
              onTouchMove={handleFeedTouchMove}
              onTouchEnd={handleFeedTouchEnd}
              className="min-h-[calc(100vh-4rem)]"
            >
              {/* Sticky Horizontal Category Chips Bar + Instant Fresh Shuffle Button */}
              <div className="sticky top-14 z-10 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur-sm border-b border-[#E5E5E5] dark:border-[#272727]">
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar px-3 sm:px-6 py-2.5">
                  {HOME_CATEGORY_CHIPS.map((cat) => {
                    const selected = category === cat && !committedQuery && !activeChannel;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setActiveChannel(null);
                          if (category === cat && !committedQuery) {
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                            void handleRefreshFreshFeed();
                          } else {
                            setCommittedQuery('');
                            setSearchInput('');
                            setCategory(cat);
                          }
                        }}
                        className={`min-h-[34px] px-3.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          selected
                            ? 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F]'
                            : 'bg-[#F2F2F2] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F]'
                        }`}
                      >
                        {CATEGORY_LABELS[cat][lang]}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    disabled={refreshingFeed || loadingVideos}
                    onClick={() => void handleRefreshFreshFeed()}
                    title={copy.refreshFreshBtn}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-lg bg-[#FF0000]/10 dark:bg-[#FF0000]/15 hover:bg-[#FF0000]/20 text-[#FF0000] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${refreshingFeed ? 'animate-spin' : ''}`}
                    />
                    <span>{copy.refreshFreshBtn}</span>
                  </button>
                </div>
              </div>

              {/* Native-Style YouTube Pull-to-Refresh Indicator */}
              {(pullDistance > 0 || refreshingFeed) && (
                <div
                  style={{
                    height: refreshingFeed ? 56 : Math.max(36, pullDistance),
                  }}
                  className="flex items-center justify-center gap-2.5 overflow-hidden bg-white dark:bg-[#0F0F0F] transition-[height] duration-150"
                >
                  <span className="w-8 h-8 rounded-full bg-white dark:bg-[#272727] shadow-md border border-[#E5E5E5] dark:border-[#3F3F3F] flex items-center justify-center text-[#FF0000]">
                    <RefreshCw
                      className={`w-4 h-4 ${refreshingFeed ? 'animate-spin' : ''}`}
                      style={
                        !refreshingFeed
                          ? { transform: `rotate(${Math.min(360, pullDistance * 4)}deg)` }
                          : undefined
                      }
                    />
                  </span>
                  <span className="text-xs font-medium text-[#606060] dark:text-[#AAAAAA]">
                    {refreshingFeed
                      ? copy.refreshingVideos
                      : pullDistance >= PULL_THRESHOLD
                        ? copy.releaseToRefresh
                        : copy.pullToRefresh}
                  </span>
                </div>
              )}

              {/* Active Channel Explorer View (when user taps a YouTube channel from search results) */}
              {activeChannel ? (
                <div className="sm:px-6 pt-4 pb-10 space-y-5">
                  <div className="px-3 sm:px-0 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveChannel(null)}
                      className="inline-flex items-center gap-2 min-h-[38px] px-3.5 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-xs sm:text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>{copy.closeChannelView}</span>
                    </button>
                  </div>

                  <div className="mx-3 sm:mx-0 rounded-2xl bg-[#F2F2F2] dark:bg-[#181818] border border-[#E5E5E5] dark:border-[#272727] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden bg-[#272727] text-white font-bold text-xl flex items-center justify-center shrink-0">
                        {activeChannel.avatarUrl ? (
                          <img
                            src={activeChannel.avatarUrl}
                            alt={activeChannel.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          activeChannel.title.slice(0, 1).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <h1 className="text-lg sm:text-xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                          {activeChannel.title}
                        </h1>
                        <p className="text-xs text-[#606060] dark:text-[#AAAAAA] truncate">
                          {[activeChannel.handle, activeChannel.subscriberCount]
                            .filter(Boolean)
                            .join(' • ')}
                        </p>
                        {activeChannel.description && (
                          <p className="text-xs text-[#606060] dark:text-[#AAAAAA] line-clamp-2">
                            {activeChannel.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {(() => {
                      const isSub = subscriptions.some(
                        (s) => s.channelId === activeChannel.channelId
                      );
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            void handleToggleSubscribe({
                              id: `ch_${activeChannel.channelId}`,
                              title: activeChannel.title,
                              titleKm: activeChannel.title,
                              description: activeChannel.description,
                              descriptionKm: activeChannel.description,
                              channelId: activeChannel.channelId,
                              channelTitle: activeChannel.title,
                              channelAvatarUrl: activeChannel.avatarUrl,
                              uploadsPlaylistId: activeChannel.uploadsPlaylistId,
                              subscriberCount: activeChannel.subscriberCount,
                              thumbnailUrl: activeChannel.avatarUrl,
                              publishedAt: new Date().toISOString(),
                              duration: '0:00',
                              viewCount: 0,
                              likeCount: 0,
                              category: 'cambodia',
                              madeForKids: false,
                              tags: [],
                            })
                          }
                          className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] px-5 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 ${
                            isSub
                              ? 'bg-[#E5E5E5] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1]'
                              : 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F]'
                          }`}
                        >
                          {isSub && <Bell className="w-4 h-4" />}
                          <span>{isSub ? copy.subscribed : copy.subscribe}</span>
                        </button>
                      );
                    })()}
                  </div>

                  {loadingChannel ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-y-2 sm:gap-x-4 sm:gap-y-7">
                      {Array.from({ length: 8 }).map((_, i) => (
                        <div key={i} className="space-y-3">
                          <div className="w-full aspect-video sm:rounded-xl bg-[#E5E5E5] dark:bg-[#272727] animate-pulse" />
                          <div className="px-3 sm:px-0 space-y-2 pb-3">
                            <div className="h-4 rounded bg-[#E5E5E5] dark:bg-[#272727] animate-pulse w-5/6" />
                            <div className="h-3 rounded bg-[#E5E5E5] dark:bg-[#272727] animate-pulse w-1/2" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : channelVideos.length === 0 ? (
                    <p className="py-12 text-center text-sm text-[#606060] dark:text-[#AAAAAA]">
                      {copy.noVideosFound}
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-y-1 sm:gap-x-4 sm:gap-y-7">
                      {channelVideos.map((video, idx) => (
                        <VideoCard
                          key={`ch-${activeChannel.channelId}-${video.id}`}
                          lang={lang}
                          video={video}
                          animationIndex={idx}
                          isInWatchLater={watchLater.some((w) => w.videoId === video.id)}
                          onSelect={handleWatchVideo}
                          onToggleWatchLater={(v) => void handleToggleWatchLater(v)}
                          onOpenPlaylistModal={(v) => setPlaylistModalVideo(v)}
                          onShare={handleShareVideo}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* Active Search Banner */}
                  {committedQuery && (
                    <div className="px-3.5 sm:px-6 pt-4 flex items-center justify-between gap-3">
                      <p className="text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA] truncate">
                        {lang === 'km' ? 'លទ្ធផលស្វែងរកសម្រាប់៖' : 'Search results for:'}{' '}
                        <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                          “{committedQuery}”
                        </span>
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchInput('');
                          setCommittedQuery('');
                          setSearchChannels([]);
                        }}
                        className="text-xs font-semibold text-[#FF0000] hover:underline shrink-0 cursor-pointer"
                      >
                        {copy.clearSearch}
                      </button>
                    </div>
                  )}

                  {/* Matching YouTube Channels Shelf (shown on real YouTube search) */}
                  {!loadingVideos && committedQuery && searchChannels.length > 0 && (
                    <div className="px-3.5 sm:px-6 pt-4 space-y-2.5">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
                        {copy.channelResultsTitle}
                      </p>
                      <div className="space-y-2.5">
                        {searchChannels.map((ch) => {
                          const isSub = subscriptions.some((s) => s.channelId === ch.channelId);
                          return (
                            <div
                              key={ch.channelId}
                              className="rounded-2xl bg-[#F2F2F2] dark:bg-[#181818] border border-[#E5E5E5] dark:border-[#272727] p-3.5 sm:p-4 flex items-center justify-between gap-3.5"
                            >
                              <button
                                type="button"
                                onClick={() => void handleOpenChannel(ch)}
                                className="flex items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer group"
                              >
                                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full overflow-hidden bg-[#272727] text-white font-bold text-lg flex items-center justify-center shrink-0">
                                  {ch.avatarUrl ? (
                                    <img
                                      src={ch.avatarUrl}
                                      alt={ch.title}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    ch.title.slice(0, 1).toUpperCase()
                                  )}
                                </div>
                                <div className="min-w-0 space-y-0.5">
                                  <h3 className="text-sm sm:text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] group-hover:text-[#FF0000] transition-colors truncate">
                                    {ch.title}
                                  </h3>
                                  <p className="text-xs text-[#606060] dark:text-[#AAAAAA] truncate">
                                    {[ch.handle, ch.subscriberCount].filter(Boolean).join(' • ')}
                                  </p>
                                  {ch.description && (
                                    <p className="hidden sm:block text-xs text-[#606060] dark:text-[#AAAAAA] line-clamp-1">
                                      {ch.description}
                                    </p>
                                  )}
                                </div>
                              </button>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => void handleOpenChannel(ch)}
                                  className="hidden sm:inline-flex items-center min-h-[36px] px-3.5 rounded-full bg-white dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                                >
                                  {copy.viewChannelVideos}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleToggleSubscribe({
                                      id: `ch_${ch.channelId}`,
                                      title: ch.title,
                                      titleKm: ch.title,
                                      description: ch.description,
                                      descriptionKm: ch.description,
                                      channelId: ch.channelId,
                                      channelTitle: ch.title,
                                      channelAvatarUrl: ch.avatarUrl,
                                      uploadsPlaylistId: ch.uploadsPlaylistId,
                                      subscriberCount: ch.subscriberCount,
                                      thumbnailUrl: ch.avatarUrl,
                                      publishedAt: new Date().toISOString(),
                                      duration: '0:00',
                                      viewCount: 0,
                                      likeCount: 0,
                                      category: 'cambodia',
                                      madeForKids: false,
                                      tags: [],
                                    })
                                  }
                                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-4 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                                    isSub
                                      ? 'bg-[#E5E5E5] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1]'
                                      : 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F]'
                                  }`}
                                >
                                  {isSub && <Bell className="w-3.5 h-3.5" />}
                                  <span>{isSub ? copy.subscribed : copy.subscribe}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Video Feed + Inline Shorts Shelf */}
                  <div className="sm:px-6 pt-0 sm:pt-5 space-y-6">
                    {loadingVideos ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-y-2 sm:gap-x-4 sm:gap-y-7">
                        {Array.from({ length: 8 }).map((_, i) => (
                          <div key={i} className="space-y-3">
                            <div className="w-full aspect-video sm:rounded-xl bg-[#E5E5E5] dark:bg-[#272727] animate-pulse" />
                            <div className="px-3 sm:px-0 flex gap-3 pb-3">
                              <div className="w-9 h-9 rounded-full bg-[#E5E5E5] dark:bg-[#272727] animate-pulse shrink-0" />
                              <div className="flex-1 space-y-2">
                                <div className="h-4 rounded bg-[#E5E5E5] dark:bg-[#272727] animate-pulse w-5/6" />
                                <div className="h-3 rounded bg-[#E5E5E5] dark:bg-[#272727] animate-pulse w-1/2" />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : videos.length === 0 ? (
                      <div className="py-16 px-4 text-center space-y-3">
                        <p className="text-sm text-[#606060] dark:text-[#AAAAAA]">
                          {copy.noVideosFound}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchInput('');
                            setCommittedQuery('');
                            setSearchChannels([]);
                            setCategory('all');
                          }}
                          className="min-h-[40px] px-4 rounded-full bg-[#F2F2F2] dark:bg-[#272727] text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer"
                        >
                          {copy.clearSearch}
                        </button>
                      </div>
                    ) : (
                      <>
                        {/* First Row of Videos */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-y-1 sm:gap-x-4 sm:gap-y-7">
                          {topFeedVideos.map((video, idx) => (
                            <VideoCard
                              key={`${feedAnimationKey}-${video.id}`}
                              lang={lang}
                              video={video}
                              animationIndex={idx}
                              isInWatchLater={watchLater.some((w) => w.videoId === video.id)}
                              onSelect={handleWatchVideo}
                              onToggleWatchLater={(v) => void handleToggleWatchLater(v)}
                              onOpenPlaylistModal={(v) => setPlaylistModalVideo(v)}
                              onShare={handleShareVideo}
                            />
                          ))}
                        </div>

                        {/* Authentic Horizontal Shorts Shelf (9:16 Vertical Cards) */}
                        {showShortsShelf && (
                          <section className="px-3 sm:px-0 py-3 border-y border-[#E5E5E5] dark:border-[#272727]">
                            <div className="flex items-center justify-between mb-3.5">
                              <div className="flex items-center gap-2">
                                <span className="w-7 h-7 rounded-lg bg-[#FF0000] text-white flex items-center justify-center">
                                  <Flame className="w-4 h-4 fill-current" />
                                </span>
                                <h2 className="text-base sm:text-lg font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                                  {copy.shortsTitle}
                                </h2>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleNavSelect('shorts')}
                                className="text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
                              >
                                {lang === 'km' ? 'មើលទាំងអស់' : 'View all'}
                              </button>
                            </div>

                            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
                              {shorts.map((shortVideo) => {
                                const shortTitle =
                                  lang === 'km' && shortVideo.titleKm
                                    ? shortVideo.titleKm
                                    : shortVideo.title;
                                return (
                                  <button
                                    key={shortVideo.id}
                                    type="button"
                                    onClick={() => handleOpenShort(shortVideo.id)}
                                    className="group relative w-36 sm:w-44 aspect-[9/16] rounded-xl overflow-hidden bg-[#212121] shrink-0 text-left cursor-pointer"
                                  >
                                    <img
                                      src={shortVideo.thumbnailUrl}
                                      alt={shortTitle}
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                                    />
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
                                    <div className="absolute bottom-2.5 inset-x-2.5 space-y-1 text-white">
                                      <p className="text-xs font-semibold leading-snug line-clamp-2 drop-shadow">
                                        {shortTitle}
                                      </p>
                                      <p className="text-[11px] text-white/80 tabular-nums">
                                        {formatCompactNumber(shortVideo.viewCount)} {copy.views}
                                      </p>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </section>
                        )}

                        {/* Remaining Videos Grid */}
                        {restFeedVideos.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-y-1 sm:gap-x-4 sm:gap-y-7">
                            {restFeedVideos.map((video, idx) => (
                              <VideoCard
                                key={`${feedAnimationKey}-${video.id}`}
                                lang={lang}
                                video={video}
                                animationIndex={topFeedVideos.length + idx}
                                isInWatchLater={watchLater.some((w) => w.videoId === video.id)}
                                onSelect={handleWatchVideo}
                                onToggleWatchLater={(v) => void handleToggleWatchLater(v)}
                                onOpenPlaylistModal={(v) => setPlaylistModalVideo(v)}
                                onShare={handleShareVideo}
                              />
                            ))}
                          </div>
                        )}

                        {/* Load More Fresh Videos Button (Home / Category Discovery) */}
                        {!committedQuery && (
                          <div className="pt-2 pb-6 flex justify-center">
                            <button
                              type="button"
                              disabled={loadingMoreFeed}
                              onClick={() => void handleLoadMoreFreshVideos()}
                              className="inline-flex items-center gap-2 min-h-[42px] px-6 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-xs sm:text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-4 h-4 ${loadingMoreFeed ? 'animate-spin' : ''}`}
                              />
                              <span>
                                {loadingMoreFeed ? copy.refreshingVideos : copy.loadMoreVideos}
                              </span>
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : activeTab === 'shorts' ? (
            <ShortsPlayerView
              lang={lang}
              shorts={shorts}
              initialVideoId={initialShortId}
              userKey={clientUserKey}
              authorName={authorDisplayName}
              interactions={interactions}
              subscriptions={subscriptions}
              watchLater={watchLater}
              onRate={handleRateVideo}
              onToggleSubscribe={handleToggleSubscribe}
              onToggleWatchLater={(v) => void handleToggleWatchLater(v)}
              onShare={handleShareVideo}
              onNotify={notify}
            />
          ) : activeTab === 'subscriptions' ? (
            <SubscriptionsView
              lang={lang}
              subscriptions={subscriptions}
              watchLater={watchLater}
              onUnsubscribe={handleUnsubscribeFromList}
              onWatchVideo={handleWatchVideo}
              onToggleWatchLater={(v) => void handleToggleWatchLater(v)}
              onOpenPlaylistModal={(v) => setPlaylistModalVideo(v)}
              onShare={handleShareVideo}
              onQuotaEvent={recordQuotaLogIfSignedIn}
            />
          ) : activeTab === 'playlists' ? (
            <PlaylistsView
              lang={lang}
              uid={firebaseUser?.uid ?? null}
              userKey={clientUserKey}
              canUseGoogleAuth={allowGooglePopup}
              playlists={playlists}
              onSignIn={() => void handleSignIn()}
              onOpenLocalProfile={() => openLocalProfileModal(false)}
              onRefreshLocalState={refreshLocalState}
              onWatchVideo={handleWatchVideo}
              onNotify={notify}
            />
          ) : (
            <LibraryView
              lang={lang}
              darkMode={darkMode}
              autoPlay={autoPlay}
              firebaseUser={firebaseUser}
              userProfile={userProfile}
              localProfile={localProfile}
              canUseGoogleAuth={allowGooglePopup}
              signingIn={signingIn}
              watchHistory={watchHistory}
              watchLater={watchLater}
              interactions={interactions}
              knownVideos={[...videos, ...shorts]}
              onSignIn={() => void handleSignIn()}
              onSignOut={() => void handleSignOut()}
              onOpenLocalProfile={() => openLocalProfileModal(false)}
              onWatchVideo={handleWatchVideo}
              onRemoveHistoryItem={(id) => void handleRemoveHistoryItem(id)}
              onClearHistory={() => void handleClearHistory()}
              onRemoveWatchLater={(id) => void handleRemoveWatchLaterById(id)}
              onToggleAutoPlay={handleToggleAutoPlay}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onToggleLanguage={handleToggleLanguage}
              onNotify={notify}
            />
          ))}
        </main>
      </div>

      {/* Authentic 5-Tab Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Primary mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#0F0F0F]/95 backdrop-blur-md border-t border-[#E5E5E5] dark:border-[#272727] pb-safe"
      >
        <div className="grid grid-cols-5 h-14">
          {navItems.map((item) => {
            const active = activeTab === item.id && !isFullWatchPage;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavSelect(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 transition-colors cursor-pointer ${
                  active
                    ? 'text-[#0F0F0F] dark:text-white font-semibold'
                    : 'text-[#606060] dark:text-[#AAAAAA]'
                }`}
              >
                <span className={active ? 'text-[#FF0000]' : ''}>{item.icon}</span>
                <span className="text-[10px] leading-tight truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Shared "Save to Playlist" Modal (accessible from VideoCard 3-dot menu & Watch Page) */}
      {playlistModalVideo && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#212121] border border-[#E5E5E5] dark:border-[#3F3F3F] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                {copy.addToPlaylistTitle}
              </h3>
              <button
                type="button"
                onClick={() => setPlaylistModalVideo(null)}
                aria-label="Close"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#606060] dark:text-[#AAAAAA] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {playlists.length > 0 && (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    disabled={savingToPlaylist}
                    onClick={() => void handleSaveToExistingPlaylist(pl.id)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] flex items-center justify-between gap-2 text-left text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <ListVideo className="w-4 h-4 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                      <span className="truncate">{pl.title}</span>
                    </span>
                    <span className="text-xs text-[#606060] dark:text-[#AAAAAA] tabular-nums shrink-0">
                      {pl.videoCount}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => void handleQuickCreateAndSave(e)}
              className="pt-3 border-t border-[#E5E5E5] dark:border-[#3F3F3F] space-y-2.5"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[#606060] dark:text-[#AAAAAA]">
                <FolderPlus className="w-4 h-4" />
                <span>{copy.createPlaylist}</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={120}
                  value={quickPlaylistTitle}
                  onChange={(e) => setQuickPlaylistTitle(e.target.value)}
                  placeholder={copy.quickNewPlaylist}
                  className="flex-1 min-h-[40px] px-3.5 rounded-full bg-[#F2F2F2] dark:bg-[#0F0F0F] border border-[#D9D9D9] dark:border-[#3F3F3F] text-sm text-[#0F0F0F] dark:text-[#F1F1F1] outline-none focus:border-[#FF0000]"
                />
                <button
                  type="submit"
                  disabled={savingToPlaylist || !quickPlaylistTitle.trim()}
                  className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#FF0000] text-white disabled:opacity-40 cursor-pointer shrink-0"
                  aria-label={copy.createPlaylist}
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Built-in Instant Local Profile Modal (Android APK / WebView & Popup Fallback) */}
      <LocalProfileModal
        open={localProfileModalOpen}
        lang={lang}
        existingProfile={localProfile}
        fallbackNotice={localProfileFallbackNotice}
        onSave={handleSaveLocalProfile}
        onClose={() => {
          setLocalProfileModalOpen(false);
          setLocalProfileFallbackNotice(false);
        }}
      />

      {/* Offline Banner & IndexedDB Offline Actions Queue Sync Indicator */}
      <OfflineIndicator
        lang={lang}
        onSyncComplete={(syncedCount) => {
          void refreshLocalState();
          notify(`${copy.offlineSyncedToast} (${syncedCount})`, 'success');
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-18 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium shadow-xl whitespace-nowrap ${
            toast.tone === 'error'
              ? 'bg-[#CC0000] text-white'
              : 'bg-[#212121] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
