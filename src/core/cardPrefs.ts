// The two card settings of Settings > Home and Appearance that the card callers read when a screen draws its cards: "Preview videos on Home" and
// "Organized badge". A leaf: the page's services set the source once (shell/screenServices.ts); a caller without services (a test, the gallery)
// gets the defaults. Never throws.
import { APP_DEFAULTS } from "./constants";

export interface CardPrefs {
  readonly homePreviews: boolean;
  readonly showOrganizedBadge: boolean;
}

let source: (() => CardPrefs) | null = null;

export function setCardPrefsSource(read: (() => CardPrefs) | null): void {
  source = read;
}

export function cardPrefs(): CardPrefs {
  try {
    if (source) return source();
  } catch { /* the defaults */ }
  return { homePreviews: APP_DEFAULTS.homePreviews, showOrganizedBadge: APP_DEFAULTS.showOrganizedBadge };
}
