import React, { useEffect, useState } from 'react';
import { Check, Sparkles, UserCheck, X } from 'lucide-react';
import {
  AVATAR_BADGE_PRESETS,
  AVATAR_COLOR_PRESETS,
  type LocalProfile,
} from '../lib/localProfile.ts';
import { t } from '../lib/i18n.ts';
import type { Language } from '../types.ts';

interface LocalProfileModalProps {
  open: boolean;
  lang: Language;
  existingProfile: LocalProfile | null;
  fallbackNotice?: boolean;
  onSave: (input: { displayName: string; avatarColor: string; avatarBadge: string }) => void;
  onClose: () => void;
}

export const LocalProfileModal: React.FC<LocalProfileModalProps> = ({
  open,
  lang,
  existingProfile,
  fallbackNotice = false,
  onSave,
  onClose,
}) => {
  const copy = t(lang);
  const [displayName, setDisplayName] = useState(existingProfile?.displayName ?? '');
  const [avatarColor, setAvatarColor] = useState<string>(
    existingProfile?.avatarColor ?? AVATAR_COLOR_PRESETS[0]
  );
  const [avatarBadge, setAvatarBadge] = useState<string>(existingProfile?.avatarBadge ?? '');

  useEffect(() => {
    if (!open) return;
    setDisplayName(existingProfile?.displayName ?? '');
    setAvatarColor(existingProfile?.avatarColor ?? AVATAR_COLOR_PRESETS[0]);
    setAvatarBadge(existingProfile?.avatarBadge ?? '');
  }, [open, existingProfile]);

  if (!open) return null;

  const previewText =
    avatarBadge ||
    (displayName.trim() || copy.youProfileName).slice(0, 1).toUpperCase();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      displayName: displayName.trim() || copy.youProfileName,
      avatarColor,
      avatarBadge,
    });
  };

  const handleContinueImmediately = () => {
    onSave({
      displayName: displayName.trim() || existingProfile?.displayName || copy.youProfileName,
      avatarColor,
      avatarBadge,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="local-profile-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#212121] border border-[#E5E5E5] dark:border-[#3F3F3F] p-5 sm:p-6 shadow-2xl space-y-5 max-h-[92dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="local-profile-modal-title"
              className="text-lg font-bold text-[#0F0F0F] dark:text-[#F1F1F1]"
            >
              {existingProfile ? copy.localProfileEditTitle : copy.localProfileTitle}
            </h2>
            <p className="mt-1 text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
              {copy.localProfileSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#606060] dark:text-[#AAAAAA] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {fallbackNotice && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
            {copy.localProfileFallbackNotice}
          </div>
        )}

        {/* Live Avatar Preview */}
        <div className="flex items-center gap-3.5 rounded-2xl bg-[#F2F2F2] dark:bg-[#181818] p-3.5">
          <div
            style={{ backgroundColor: avatarColor }}
            className="w-14 h-14 rounded-full text-white flex items-center justify-center text-lg font-extrabold shadow-md shrink-0 select-none"
          >
            {previewText}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
              {displayName.trim() || copy.youProfileName}
            </p>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] truncate">
              {copy.localProfileActiveSubtitle}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Display Name */}
          <div>
            <label
              htmlFor="local-profile-name"
              className="block text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] mb-1.5"
            >
              {copy.localProfileNameLabel}
            </label>
            <input
              id="local-profile-name"
              type="text"
              maxLength={48}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={copy.localProfileNamePlaceholder}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F2F2F2] dark:bg-[#0F0F0F] border border-[#D9D9D9] dark:border-[#3F3F3F] text-sm text-[#0F0F0F] dark:text-[#F1F1F1] placeholder:text-[#606060] dark:placeholder:text-[#888888] focus:outline-none focus:border-[#FF0000]"
            />
          </div>

          {/* Avatar Color Swatches */}
          <div>
            <span className="block text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] mb-2">
              {copy.localProfileColorLabel}
            </span>
            <div className="flex items-center gap-2.5 flex-wrap">
              {AVATAR_COLOR_PRESETS.map((color) => {
                const selected = avatarColor === color;
                return (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setAvatarColor(color)}
                    aria-label={color}
                    style={{ backgroundColor: color }}
                    className={`w-9 h-9 rounded-full flex items-center justify-center text-white transition-transform cursor-pointer ${
                      selected
                        ? 'scale-110 ring-2 ring-[#0F0F0F] dark:ring-white ring-offset-2 ring-offset-white dark:ring-offset-[#212121]'
                        : 'opacity-85 hover:opacity-100'
                    }`}
                  >
                    {selected && <Check className="w-4 h-4 stroke-[3]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Avatar Tag */}
          <div>
            <span className="block text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] mb-2">
              {copy.localProfileBadgeLabel}
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {AVATAR_BADGE_PRESETS.map((badge) => {
                const selected = avatarBadge === badge;
                return (
                  <button
                    key={badge || 'initial'}
                    type="button"
                    onClick={() => setAvatarBadge(badge)}
                    className={`min-h-[36px] px-3 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F]'
                        : 'bg-[#F2F2F2] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F]'
                    }`}
                  >
                    {badge || (lang === 'km' ? 'អក្សរដើម' : 'Initial')}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actions */}
          <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="submit"
              className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-full bg-[#FF0000] hover:bg-[#CC0000] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              <span>{copy.localProfileSaveBtn}</span>
            </button>
            {!existingProfile && (
              <button
                type="button"
                onClick={handleContinueImmediately}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-[#FF0000]" />
                <span>{copy.localProfileContinueNow}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
