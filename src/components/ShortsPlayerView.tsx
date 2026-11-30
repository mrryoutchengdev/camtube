import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Clock,
  MessageSquare,
  Play,
  Send,
  Share2,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteVideoComment,
  fetchVideoComments,
  postVideoComment,
} from '../lib/api.ts';
import { formatCompactNumber, formatTimeAgo, t } from '../lib/i18n.ts';
import type {
  Language,
  RatingState,
  SubscriptionRecord,
  VideoCommentRecord,
  VideoInteractionRecord,
  WatchLaterRecord,
  YouTubeVideo,
} from '../types.ts';

interface ShortsPlayerViewProps {
  lang: Language;
  shorts: YouTubeVideo[];
  initialVideoId?: string | null;
  userKey: string;
  authorName: string;
  interactions: Record<string, VideoInteractionRecord>;
  subscriptions: SubscriptionRecord[];
  watchLater: WatchLaterRecord[];
  onRate: (video: YouTubeVideo, rating: RatingState) => Promise<void>;
  onToggleSubscribe: (video: YouTubeVideo) => Promise<void>;
  onToggleWatchLater: (video: YouTubeVideo) => void;
  onShare: (video: YouTubeVideo) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export const ShortsPlayerView: React.FC<ShortsPlayerViewProps> = ({
  lang,
  shorts,
  initialVideoId,
  userKey,
  authorName,
  interactions,
  subscriptions,
  watchLater,
  onRate,
  onToggleSubscribe,
  onToggleWatchLater,
  onShare,
  onNotify,
}) => {
  const copy = t(lang);
  const [activeIndex, setActiveIndex] = useState(() => {
    if (!initialVideoId) return 0;
    const idx = shorts.findIndex((s) => s.id === initialVideoId);
    return idx >= 0 ? idx : 0;
  });
  const [commentsOpenFor, setCommentsOpenFor] = useState<YouTubeVideo | null>(null);
  const [comments, setComments] = useState<VideoCommentRecord[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLElement | null>>([]);

  // Scroll to initial Short when selected from the Home Shorts shelf
  useEffect(() => {
    if (!initialVideoId) return;
    const idx = shorts.findIndex((s) => s.id === initialVideoId);
    if (idx >= 0) {
      setActiveIndex(idx);
      const target = slideRefs.current[idx];
      if (target) {
        target.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    }
  }, [initialVideoId, shorts]);

  // Track which vertical Short card is centered in viewport
  useEffect(() => {
    const root = containerRef.current;
    if (!root || shorts.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            const idx = Number(entry.target.getAttribute('data-short-index'));
            if (!Number.isNaN(idx)) {
              setActiveIndex(idx);
            }
          }
        }
      },
      { root, threshold: 0.65 }
    );

    slideRefs.current.forEach((node) => {
      if (node) observer.observe(node);
    });

    return () => observer.disconnect();
  }, [shorts]);

  // Load comments when drawer opens
  useEffect(() => {
    if (!commentsOpenFor) return;
    let active = true;
    setLoadingComments(true);
    fetchVideoComments(commentsOpenFor.id)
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
  }, [commentsOpenFor]);

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsOpenFor) return;
    const trimmed = commentText.trim();
    if (!trimmed) return;
    setPostingComment(true);
    try {
      const updated = await postVideoComment(userKey, commentsOpenFor.id, authorName, trimmed);
      setComments(updated);
      setCommentText('');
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
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete comment', 'error');
    }
  };

  if (shorts.length === 0) {
    return (
      <div className="h-[calc(100vh-8rem)] flex items-center justify-center text-sm text-[#606060] dark:text-[#AAAAAA]">
        {copy.noVideosFound}
      </div>
    );
  }

  return (
    <div className="relative w-full h-[calc(100dvh-7.5rem)] lg:h-[calc(100dvh-4rem)] bg-black lg:bg-transparent">
      <div
        ref={containerRef}
        className="h-full w-full overflow-y-auto snap-y snap-mandatory no-scrollbar"
      >
        {shorts.map((video, idx) => {
          const isActive = idx === activeIndex;
          const rating = interactions[video.id]?.rating ?? 'none';
          const isSub = subscriptions.some((s) => s.channelId === video.channelId);
          const isWL = watchLater.some((w) => w.videoId === video.id);
          const displayTitle = lang === 'km' && video.titleKm ? video.titleKm : video.title;
          const embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(
            video.id
          )}?autoplay=1&mute=0&playsinline=1&rel=0&loop=1&playlist=${encodeURIComponent(video.id)}`;

          return (
            <section
              key={video.id}
              ref={(el) => {
                slideRefs.current[idx] = el;
              }}
              data-short-index={idx}
              className="snap-start h-full w-full flex items-center justify-center lg:py-4"
            >
              <div className="relative w-full h-full lg:h-full lg:w-auto lg:aspect-[9/16] lg:max-h-[calc(100dvh-6rem)] lg:rounded-2xl overflow-hidden bg-black shadow-2xl">
                {/* Active Short iframe vs Poster Thumbnail */}
                {isActive ? (
                  <iframe
                    src={embedUrl}
                    title={displayTitle}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                    allowFullScreen
                    className="w-full h-full border-0"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className="w-full h-full relative cursor-pointer"
                  >
                    <img
                      src={video.thumbnailUrl}
                      alt={displayTitle}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover opacity-85"
                    />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-14 h-14 rounded-full bg-black/65 text-white flex items-center justify-center">
                        <Play className="w-6 h-6 fill-current ml-0.5" />
                      </div>
                    </div>
                  </button>
                )}

                {/* Subtle bottom gradient for readable overlay */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

                {/* Bottom-left Channel & Title Overlay */}
                <div className="absolute bottom-4 left-3.5 right-18 z-10 space-y-2.5 text-white">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full overflow-hidden bg-[#272727] border border-white/20 shrink-0 flex items-center justify-center text-xs font-bold">
                      {video.channelAvatarUrl ? (
                        <img
                          src={video.channelAvatarUrl}
                          alt={video.channelTitle}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        video.channelTitle.slice(0, 1).toUpperCase()
                      )}
                    </div>
                    <span className="text-sm font-semibold truncate drop-shadow">
                      {video.channelTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onToggleSubscribe(video)}
                      className={`inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-full text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
                        isSub
                          ? 'bg-white/20 text-white backdrop-blur-sm hover:bg-white/30'
                          : 'bg-white text-[#0F0F0F] hover:bg-white/90'
                      }`}
                    >
                      {isSub && <Bell className="w-3.5 h-3.5" />}
                      <span>{isSub ? copy.subscribed : copy.subscribe}</span>
                    </button>
                  </div>
                  <p className="text-sm font-medium leading-snug line-clamp-2 drop-shadow">
                    {displayTitle}
                  </p>
                </div>

                {/* Right-side Vertical Action Rail */}
                <div className="absolute bottom-5 right-2.5 z-10 flex flex-col items-center gap-4 text-white">
                  <button
                    type="button"
                    onClick={() => void onRate(video, rating === 'like' ? 'none' : 'like')}
                    className="flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <span
                      className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors ${
                        rating === 'like'
                          ? 'bg-[#FF0000] text-white'
                          : 'bg-black/50 hover:bg-black/70 text-white'
                      }`}
                    >
                      <ThumbsUp className={`w-5 h-5 ${rating === 'like' ? 'fill-current' : ''}`} />
                    </span>
                    <span className="text-[11px] font-medium tabular-nums drop-shadow">
                      {formatCompactNumber(video.likeCount + (rating === 'like' ? 1 : 0))}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void onRate(video, rating === 'dislike' ? 'none' : 'dislike')}
                    className="flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <span
                      className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors ${
                        rating === 'dislike'
                          ? 'bg-white text-[#0F0F0F]'
                          : 'bg-black/50 hover:bg-black/70 text-white'
                      }`}
                    >
                      <ThumbsDown
                        className={`w-5 h-5 ${rating === 'dislike' ? 'fill-current' : ''}`}
                      />
                    </span>
                    <span className="text-[11px] font-medium drop-shadow">{copy.dislike}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCommentsOpenFor(video)}
                    className="flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <span className="w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-sm flex items-center justify-center text-white">
                      <MessageSquare className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-medium drop-shadow">
                      {copy.commentsTitle}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleWatchLater(video)}
                    className="flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <span
                      className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors ${
                        isWL
                          ? 'bg-white text-[#0F0F0F]'
                          : 'bg-black/50 hover:bg-black/70 text-white'
                      }`}
                    >
                      {isWL ? <Check className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
                    </span>
                    <span className="text-[11px] font-medium drop-shadow">
                      {isWL ? copy.savedWatchLater : copy.watchLater}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onShare(video)}
                    className="flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <span className="w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-sm flex items-center justify-center text-white">
                      <Share2 className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-medium drop-shadow">{copy.share}</span>
                  </button>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {/* Interactive SQLite Comments Sheet for Shorts */}
      {commentsOpenFor && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-md h-[72dvh] sm:h-[540px] rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#212121] text-[#0F0F0F] dark:text-[#F1F1F1] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E5E5] dark:border-[#3F3F3F]">
              <h3 className="text-base font-bold">
                {copy.commentsTitle} ({comments.length})
              </h3>
              <button
                type="button"
                onClick={() => setCommentsOpenFor(null)}
                aria-label="Close"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {loadingComments ? (
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">...</p>
              ) : comments.length === 0 ? (
                <p className="text-sm text-[#606060] dark:text-[#AAAAAA] text-center py-8">
                  {copy.emptyComments}
                </p>
              ) : (
                comments.map((cmt) => (
                  <div key={cmt.id} className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-full bg-[#FF0000] text-white text-xs font-bold flex items-center justify-center shrink-0">
                      {cmt.authorName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold">{cmt.authorName}</span>
                        <span className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                          {formatTimeAgo(cmt.createdAt, lang)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-sm whitespace-pre-wrap break-words">{cmt.content}</p>
                    </div>
                    {cmt.ownerId === userKey && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteComment(cmt.id)}
                        aria-label={copy.deleteComment}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-[#606060] dark:text-[#AAAAAA] hover:text-[#FF0000] cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => void handlePostComment(e)}
              className="p-3 border-t border-[#E5E5E5] dark:border-[#3F3F3F] flex items-center gap-2"
            >
              <input
                type="text"
                maxLength={600}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={copy.addCommentPlaceholder}
                className="flex-1 min-h-[42px] px-3.5 rounded-full bg-[#F2F2F2] dark:bg-[#121212] border border-transparent focus:border-[#FF0000] text-sm outline-none"
              />
              <button
                type="submit"
                disabled={postingComment || !commentText.trim()}
                aria-label={copy.postComment}
                className="w-10 h-10 rounded-full bg-[#FF0000] text-white flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
