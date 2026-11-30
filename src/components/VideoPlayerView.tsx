import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  Clock,
  ListPlus,
  PictureInPicture2,
  Send,
  Share2,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import {
  deleteVideoComment,
  fetchChannelUploads,
  fetchVideoComments,
  postVideoComment,
} from '../lib/api.ts';
import { CATEGORY_LABELS, formatCompactNumber, formatTimeAgo, t } from '../lib/i18n.ts';
import type {
  Language,
  RatingState,
  ServerQuotaLog,
  VideoCommentRecord,
  YouTubeVideo,
} from '../types.ts';
import { Miniplayer } from './Miniplayer.tsx';
import { VideoThumbnail } from './VideoThumbnail.tsx';

interface VideoPlayerViewProps {
  lang: Language;
  video: YouTubeVideo;
  isMiniplayer: boolean;
  userKey: string;
  authorName: string;
  currentRating: RatingState;
  isSubscribed: boolean;
  isInWatchLater: boolean;
  recommendedVideos: YouTubeVideo[];
  autoPlay: boolean;
  onToggleAutoPlay: () => void;
  onBack: () => void;
  onExpandFromMiniplayer: () => void;
  onCloseMiniplayer: () => void;
  onSelectVideo: (video: YouTubeVideo) => void;
  onRate: (video: YouTubeVideo, nextRating: RatingState) => Promise<void>;
  onToggleSubscribe: (video: YouTubeVideo) => Promise<void>;
  onToggleWatchLater: (video: YouTubeVideo) => void;
  onOpenPlaylistModal: (video: YouTubeVideo) => void;
  onShare: (video: YouTubeVideo) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onQuotaEvent?: (log?: ServerQuotaLog) => void;
}

export const VideoPlayerView: React.FC<VideoPlayerViewProps> = ({
  lang,
  video,
  isMiniplayer,
  userKey,
  authorName,
  currentRating,
  isSubscribed,
  isInWatchLater,
  recommendedVideos,
  autoPlay,
  onToggleAutoPlay,
  onBack,
  onExpandFromMiniplayer,
  onCloseMiniplayer,
  onSelectVideo,
  onRate,
  onToggleSubscribe,
  onToggleWatchLater,
  onOpenPlaylistModal,
  onShare,
  onNotify,
  onQuotaEvent,
}) => {
  const copy = t(lang);
  const [channelVideos, setChannelVideos] = useState<YouTubeVideo[]>([]);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [subBusy, setSubBusy] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Interactive Comments State (SQLite-backed)
  const [comments, setComments] = useState<VideoCommentRecord[]>([]);
  const [loadingComments, setLoadingComments] = useState(true);
  const [commentInput, setCommentInput] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  // Snapshot auto-play preference per selected video so toggling doesn't restart mid-watch
  const [playerAutoPlay, setPlayerAutoPlay] = useState<{ videoId: string; enabled: boolean }>(() => ({
    videoId: video.id,
    enabled: autoPlay,
  }));

  useEffect(() => {
    setPlayerAutoPlay({ videoId: video.id, enabled: autoPlay });
    setDescriptionExpanded(false);
    setAvatarFailed(false);
  }, [video.id]);

  // Fetch channel uploads for Up Next enrichment
  useEffect(() => {
    let active = true;
    fetchChannelUploads(video.channelId)
      .then((res) => {
        if (!active) return;
        setChannelVideos(res.items.filter((v) => v.id !== video.id));
        onQuotaEvent?.(res.quotaLog);
      })
      .catch(() => {
        if (active) setChannelVideos([]);
      });
    return () => {
      active = false;
    };
  }, [video.channelId, video.id]);

  // Load persisted SQLite comments for this video
  useEffect(() => {
    let active = true;
    setLoadingComments(true);
    fetchVideoComments(video.id)
      .then((list) => {
        if (active) setComments(list);
      })
      .catch(() => {
        if (active) setComments([]);
      })
      .finally(() => {
        if (active) setLoadingComments(false);
      });
    return () => {
      active = false;
    };
  }, [video.id]);

  const shouldAutoPlayNow =
    playerAutoPlay.videoId === video.id ? playerAutoPlay.enabled : autoPlay;
  const embedParams = new URLSearchParams({
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
    autoplay: shouldAutoPlayNow ? '1' : '0',
  });
  const embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(
    video.id
  )}?${embedParams.toString()}`;

  const displayTitle = lang === 'km' && video.titleKm ? video.titleKm : video.title;
  const displayDesc = lang === 'km' && video.descriptionKm ? video.descriptionKm : video.description;
  const likeDisplayCount = video.likeCount + (currentRating === 'like' ? 1 : 0);

  // Build deduplicated "Up Next" list combining channel uploads + general recommendations
  const upNextList: YouTubeVideo[] = [];
  const seenIds = new Set<string>([video.id]);
  for (const v of [...channelVideos, ...recommendedVideos]) {
    if (!seenIds.has(v.id)) {
      seenIds.add(v.id);
      upNextList.push(v);
    }
    if (upNextList.length >= 16) break;
  }

  const handleRateClick = async (target: RatingState) => {
    if (ratingBusy) return;
    setRatingBusy(true);
    try {
      const next: RatingState = currentRating === target ? 'none' : target;
      await onRate(video, next);
    } finally {
      setRatingBusy(false);
    }
  };

  const handleSubClick = async () => {
    if (subBusy) return;
    setSubBusy(true);
    try {
      await onToggleSubscribe(video);
    } finally {
      setSubBusy(false);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentInput.trim();
    if (!trimmed) return;
    setPostingComment(true);
    try {
      const updated = await postVideoComment(userKey, video.id, authorName, trimmed);
      setComments(updated);
      setCommentInput('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to post comment', 'error');
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      const updated = await deleteVideoComment(userKey, commentId);
      setComments(updated);
      onNotify(copy.toastDeleted, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete comment', 'error');
    }
  };

  return (
    <div className={isMiniplayer ? 'contents' : 'w-full max-w-[1440px] mx-auto pb-8'}>
      {/* Desktop Back & Miniplayer Bar */}
      <div
        className={
          isMiniplayer ? 'hidden' : 'hidden lg:flex items-center justify-between px-6 pt-4 pb-2'
        }
      >
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[38px] px-3 rounded-full text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{copy.backToExplore}</span>
        </button>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[38px] px-3.5 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
        >
          <PictureInPicture2 className="w-4 h-4" />
          <span>{copy.minimizeToMiniplayer}</span>
        </button>
      </div>

      <div
        className={
          isMiniplayer
            ? 'contents'
            : 'grid grid-cols-1 lg:grid-cols-12 lg:gap-6 lg:px-6 items-start'
        }
      >
        {/* Primary Watch Column */}
        <div className={isMiniplayer ? 'contents' : 'lg:col-span-8'}>
          {/* Persistent 16:9 Player / Draggable Floating Miniplayer */}
          <Miniplayer
            lang={lang}
            video={video}
            isMiniplayer={isMiniplayer}
            onExpand={onExpandFromMiniplayer}
            onClose={onCloseMiniplayer}
          >
            <iframe
              key={`${video.id}-${shouldAutoPlayNow ? 'auto' : 'manual'}`}
              src={embedUrl}
              title={displayTitle}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              className="w-full h-full border-0"
            />
          </Miniplayer>

          {/* Video Details, Channel Bar, Action Pills, Description & Comments */}
          <div className={isMiniplayer ? 'hidden' : 'px-3.5 sm:px-5 lg:px-0 pt-3.5 space-y-4'}>
            {/* Mobile Back + Minimize + Title (Tap to expand description) */}
            <div>
              <div className="lg:hidden flex items-center justify-between gap-2 mb-2">
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex items-center gap-1.5 min-h-[36px] text-xs font-medium text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{copy.backToExplore}</span>
                </button>
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full bg-[#F2F2F2] dark:bg-[#272727] text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer"
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                  <span>{copy.minimizeToMiniplayer}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setDescriptionExpanded((prev) => !prev)}
                className="w-full text-left group cursor-pointer"
              >
                <h1 className="text-lg sm:text-xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] leading-snug">
                  {displayTitle}
                </h1>
                <p className="mt-1 text-xs text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1.5 flex-wrap">
                  {video.viewCount > 0 && (
                    <span className="tabular-nums">
                      {formatCompactNumber(video.viewCount)} {copy.views}
                    </span>
                  )}
                  {video.viewCount > 0 && <span>•</span>}
                  <span>{formatTimeAgo(video.publishedAt, lang)}</span>
                  <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] ml-1">
                    {descriptionExpanded ? copy.showLess : copy.showMore}
                  </span>
                </p>
              </button>
            </div>

            {/* Channel Bar with Pill Subscribe / Subscribed + Bell */}
            <div className="flex items-center justify-between gap-3 py-1">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full overflow-hidden bg-[#E5E5E5] dark:bg-[#272727] shrink-0 flex items-center justify-center text-sm font-bold">
                  {video.channelAvatarUrl && !avatarFailed ? (
                    <img
                      src={video.channelAvatarUrl}
                      alt={video.channelTitle}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    video.channelTitle.slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm sm:text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                    {video.channelTitle}
                  </p>
                  {video.subscriberCount && (
                    <p className="text-xs text-[#606060] dark:text-[#AAAAAA] truncate">
                      {video.subscriberCount}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={subBusy}
                onClick={() => void handleSubClick()}
                className={`inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSubscribed
                    ? 'bg-[#F2F2F2] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F]'
                    : 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F] hover:opacity-90'
                }`}
              >
                {isSubscribed && <Bell className="w-4 h-4 shrink-0" />}
                <span>{isSubscribed ? copy.subscribed : copy.subscribe}</span>
              </button>
            </div>

            {/* Horizontal Scrollable YouTube Action Pills */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {/* Unified Like / Dislike Pill */}
              <div className="inline-flex items-center rounded-full bg-[#F2F2F2] dark:bg-[#272727] overflow-hidden shrink-0">
                <button
                  type="button"
                  disabled={ratingBusy}
                  onClick={() => void handleRateClick('like')}
                  className={`inline-flex items-center gap-1.5 min-h-[38px] pl-3.5 pr-3 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    currentRating === 'like'
                      ? 'text-[#FF0000] dark:text-[#FF4E45]'
                      : 'text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F]'
                  }`}
                >
                  <ThumbsUp
                    className={`w-4 h-4 shrink-0 ${currentRating === 'like' ? 'fill-current' : ''}`}
                  />
                  <span className="tabular-nums">
                    {likeDisplayCount > 0 ? formatCompactNumber(likeDisplayCount) : copy.like}
                  </span>
                </button>
                <span className="w-px h-5 bg-[#D9D9D9] dark:bg-[#3F3F3F]" aria-hidden="true" />
                <button
                  type="button"
                  disabled={ratingBusy}
                  onClick={() => void handleRateClick('dislike')}
                  aria-label={copy.dislike}
                  className={`inline-flex items-center justify-center min-h-[38px] px-3.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    currentRating === 'dislike'
                      ? 'text-[#FF0000] dark:text-[#FF4E45]'
                      : 'text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F]'
                  }`}
                >
                  <ThumbsDown
                    className={`w-4 h-4 shrink-0 ${
                      currentRating === 'dislike' ? 'fill-current' : ''
                    }`}
                  />
                </button>
              </div>

              {/* Share Pill */}
              <button
                type="button"
                onClick={() => onShare(video)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-xs sm:text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>{copy.share}</span>
              </button>

              {/* Save to Playlist Pill */}
              <button
                type="button"
                onClick={() => onOpenPlaylistModal(video)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-xs sm:text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ListPlus className="w-4 h-4 shrink-0" />
                <span>{copy.saveToPlaylist}</span>
              </button>

              {/* Watch Later Pill */}
              <button
                type="button"
                onClick={() => onToggleWatchLater(video)}
                className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isInWatchLater
                    ? 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F]'
                    : 'bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-[#0F0F0F] dark:text-[#F1F1F1]'
                }`}
              >
                {isInWatchLater ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : (
                  <Clock className="w-4 h-4 shrink-0" />
                )}
                <span>{isInWatchLater ? copy.savedWatchLater : copy.watchLater}</span>
              </button>

              {/* Auto-Play Pill */}
              <button
                type="button"
                role="switch"
                aria-checked={autoPlay}
                onClick={onToggleAutoPlay}
                className="inline-flex items-center gap-2 min-h-[38px] px-3.5 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{copy.autoPlay}</span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                    autoPlay ? 'bg-[#FF0000]' : 'bg-[#AAAAAA] dark:bg-[#555555]'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${
                      autoPlay ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>
            </div>

            {/* Expandable YouTube Description Box */}
            <div
              onClick={() => setDescriptionExpanded((prev) => !prev)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setDescriptionExpanded((prev) => !prev);
                }
              }}
              className="rounded-xl bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E8E8E8] dark:hover:bg-[#303030] p-3.5 transition-colors cursor-pointer space-y-2"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                {video.viewCount > 0 && (
                  <span className="tabular-nums">
                    {formatCompactNumber(video.viewCount)} {copy.views}
                  </span>
                )}
                <span>{formatTimeAgo(video.publishedAt, lang)}</span>
                <span className="text-[#606060] dark:text-[#AAAAAA]">
                  #{CATEGORY_LABELS[video.category][lang]}
                </span>
                {video.madeForKids && (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {copy.madeForKids}
                  </span>
                )}
              </div>
              <p
                className={`text-xs sm:text-sm text-[#0F0F0F] dark:text-[#F1F1F1] leading-relaxed whitespace-pre-line ${
                  descriptionExpanded ? '' : 'line-clamp-2'
                }`}
              >
                {displayDesc || video.channelTitle}
              </p>
              <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                {descriptionExpanded ? copy.showLess : copy.showMore}
              </p>
            </div>

            {/* Real Interactive Comments Section (SQLite Persisted) */}
            <section className="rounded-xl bg-[#F2F2F2]/70 dark:bg-[#181818] border border-[#E5E5E5] dark:border-[#272727] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  {copy.commentsTitle}{' '}
                  <span className="text-sm font-normal text-[#606060] dark:text-[#AAAAAA] tabular-nums">
                    {comments.length}
                  </span>
                </h2>
              </div>

              {/* Add Comment Form */}
              <form onSubmit={(e) => void handlePostComment(e)} className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-full bg-[#FF0000] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {authorName.slice(0, 1).toUpperCase()}
                </div>
                <div className="flex-1 flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={600}
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    placeholder={copy.addCommentPlaceholder}
                    className="flex-1 min-h-[42px] px-3.5 rounded-full bg-white dark:bg-[#0F0F0F] border border-[#D9D9D9] dark:border-[#3F3F3F] text-sm text-[#0F0F0F] dark:text-[#F1F1F1] placeholder:text-[#606060] dark:placeholder:text-[#AAAAAA] focus:outline-none focus:border-[#0F0F0F] dark:focus:border-[#F1F1F1]"
                  />
                  <button
                    type="submit"
                    disabled={postingComment || !commentInput.trim()}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-full bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F] text-xs font-semibold disabled:opacity-40 hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{copy.postComment}</span>
                  </button>
                </div>
              </form>

              {/* Comments Feed */}
              {loadingComments ? (
                <div className="space-y-3 py-2">
                  <div className="h-10 rounded-lg bg-[#E5E5E5] dark:bg-[#272727] animate-pulse" />
                  <div className="h-10 rounded-lg bg-[#E5E5E5] dark:bg-[#272727] animate-pulse w-3/4" />
                </div>
              ) : comments.length === 0 ? (
                <p className="text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA] py-3">
                  {copy.emptyComments}
                </p>
              ) : (
                <div className="space-y-4 pt-1">
                  {comments.map((cmt) => (
                    <div key={cmt.id} className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-full bg-[#272727] dark:bg-[#3F3F3F] text-white text-xs font-bold flex items-center justify-center shrink-0">
                        {cmt.authorName.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                            {cmt.authorName}
                          </span>
                          <span className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                            {formatTimeAgo(cmt.createdAt, lang)}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-[#0F0F0F] dark:text-[#F1F1F1] whitespace-pre-wrap break-words leading-relaxed">
                          {cmt.content}
                        </p>
                      </div>
                      {cmt.ownerId === userKey && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteComment(cmt.id)}
                          aria-label={copy.deleteComment}
                          className="w-8 h-8 rounded-full flex items-center justify-center text-[#606060] dark:text-[#AAAAAA] hover:bg-[#E5E5E5] dark:hover:bg-[#272727] hover:text-[#FF0000] transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Up Next / Recommended Videos Sidebar */}
        <aside
          className={
            isMiniplayer ? 'hidden' : 'lg:col-span-4 px-3.5 sm:px-5 lg:px-0 mt-6 lg:mt-0 space-y-3'
          }
        >
          <h2 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">{copy.upNext}</h2>
          <div className="space-y-3">
            {upNextList.map((item) => {
              const title = lang === 'km' && item.titleKm ? item.titleKm : item.title;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectVideo(item)}
                  className="group w-full flex items-start gap-3 text-left rounded-xl hover:bg-[#F2F2F2] dark:hover:bg-[#212121] p-1 -m-1 transition-colors cursor-pointer"
                >
                  <div className="w-40 sm:w-44 aspect-video rounded-lg overflow-hidden shrink-0">
                    <VideoThumbnail
                      src={item.thumbnailUrl}
                      alt={title}
                      duration={item.duration}
                      className="w-full h-full"
                    />
                  </div>
                  <div className="flex-1 min-w-0 py-0.5 space-y-1">
                    <h3 className="text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] leading-snug line-clamp-2">
                      {title}
                    </h3>
                    <p className="text-xs text-[#606060] dark:text-[#AAAAAA] truncate">
                      {item.channelTitle}
                    </p>
                    <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] tabular-nums">
                      {item.viewCount > 0 ? `${formatCompactNumber(item.viewCount)} ${copy.views} • ` : ''}
                      {formatTimeAgo(item.publishedAt, lang)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
};
