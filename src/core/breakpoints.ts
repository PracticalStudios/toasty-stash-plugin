/*
 * Window-size numbers for the Toasty Stash plugin (W0-TOKENS). Pixels (CSS px, which are the app's dp).
 * Desktop only: the plugin does not use the phone or tablet forms, so the app's tablet and phone checks
 * are recorded here for reference and are not used by any desktop component.
 * Sources are listed next to each number; see ref/TOKENS.md.
 */

/* App: lib/app/shell/window_class.dart lines 10, 13, 17 (WindowBreakpoints). */
/** Below this width the app uses the compact (phone) shell. */
export const WINDOW_MEDIUM = 600;
/** At or above this width the app's rail shows labels and panes may triple. */
export const WINDOW_EXPANDED = 840;
/** Below this height the app's compact-height rule overrides a wide class. */
export const WINDOW_SHORT_HEIGHT = 480;

/* App: shortestSide 600 checks in lib/features/home/ui/photo_set_shelf.dart:74, recent_row_card.dart:73,
 * feed_album_layout.dart:107 (feedGridTabletFrom = 600), reels_sheets.dart:35, and others (inventory rows WS-03..WS-09). */
/** App's tablet test: shortest side at or above this width counts as a tablet. Not used on desktop. */
export const TABLET_SHORTEST_SIDE = 600;

/* Not in the app. From the plugin plan's navigation rule and PROTOTYPE-NOTES.md decision 4:
 * under 792 px the phone form, 792 to 1311 px the rail form, from 1312 px the desktop form.
 * Breaks are in px on purpose (a larger text size must not flip a wide window to the phone form). */
/** Navigation: below this width the phone form is used (not used on desktop; kept for the window-size rule). */
export const NAV_FORM_PHONE_BELOW = 792;
/** Navigation: from this width the desktop form is used (side list). */
export const NAV_FORM_DESKTOP_FROM = 1312;
