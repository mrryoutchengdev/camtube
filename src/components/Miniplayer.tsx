import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GripHorizontal, Maximize2, X } from 'lucide-react';
import { t } from '../lib/i18n.ts';
import type { Language, YouTubeVideo } from '../types.ts';

interface MiniplayerProps {
  lang: Language;
  video: YouTubeVideo;
  isMiniplayer: boolean;
  onExpand: () => void;
  onClose: () => void;
  children: React.ReactNode;
}

interface Offset {
  x: number;
  y: number;
}

const VIEWPORT_MARGIN = 12;
const HEADER_CLEARANCE = 64;
const DESKTOP_BREAKPOINT = 1024;
const DESKTOP_ANCHOR_RIGHT = 20;
const DESKTOP_ANCHOR_BOTTOM = 20;
const MOBILE_ANCHOR_RIGHT = 12;
const MOBILE_ANCHOR_BOTTOM = 72;

export const Miniplayer: React.FC<MiniplayerProps> = ({
  lang,
  video,
  isMiniplayer,
  onExpand,
  onClose,
  children,
}) => {
  const copy = t(lang);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startOffsetX: number;
    startOffsetY: number;
    moved: boolean;
  } | null>(null);

  const clampOffset = useCallback((next: Offset): Offset => {
    if (typeof window === 'undefined') return next;
    const isDesktop = window.innerWidth >= DESKTOP_BREAKPOINT;
    const anchorRight = isDesktop ? DESKTOP_ANCHOR_RIGHT : MOBILE_ANCHOR_RIGHT;
    const anchorBottom = isDesktop ? DESKTOP_ANCHOR_BOTTOM : MOBILE_ANCHOR_BOTTOM;

    const cardRect = cardRef.current?.getBoundingClientRect();
    const cardWidth = cardRect?.width || (window.innerWidth >= 640 ? 344 : 284);
    const cardHeight = cardRect?.height || 268;

    // Anchor is bottom-right: x <= 0 moves left, y <= 0 moves up
    const minX = -(window.innerWidth - cardWidth - anchorRight - VIEWPORT_MARGIN);
    const maxX = Math.max(0, anchorRight - VIEWPORT_MARGIN);
    const minY = -(window.innerHeight - cardHeight - anchorBottom - HEADER_CLEARANCE);
    const maxY = Math.max(0, anchorBottom - VIEWPORT_MARGIN);

    return {
      x: Math.min(Math.max(next.x, Math.min(minX, 0)), maxX),
      y: Math.min(Math.max(next.y, Math.min(minY, 0)), maxY),
    };
  }, []);

  // Re-clamp position on viewport resize / orientation change while minimized
  useEffect(() => {
    if (!isMiniplayer) return;
    const handleResize = () => {
      setOffset((prev) => clampOffset(prev));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isMiniplayer, clampOffset]);

  // Global pointer tracking during active drag so cursor movement stays locked & smooth
  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      if (Math.hypot(dx, dy) >= 5) {
        drag.moved = true;
      }
      setOffset(
        clampOffset({
          x: drag.startOffsetX + dx,
          y: drag.startOffsetY + dy,
        })
      );
    };

    const finishDrag = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      dragStateRef.current = null;
      setIsDragging(false);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [isDragging, clampOffset]);

  const handleDragStart = (e: React.PointerEvent<HTMLElement>) => {
    if (!isMiniplayer) return;
    // Ignore secondary mouse buttons or direct clicks on interactive control buttons
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;

    e.preventDefault();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startOffsetX: offset.x,
      startOffsetY: offset.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const displayTitle = lang === 'km' && video.titleKm ? video.titleKm : video.title;

  return (
    <div
      ref={cardRef}
      role={isMiniplayer ? 'region' : undefined}
      aria-label={isMiniplayer ? copy.miniplayerLabel : undefined}
      style={
        isMiniplayer
          ? {
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
              willChange: isDragging ? 'transform' : undefined,
            }
          : undefined
      }
      className={
        isMiniplayer
          ? `fixed right-3 bottom-[72px] lg:right-5 lg:bottom-5 z-40 w-[284px] sm:w-[344px] flex flex-col rounded-2xl bg-white dark:bg-[#212121] border border-[#E5E5E5] dark:border-[#3F3F3F] shadow-2xl overflow-hidden select-none animate-miniplayer-in ${
              isDragging ? 'ring-2 ring-[#FF0000]/70' : ''
            }`
          : 'sticky top-14 lg:static z-20 w-full bg-black lg:rounded-2xl overflow-hidden shadow-md'
      }
    >
      {/* Persistent 16:9 video iframe slot — always first DOM child so iframe never reloads */}
      <div className="relative w-full aspect-video bg-black">
        {children}
        {/* Transparent pointer shield during drag so the YouTube iframe cannot hijack pointermove/pointerup */}
        {isMiniplayer && isDragging && (
          <div className="absolute inset-0 z-10 cursor-grabbing bg-transparent" />
        )}
      </div>

      {/* Draggable Top Handle Bar (rendered visually above video via order-first in flex-col) */}
      {isMiniplayer && (
        <div
          onPointerDown={handleDragStart}
          onDoubleClick={() => setOffset({ x: 0, y: 0 })}
          title={copy.dragToMove}
          className={`order-first h-9 px-2.5 flex items-center justify-between gap-2 bg-[#F8F8F8] dark:bg-[#181818] border-b border-[#E5E5E5] dark:border-[#2F2F2F] touch-none ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 text-[#606060] dark:text-[#AAAAAA]">
            <GripHorizontal className="w-4 h-4 shrink-0" />
            <span className="text-[11px] font-semibold truncate">{copy.miniplayerLabel}</span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onExpand}
              aria-label={copy.expandToWatchPage}
              title={copy.expandToWatchPage}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#E5E5E5] dark:hover:bg-[#333333] transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={copy.closeMiniplayer}
              title={copy.closeMiniplayer}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#E5E5E5] dark:hover:bg-[#333333] hover:text-[#FF0000] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Draggable Info Strip with one-tap return to full Watch page */}
      {isMiniplayer && (
        <div
          onPointerDown={handleDragStart}
          className={`px-3 py-2.5 flex items-center justify-between gap-2.5 bg-white dark:bg-[#212121] border-t border-[#E5E5E5] dark:border-[#2F2F2F] touch-none ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              if (!dragStateRef.current?.moved) {
                onExpand();
              }
            }}
            className="flex-1 min-w-0 text-left group cursor-pointer"
          >
            <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] truncate group-hover:text-[#FF0000] transition-colors">
              {displayTitle}
            </p>
            <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
              {video.channelTitle}
            </p>
          </button>

          <button
            type="button"
            onClick={onExpand}
            className="min-h-[32px] px-2.5 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {lang === 'km' ? 'បើកពេញ' : 'Watch'}
          </button>
        </div>
      )}
    </div>
  );
};
