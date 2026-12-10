import { SavedFlag } from './flagsUtils';
import { FavoriteSession } from './components/SessionManager';
import { safeLocalStorage } from './utils';

export interface DeleteRecord<T> {
  id: string;
  timestamp: number;
  domain: 'flag' | 'session';
  title: string;
  items: T[];
}

const STORAGE_KEY_FLAG_UNDELETE = 'stitch_dvr_flags_undelete_history';
const STORAGE_KEY_SESSION_UNDELETE = 'stitch_dvr_sessions_undelete_history';
const MAX_HISTORY = 255;

/**
 * Retrieves the flags undelete history from localStorage (up to 255 records).
 */
export function getFlagDeleteHistory(): DeleteRecord<SavedFlag>[] {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEY_FLAG_UNDELETE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.slice(0, MAX_HISTORY);
  } catch (err) {
    console.error('Failed to load flag delete history', err);
  }
  return [];
}

/**
 * Records a deleted flag or batch of flags into history (maintains up to 255 entries).
 */
export function recordFlagDelete(items: SavedFlag[], customTitle?: string): DeleteRecord<SavedFlag>[] {
  if (!items || items.length === 0) return getFlagDeleteHistory();
  const current = getFlagDeleteHistory();
  const title = customTitle || (items.length === 1 ? `Deleted Flag: "${items[0].title}"` : `Deleted ${items.length} Flags`);
  const record: DeleteRecord<SavedFlag> = {
    id: `del_flag_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: Date.now(),
    domain: 'flag',
    title,
    items,
  };
  const updated = [record, ...current].slice(0, MAX_HISTORY);
  try {
    safeLocalStorage.setItem(STORAGE_KEY_FLAG_UNDELETE, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('stitch-flags-undelete-updated', { detail: updated }));
  } catch (err) {
    console.error('Failed to save flag delete history', err);
  }
  return updated;
}

/**
 * Retrieves the sessions undelete history from localStorage (up to 255 records).
 */
export function getSessionDeleteHistory(): DeleteRecord<FavoriteSession>[] {
  try {
    const raw = safeLocalStorage.getItem(STORAGE_KEY_SESSION_UNDELETE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.slice(0, MAX_HISTORY);
  } catch (err) {
    console.error('Failed to load session delete history', err);
  }
  return [];
}

/**
 * Records a deleted session or batch of sessions into history (maintains up to 255 entries).
 */
export function recordSessionDelete(items: FavoriteSession[], customTitle?: string): DeleteRecord<FavoriteSession>[] {
  if (!items || items.length === 0) return getSessionDeleteHistory();
  const current = getSessionDeleteHistory();
  const title = customTitle || (items.length === 1 ? `Deleted Session: "${items[0].title}"` : `Deleted ${items.length} Sessions`);
  const record: DeleteRecord<FavoriteSession> = {
    id: `del_session_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: Date.now(),
    domain: 'session',
    title,
    items,
  };
  const updated = [record, ...current].slice(0, MAX_HISTORY);
  try {
    safeLocalStorage.setItem(STORAGE_KEY_SESSION_UNDELETE, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('stitch-sessions-undelete-updated', { detail: updated }));
  } catch (err) {
    console.error('Failed to save session delete history', err);
  }
  return updated;
}

/**
 * Removes a specific delete record from flags history (e.g. after recovering all items).
 */
export function removeFlagDeleteRecord(recordId: string): void {
  const current = getFlagDeleteHistory();
  const updated = current.filter((r) => r.id !== recordId);
  try {
    safeLocalStorage.setItem(STORAGE_KEY_FLAG_UNDELETE, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('stitch-flags-undelete-updated', { detail: updated }));
  } catch (err) {}
}

/**
 * Removes a specific delete record from sessions history.
 */
export function removeSessionDeleteRecord(recordId: string): void {
  const current = getSessionDeleteHistory();
  const updated = current.filter((r) => r.id !== recordId);
  try {
    safeLocalStorage.setItem(STORAGE_KEY_SESSION_UNDELETE, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('stitch-sessions-undelete-updated', { detail: updated }));
  } catch (err) {}
}

/**
 * Removes specific item IDs from a flag delete record in history.
 */
export function removeItemsFromFlagDeleteRecord(recordId: string, itemIdsToRemove: Set<string>): void {
  const current = getFlagDeleteHistory();
  const updated = current
    .map((r) => {
      if (r.id !== recordId) return r;
      const remaining = r.items.filter((item) => !itemIdsToRemove.has(item.id));
      if (remaining.length === 0) return null;
      return { ...r, items: remaining };
    })
    .filter(Boolean) as DeleteRecord<SavedFlag>[];
  try {
    safeLocalStorage.setItem(STORAGE_KEY_FLAG_UNDELETE, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('stitch-flags-undelete-updated', { detail: updated }));
  } catch (err) {}
}

/**
 * Removes specific item IDs from a session delete record in history.
 */
export function removeItemsFromSessionDeleteRecord(recordId: string, itemIdsToRemove: Set<string>): void {
  const current = getSessionDeleteHistory();
  const updated = current
    .map((r) => {
      if (r.id !== recordId) return r;
      const remaining = r.items.filter((item) => !itemIdsToRemove.has(item.id));
      if (remaining.length === 0) return null;
      return { ...r, items: remaining };
    })
    .filter(Boolean) as DeleteRecord<FavoriteSession>[];
  try {
    safeLocalStorage.setItem(STORAGE_KEY_SESSION_UNDELETE, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('stitch-sessions-undelete-updated', { detail: updated }));
  } catch (err) {}
}
