/** Constants of Home's interface (seam S1, interface batch 5 item 5). A leaf (no imports): home/api.ts re-exports them;
 *  an implementation imports them from here, never from api.ts and never as a copy. */

/** Cards per Home page (home_lists.dart homePageSize, home_rows.dart homeRowWindow = 20; For you asks ForYouService
 *  for this many). */
export const HOME_PAGE_SIZE = 20;

/** Cards of the saved For you page (home_snapshot.dart, 24; H4). */
export const HOME_SNAPSHOT_CARDS = 24;

/** Key prefix of the saved For you page; the key is this plus the server address (platform.baseUrl; H4). */
export const HOME_SNAPSHOT_KEY_PREFIX = "toasty.home.foryou.";
