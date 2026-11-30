import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Clock,
  Globe,
  History,
  KeyRound,
  LogOut,
  Moon,
  PlayCircle,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { adminClearCache, adminToggleCircuitBreaker, fetchAdminStatus } from '../lib/api.ts';
import { ADMIN_BOOTSTRAP_EMAIL } from '../lib/firebase.ts';
import { adminSetUserRole, subscribeAllUsersForAdmin } from '../lib/firestore.ts';
import { t } from '../lib/i18n.ts';
import type {
  AdminStatusResponse,
  Language,
  UserProfile,
  VideoInteractionRecord,
  WatchHistoryRecord,
  WatchLaterRecord,
  YouTubeVideo,
} from '../types.ts';
import type { LocalProfile } from '../lib/localProfile.ts';
import { DownloadApkButton } from './DownloadApkButton.tsx';
import { GoogleSignInButton } from './GoogleSignInButton.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { VideoThumbnail } from './VideoThumbnail.tsx';

interface LibraryViewProps {
  lang: Language;
  darkMode: boolean;
  autoPlay: boolean;
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  localProfile: LocalProfile | null;
  canUseGoogleAuth: boolean;
  signingIn: boolean;
  watchHistory: WatchHistoryRecord[];
  watchLater: WatchLaterRecord[];
  interactions: Record<string, VideoInteractionRecord>;
  knownVideos: YouTubeVideo[];
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenLocalProfile: () => void;
  onWatchVideo: (video: YouTubeVideo) => void;
  onRemoveHistoryItem: (videoId: string) => void;
  onClearHistory: () => void;
  onRemoveWatchLater: (videoId: string) => void;
  onToggleAutoPlay: () => void;
  onToggleDarkMode: () => void;
  onToggleLanguage: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  lang,
  darkMode,
  autoPlay,
  firebaseUser,
  userProfile,
  localProfile,
  canUseGoogleAuth,
  signingIn,
  watchHistory,
  watchLater,
  interactions,
  knownVideos,
  onSignIn,
  onSignOut,
  onOpenLocalProfile,
  onWatchVideo,
  onRemoveHistoryItem,
  onClearHistory,
  onRemoveWatchLater,
  onToggleAutoPlay,
  onToggleDarkMode,
  onToggleLanguage,
  onNotify,
}) => {
  const copy = t(lang);

  const isVerifiedAdmin = Boolean(
    firebaseUser &&
      (userProfile?.role === 'admin' ||
        firebaseUser.email?.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase())
  );

  const [adminStatus, setAdminStatus] = useState<AdminStatusResponse | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminActionBusy, setAdminActionBusy] = useState(false);
  const [managedUsers, setManagedUsers] = useState<UserProfile[]>([]);
  const [updatingUserUid, setUpdatingUserUid] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseUser || !isVerifiedAdmin) {
      setAdminStatus(null);
      setManagedUsers([]);
      return;
    }

    let cancelled = false;
    setAdminLoading(true);
    firebaseUser
      .getIdToken()
      .then((token) => fetchAdminStatus(token))
      .then((status) => {
        if (!cancelled) setAdminStatus(status);
      })
      .catch(() => {
        if (!cancelled) setAdminStatus(null);
      })
      .finally(() => {
        if (!cancelled) setAdminLoading(false);
      });

    const unsubUsers = subscribeAllUsersForAdmin(
      (users) => {
        if (!cancelled) setManagedUsers(users);
      },
      () => {
        if (!cancelled) setManagedUsers([]);
      }
    );

    return () => {
      cancelled = true;
      unsubUsers();
    };
  }, [firebaseUser, isVerifiedAdmin]);

  const handleAdminClearCache = async () => {
    if (!firebaseUser || adminActionBusy) return;
    setAdminActionBusy(true);
    try {
      const token = await firebaseUser.getIdToken();
      const updated = await adminClearCache(token);
      if (updated) {
        setAdminStatus(updated);
        onNotify?.(copy.adminCacheClearedToast, 'success');
      }
    } finally {
      setAdminActionBusy(false);
    }
  };

  const handleAdminToggleCircuitBreaker = async () => {
    if (!firebaseUser || !adminStatus || adminActionBusy) return;
    setAdminActionBusy(true);
    try {
      const token = await firebaseUser.getIdToken();
      const updated = await adminToggleCircuitBreaker(
        token,
        !adminStatus.quota.manualCircuitBreaker
      );
      if (updated) {
        setAdminStatus(updated);
      }
    } finally {
      setAdminActionBusy(false);
    }
  };

  const handleToggleUserRole = async (target: UserProfile) => {
    if (updatingUserUid || target.email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) return;
    const nextRole = target.role === 'admin' ? 'user' : 'admin';
    setUpdatingUserUid(target.uid);
    try {
      await adminSetUserRole(target.uid, nextRole);
      onNotify?.(copy.adminRoleUpdatedToast, 'success');
    } catch {
      onNotify?.(lang === 'km' ? 'មិនអាចប្តូរតួនាទីបានទេ' : 'Unable to update role', 'error');
    } finally {
      setUpdatingUserUid(null);
    }
  };

  // Build Liked Videos list from persisted interactions, enriched with known metadata
  const likedRecords = Object.values(interactions).filter((item) => item.rating === 'like');
  const likedVideos: YouTubeVideo[] = likedRecords.map((rec) => {
    const matched = knownVideos.find((v) => v.id === rec.videoId);
    if (matched) return matched;
    const matchedHistory = watchHistory.find((h) => h.videoId === rec.videoId);
    const matchedWL = watchLater.find((w) => w.videoId === rec.videoId);
    return {
      id: rec.videoId,
      title: rec.videoTitle || matchedHistory?.title || matchedWL?.title || 'YouTube Video',
      titleKm: rec.videoTitle || matchedHistory?.title || matchedWL?.title || 'YouTube Video',
      description: '',
      descriptionKm: '',
      channelId: rec.channelId || matchedHistory?.channelId || 'UC_unknown',
      channelTitle: matchedHistory?.channelTitle || matchedWL?.channelTitle || 'YouTube',
      channelAvatarUrl: `https://i.ytimg.com/vi/${rec.videoId}/default.jpg`,
      uploadsPlaylistId: rec.channelId?.startsWith('UC')
        ? `UU${rec.channelId.slice(2)}`
        : rec.channelId || '',
      subscriberCount: '',
      thumbnailUrl:
        matchedHistory?.thumbnailUrl ||
        matchedWL?.thumbnailUrl ||
        `https://i.ytimg.com/vi/${rec.videoId}/hqdefault.jpg`,
      publishedAt: new Date().toISOString(),
      duration: matchedHistory?.duration || matchedWL?.duration || '',
      viewCount: 0,
      likeCount: 1,
      category: 'music',
      madeForKids: false,
      tags: [],
    };
  });

  const toPlayableVideo = (item: {
    videoId: string;
    title: string;
    channelId: string;
    channelTitle: string;
    thumbnailUrl: string;
    duration: string;
    timestamp: string;
  }): YouTubeVideo => {
    const matched = knownVideos.find((v) => v.id === item.videoId);
    if (matched) return matched;
    return {
      id: item.videoId,
      title: item.title,
      titleKm: item.title,
      description: '',
      descriptionKm: '',
      channelId: item.channelId,
      channelTitle: item.channelTitle,
      channelAvatarUrl: item.thumbnailUrl,
      uploadsPlaylistId: item.channelId.startsWith('UC')
        ? `UU${item.channelId.slice(2)}`
        : item.channelId,
      subscriberCount: '',
      thumbnailUrl: item.thumbnailUrl,
      publishedAt: item.timestamp,
      duration: item.duration,
      viewCount: 0,
      likeCount: 0,
      category: 'music',
      madeForKids: false,
      tags: [],
    };
  };

  const displayName =
    userProfile?.displayName ||
    firebaseUser?.displayName ||
    localProfile?.displayName ||
    copy.youProfileName;
  const avatarBg = localProfile?.avatarColor || '#FF0000';
  const avatarText = localProfile?.avatarBadge || displayName.slice(0, 1).toUpperCase();

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 pb-10 space-y-7">
      {/* Profile & Account Header */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E5E5E5] dark:border-[#272727]">
        <div className="flex items-center gap-4 min-w-0">
          <div
            style={!firebaseUser?.photoURL ? { backgroundColor: avatarBg } : undefined}
            className="w-16 h-16 rounded-full text-white flex items-center justify-center text-xl font-extrabold overflow-hidden shrink-0"
          >
            {firebaseUser?.photoURL ? (
              <img
                src={firebaseUser.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              avatarText
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                {displayName}
              </h1>
              {isVerifiedAdmin && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FF0000]/15 text-[#FF0000] text-xs font-bold shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{copy.roleAdmin}</span>
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA] truncate">
              {firebaseUser?.email ||
                (localProfile ? copy.localProfileActiveSubtitle : copy.youSubtitle)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {firebaseUser ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>{copy.signOut}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onOpenLocalProfile}
                className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-full bg-[#FF0000] hover:bg-[#CC0000] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{localProfile ? copy.localProfileEdit : copy.localProfileBtn}</span>
              </button>
              {canUseGoogleAuth && (
                <GoogleSignInButton
                  label={copy.signInGoogle}
                  loading={signingIn}
                  onClick={onSignIn}
                />
              )}
            </>
          )}
        </div>
      </section>

      {/* Watch History Horizontal Carousel */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            <h2 className="text-base sm:text-lg font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
              {copy.watchHistoryTitle}
            </h2>
          </div>
          {watchHistory.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{copy.clearHistory}</span>
            </button>
          )}
        </div>

        {watchHistory.length === 0 ? (
          <p className="rounded-xl bg-[#F2F2F2] dark:bg-[#181818] px-4 py-6 text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA]">
            {copy.emptyHistory}
          </p>
        ) : (
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {watchHistory.map((item) => (
              <div key={item.id} className="relative w-44 sm:w-52 shrink-0 group">
                <button
                  type="button"
                  onClick={() =>
                    onWatchVideo(
                      toPlayableVideo({
                        videoId: item.videoId,
                        title: item.title,
                        channelId: item.channelId,
                        channelTitle: item.channelTitle,
                        thumbnailUrl: item.thumbnailUrl,
                        duration: item.duration,
                        timestamp: item.watchedAt,
                      })
                    )
                  }
                  className="w-full text-left cursor-pointer"
                >
                  <VideoThumbnail
                    src={item.thumbnailUrl}
                    alt={item.title}
                    duration={item.duration}
                    className="w-full aspect-video rounded-xl"
                  />
                  <p className="mt-2 text-xs sm:text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] line-clamp-2 leading-snug">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                    {item.channelTitle}
                  </p>
                </button>
                <button
                  type="button"
                  aria-label="Remove"
                  onClick={() => onRemoveHistoryItem(item.videoId)}
                  className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/75 text-white flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Watch Later Horizontal Carousel */}
      <section className="space-y-3">
        <div className="flex items-center gap-2.5">
          <Clock className="w-5 h-5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
          <h2 className="text-base sm:text-lg font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
            {copy.watchLaterTitle}
          </h2>
          <span className="text-xs text-[#606060] dark:text-[#AAAAAA] tabular-nums">
            {watchLater.length}
          </span>
        </div>

        {watchLater.length === 0 ? (
          <p className="rounded-xl bg-[#F2F2F2] dark:bg-[#181818] px-4 py-6 text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA]">
            {copy.emptyWatchLater}
          </p>
        ) : (
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {watchLater.map((item) => (
              <div key={item.id} className="relative w-44 sm:w-52 shrink-0 group">
                <button
                  type="button"
                  onClick={() =>
                    onWatchVideo(
                      toPlayableVideo({
                        videoId: item.videoId,
                        title: item.title,
                        channelId: item.channelId,
                        channelTitle: item.channelTitle,
                        thumbnailUrl: item.thumbnailUrl,
                        duration: item.duration,
                        timestamp: item.addedAt,
                      })
                    )
                  }
                  className="w-full text-left cursor-pointer"
                >
                  <VideoThumbnail
                    src={item.thumbnailUrl}
                    alt={item.title}
                    duration={item.duration}
                    className="w-full aspect-video rounded-xl"
                  />
                  <p className="mt-2 text-xs sm:text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] line-clamp-2 leading-snug">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                    {item.channelTitle}
                  </p>
                </button>
                <button
                  type="button"
                  aria-label={copy.removeWatchLater}
                  onClick={() => onRemoveWatchLater(item.videoId)}
                  className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/75 text-white flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Liked Videos Horizontal Carousel */}
      <section className="space-y-3">
        <div className="flex items-center gap-2.5">
          <ThumbsUp className="w-5 h-5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
          <h2 className="text-base sm:text-lg font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
            {copy.likedVideosTitle}
          </h2>
          <span className="text-xs text-[#606060] dark:text-[#AAAAAA] tabular-nums">
            {likedVideos.length}
          </span>
        </div>

        {likedVideos.length === 0 ? (
          <p className="rounded-xl bg-[#F2F2F2] dark:bg-[#181818] px-4 py-6 text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA]">
            {copy.emptyLikedVideos}
          </p>
        ) : (
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {likedVideos.map((video) => (
              <button
                key={video.id}
                type="button"
                onClick={() => onWatchVideo(video)}
                className="w-44 sm:w-52 shrink-0 text-left group cursor-pointer"
              >
                <VideoThumbnail
                  src={video.thumbnailUrl}
                  alt={lang === 'km' && video.titleKm ? video.titleKm : video.title}
                  duration={video.duration}
                  className="w-full aspect-video rounded-xl"
                />
                <p className="mt-2 text-xs sm:text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] line-clamp-2 leading-snug">
                  {lang === 'km' && video.titleKm ? video.titleKm : video.title}
                </p>
                <p className="mt-0.5 text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                  {video.channelTitle}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* App Settings & Install PWA / Download Android APK */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
        {/* App Settings */}
        <section className="rounded-2xl bg-[#F2F2F2] dark:bg-[#181818] border border-[#E5E5E5] dark:border-[#272727] p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            <h2 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
              {copy.settingsTitle}
            </h2>
          </div>

          <div className="divide-y divide-[#E5E5E5] dark:divide-[#272727]">
            {/* Auto-Play Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={autoPlay}
              onClick={onToggleAutoPlay}
              className="w-full min-h-[48px] py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <span className="inline-flex items-center gap-3 text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1]">
                <PlayCircle className="w-4 h-4 text-[#606060] dark:text-[#AAAAAA]" />
                <span>{copy.autoPlay}</span>
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                  {autoPlay ? copy.autoPlayOn : copy.autoPlayOff}
                </span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    autoPlay ? 'bg-[#FF0000]' : 'bg-[#CCCCCC] dark:bg-[#3F3F3F]'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                      autoPlay ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </span>
              </span>
            </button>

            {/* Dark Mode Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={darkMode}
              onClick={onToggleDarkMode}
              className="w-full min-h-[48px] py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <span className="inline-flex items-center gap-3 text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1]">
                {darkMode ? (
                  <Moon className="w-4 h-4 text-[#AAAAAA]" />
                ) : (
                  <Sun className="w-4 h-4 text-[#606060]" />
                )}
                <span>{copy.darkModeLabel}</span>
              </span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  darkMode ? 'bg-[#FF0000]' : 'bg-[#CCCCCC] dark:bg-[#3F3F3F]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    darkMode ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            {/* Language Toggle */}
            <button
              type="button"
              onClick={onToggleLanguage}
              className="w-full min-h-[48px] py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <span className="inline-flex items-center gap-3 text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1]">
                <Globe className="w-4 h-4 text-[#606060] dark:text-[#AAAAAA]" />
                <span>{copy.languageLabel}</span>
              </span>
              <span className="px-3 py-1 rounded-full bg-white dark:bg-[#272727] text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                {lang === 'km' ? 'ភាសាខ្មែរ (KM)' : 'English (EN)'}
              </span>
            </button>
          </div>
        </section>

        {/* Install PWA & Download Android APK */}
        <section className="rounded-2xl bg-[#F2F2F2] dark:bg-[#181818] border border-[#E5E5E5] dark:border-[#272727] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <Smartphone className="w-5 h-5 text-[#FF0000]" />
              <h2 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                {copy.installAndDownloadTitle}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
              {lang === 'km'
                ? 'ដំឡើង CamTube ជាកម្មវិធីលើទូរស័ព្ទ iOS / Android (PWA) ឬទាញយកឯកសារ Android APK ចុងក្រោយពី GitHub Releases។'
                : 'Install CamTube directly on Android, iOS, or Desktop as a PWA, or download the latest Android APK built by GitHub Actions.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <DownloadApkButton lang={lang} variant="primary" showConfigureAction />
            <PWAInstallButton lang={lang} alwaysShowGuide />
          </div>
        </section>
      </div>

      {/* Admin API Settings (Strictly visible ONLY when signed in as verified ADMIN_EMAIL) */}
      {isVerifiedAdmin && (
        <section className="rounded-2xl bg-[#F2F2F2] dark:bg-[#181818] border border-[#E5E5E5] dark:border-[#272727] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-[#FF0000] shrink-0" />
              <h2 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                {copy.adminPanelTitle}
              </h2>
            </div>
            <span className="text-xs font-medium text-[#606060] dark:text-[#AAAAAA] break-all">
              {copy.adminEmailLabel}:{' '}
              <strong className="text-[#0F0F0F] dark:text-[#F1F1F1]">
                {adminStatus?.adminEmail || ADMIN_BOOTSTRAP_EMAIL}
              </strong>
            </span>
          </div>

          <div className="space-y-4 pt-1">
            {/* Global YouTube API Key Status (Server-side Secret Only) */}
            <div className="rounded-xl bg-white dark:bg-[#0F0F0F] border border-[#E5E5E5] dark:border-[#272727] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  <KeyRound className="w-4 h-4 text-[#FF0000]" />
                  <span>{copy.adminApiStatusLabel}</span>
                </span>
                {adminLoading ? (
                  <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">...</span>
                ) : (
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                      adminStatus?.youtubeApiKeyConfigured
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {adminStatus?.youtubeApiKeyConfigured
                      ? copy.adminApiActive
                      : copy.adminApiFallback}
                  </span>
                )}
              </div>

              <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                {copy.adminApiSetupHint}
              </p>

              {adminStatus && (
                <>
                  {/* Daily Quota Usage Bars */}
                  <div className="pt-2 border-t border-[#E5E5E5] dark:border-[#272727] space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#606060] dark:text-[#AAAAAA]">
                      <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                        {copy.quotaUsageLabel} ({adminStatus.quota.quotaDatePt})
                      </span>
                      <span>{adminStatus.quota.resetTimeCambodia}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {adminStatus.quota.buckets.map((bucket) => (
                        <div
                          key={bucket.bucket}
                          className="rounded-lg bg-[#F2F2F2] dark:bg-[#181818] px-3 py-2 space-y-1"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                              {lang === 'km' ? bucket.labelKm : bucket.labelEn}
                            </span>
                            <span className="text-[#606060] dark:text-[#AAAAAA] tabular-nums shrink-0 ml-2">
                              {bucket.used}/{bucket.limit}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#E0E0E0] dark:bg-[#303030] overflow-hidden">
                            <div
                              style={{ width: `${Math.min(100, bucket.percent)}%` }}
                              className={`h-full rounded-full transition-all ${
                                bucket.circuitBreakerTripped ? 'bg-[#FF0000]' : 'bg-emerald-500'
                              }`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#E5E5E5] dark:border-[#272727] flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      role="switch"
                      disabled={adminActionBusy}
                      aria-checked={adminStatus.quota.manualCircuitBreaker}
                      onClick={() => void handleAdminToggleCircuitBreaker()}
                      className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer disabled:opacity-50"
                    >
                      <span
                        aria-hidden="true"
                        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                          adminStatus.quota.manualCircuitBreaker
                            ? 'bg-[#FF0000]'
                            : 'bg-[#CCCCCC] dark:bg-[#3F3F3F]'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                            adminStatus.quota.manualCircuitBreaker
                              ? 'translate-x-4.5'
                              : 'translate-x-1'
                          }`}
                        />
                      </span>
                      <span>{copy.adminCircuitBreakerLabel}</span>
                    </button>

                    <div className="flex items-center gap-3">
                      <span className="text-xs text-[#606060] dark:text-[#AAAAAA] tabular-nums">
                        {copy.adminCacheEntries}: {adminStatus.quota.cacheStats.activeKeys}
                      </span>
                      <button
                        type="button"
                        disabled={adminActionBusy}
                        onClick={() => void handleAdminClearCache()}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${adminActionBusy ? 'animate-spin' : ''}`} />
                        <span>{copy.adminClearCacheBtn}</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Registered Firestore Users & Role Management */}
            {managedUsers.length > 0 && (
              <div className="rounded-xl bg-white dark:bg-[#0F0F0F] border border-[#E5E5E5] dark:border-[#272727] p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#606060] dark:text-[#AAAAAA]" />
                  <h3 className="text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                    {copy.adminUsersTitle} ({managedUsers.length})
                  </h3>
                </div>
                <div className="divide-y divide-[#E5E5E5] dark:divide-[#272727] max-h-60 overflow-y-auto">
                  {managedUsers.map((u) => {
                    const isPrimaryAdmin =
                      u.email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
                    return (
                      <div
                        key={u.uid}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                            {u.displayName || u.email}
                          </p>
                          <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                            {u.email}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              u.role === 'admin'
                                ? 'bg-[#FF0000]/15 text-[#FF0000]'
                                : 'bg-[#F2F2F2] dark:bg-[#272727] text-[#606060] dark:text-[#AAAAAA]'
                            }`}
                          >
                            {u.role === 'admin' ? copy.roleAdmin : copy.roleUser}
                          </span>
                          {!isPrimaryAdmin && (
                            <button
                              type="button"
                              disabled={updatingUserUid === u.uid}
                              onClick={() => void handleToggleUserRole(u)}
                              className="px-2.5 py-1 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer disabled:opacity-50"
                            >
                              {u.role === 'admin' ? copy.adminDemoteBtn : copy.adminPromoteBtn}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
