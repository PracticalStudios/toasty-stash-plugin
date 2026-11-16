/**
 * SG-01 intent.ts: which search the USER started (Enter in the field, the panel's Search row, an earlier-search row). The app stores a
 * search only when it was submitted by the user and then found something (search_controller.dart:144 _rememberPending, :452-455); a results
 * page reached by Back / Forward, a reload or a pasted link stores nothing. A leaf module with no imports (it is in the start-up bundle,
 * through SearchField.tsx); it imports only the minimum from address.ts (state.ts re-exports it).
 *
 * WHEN THE INTENT ENDS (the app drops it when its search screen closes, search_controller.dart:80-90 onDispose, :193 _clearResults):
 *  1. the search settled: found something (stored) or found nothing / failed (dropped): session.ts watchSearchState;
 *  2. the words are under the search minimum (2 characters after trimming): never taken (noteUserSearch ignores them);
 *  3. the address left that search: any change of address that is not the search page for exactly these words clears it
 *     (SearchField.tsx calls releaseUserSearchUnless on every address change);
 *  4. a newer user search replaces it;
 *  5. time: an intent older than USER_SEARCH_MAX_MS (30 s) is not pending any more (pendingUserSearch gives null).
 */
import { SEARCH_MIN_CHARS } from "../address";

/** How long a started search may stay unsettled before it no longer counts. */
export const USER_SEARCH_MAX_MS = 30_000;

let pending: string | null = null;
let startedAt = 0;

/** The user started a search for these words (ignored under the minimum; it replaces an earlier pending one). */
export function noteUserSearch(words: string, nowMs: number = Date.now()): void {
  const t = words.trim();
  if (t.length < SEARCH_MIN_CHARS) { pending = null; return; }
  pending = t;
  startedAt = nowMs;
}

/** The words of the search the user started and that has not been settled yet; null when none, or when it is older than the limit. */
export function pendingUserSearch(nowMs: number = Date.now()): string | null {
  if (pending !== null && nowMs - startedAt > USER_SEARCH_MAX_MS) pending = null;
  return pending;
}

/** That search settled (found something or not): it is not pending any more. */
export function clearUserSearch(): void {
  pending = null;
}

/** An address change: the intent stays only when the new address is the search page for exactly the pending words (`words` = that page's
 *  words, or null when the address is anything else). */
export function releaseUserSearchUnless(words: string | null): void {
  if (pending !== null && words !== pending) pending = null;
}
