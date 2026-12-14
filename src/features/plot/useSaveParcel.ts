import { useEffect, useState } from 'react';
import { defaultBookmarkName, isBookmarked, subscribeBookmarks, toggleBookmark } from '@/lib/bookmarks';
import { events, notifySuccess } from '@/lib/events';
import type { Parcel } from '@/lib/types';
import { useAuth } from '@/auth/AuthContext';
import { useMapState } from '@/map/MapContext';

/** Save / unsave the plot as a bookmark (login required) */
export function useSaveParcel(parcel: Parcel | null) {
  const { isLoggedIn } = useAuth();
  const { getZoom } = useMapState();
  const [saved, setSaved] = useState(() => isBookmarked(parcel));
  const [saving, setSaving] = useState(false);

  // Another plot: its saved state in the same render (no extra render from an effect)
  const [lastParcel, setLastParcel] = useState(parcel);
  if (parcel !== lastParcel) {
    setLastParcel(parcel);
    setSaved(isBookmarked(parcel));
  }
  // Bookmarks changed elsewhere (saved or removed in another panel)
  useEffect(() => subscribeBookmarks(() => setSaved(isBookmarked(parcel))), [parcel]);

  /** Saves (with `name`, default "Gut 260, village") or removes the bookmark.
   *  Returns the new saved state, or null when nothing was done (logged out / busy). */
  const toggle = async (name?: string): Promise<boolean | null> => {
    if (!isLoggedIn) { events.openLogin.emit(); return null; }
    if (!parcel || saving) return null;
    setSaving(true);
    const res = await toggleBookmark(parcel, getZoom() || 16, saved ? undefined : (name?.trim() || defaultBookmarkName(parcel)));
    setSaved(res.saved);
    setSaving(false);
    if (res.saved) notifySuccess();
    return res.saved;
  };
  return { saved, saving, toggle };
}
