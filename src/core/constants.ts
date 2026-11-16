/** Constants of the core interface. A leaf (type-only imports): core/api.ts re-exports them; an implementation imports
 *  them from here, never from api.ts (no run-time cycle) and never as a copy. */
import type { JobAction, StashSettings } from "./api";
import type { PLUGIN_ID } from "../loader";

/** Stash's own settings the plugin reads (StashSettings): the value of a key MISSING from a good answer. A FAILED read is
 *  not this: it means play reporting off (trackActivity false) until a good read says on (review B5). */
export const STASH_SETTING_DEFAULTS: StashSettings = {
  trackActivity: true,
  minimumPlayPercent: 0,
};

/**
 * The Android app's settings that are NOT ported (scope correction 1, item 4): their app default as a constant, only
 * for things that are built (the search history, suggestions, pull to refresh and amber buttons are not).
 * Source: StashTV-Flutter lib/features/settings/catalog/settings_catalog_app.dart (default of each AppFieldDef) and
 * BACKEND-CONTRACT 10 (homePreviews). Readers use these; nothing stores them.
 */
export const APP_DEFAULTS = {
  /** Browse page size (catalog 'pageSize' 24). */
  pageSize: 24,
  /** Gallery images per page (DATA-CONTRACT "Where each setting comes from": 6 under 600 px, 9 from 600 px; the web
   *  page uses the desktop value 9). */
  galleryImagesPerPage: 9,
  /** Organized badge on cards ('showOrganizedBadge' false). */
  showOrganizedBadge: false,
  /** Home previews on ('homePreviews' 0 = On). */
  homePreviews: true,
  /** Preload next videos: Normal ('preloadNext' 1). */
  preloadNext: 1 as 0 | 1 | 2,
  /** Right arrow / right-third double click skip, seconds ('skipForwardSeconds' 10). */
  skipForwardSeconds: 10,
  /** Left arrow / left-third double click skip, seconds ('skipBackSeconds' 10). */
  skipBackSeconds: 10,
  /** Save play history ('savePlayHistory' true); with it, Stash's trackActivity alone gates play reporting. */
  savePlayHistory: true,
} as const;

/** BACKEND-CONTRACT section 10: the contract version this code is built for. */
export const BACKEND_CONTRACT = 1;

/**
 * The job identifiers (BACKEND-CONTRACT 1.1 (b)): the `description` the browser passes to runPluginTask, exactly
 * `toasty-stash:<action>` (PLUGIN_ID, then the action; the type ties each value to PLUGIN_ID). A job matches when its
 * description ENDS with it (Stash stores "Running plugin task: <description>"). Identifiers, not wording: never from a
 * strings table, never translated. They replace the withdrawn description texts ("Toasty: building library copy" ...).
 * Tasks-page jobs are never matched.
 */
export const JOB_IDENTIFIERS = {
  build: "toasty-stash:build",
  incremental: "toasty-stash:incremental",
  verify: "toasty-stash:verify",
} as const satisfies { readonly [A in JobAction]: `${typeof PLUGIN_ID}:${A}` };

/**
 * Every browser-storage (localStorage) key the backend contract names, in one place. The variable parts follow the
 * prefix exactly as written; nothing else of ours may start with these prefixes.
 *  job        BACKEND-CONTRACT 1.1: `toasty.job.<server>.<action>` = JobStorageValue; shared by the tabs; removed when
 *             the outcome is known or after the 15-minute forgetting (1.4).
 *  queue      6.7: one key per queued edit, `toasty.q.<server>.<created_ms as 13 digits>.<tab id>.<seq as 6 digits>` =
 *             PendingEntry; written once, only deleted. Key order is queue order.
 *  queueFail  6.7 (N4, ruling 1): `toasty.qf.<the entry key without "toasty.q.">` = { n, last_ms }; deleted with its entry.
 *  lastPing   1.1 names it as shared by all tabs (its value is defined in 1.5).
 *  buildRoomOff  the shell's own key (BuildStatus.tsx writes, TopStrip.tsx reads): `toasty.buildroomoff.<server>` = "1" while the backend is unavailable or old (no room kept for the build text).
 *  copyDone / indexUpdate  D-02's own keys (index.ts): `toasty.copydone.<server>` = "1" (the first copy was complete, never cleared); `toasty.indexupd.<server>` = ms of the last finished update.
 *  tabMessage / lock / storeCopy  ST-01's own keys (tabs.ts channel fallback and lease, store.ts local copy).
 */
export const STORAGE_KEYS = {
  jobPrefix: "toasty.job.",
  queuePrefix: "toasty.q.",
  queueFailPrefix: "toasty.qf.",
  lastPing: "toasty.lastPing",
  tabMessagePrefix: "toasty.tabmsg.",
  lockPrefix: "toasty.lock.",
  storeCopyPrefix: "toasty.st.",
  copyDonePrefix: "toasty.copydone.",
  indexUpdatePrefix: "toasty.indexupd.",
  buildRoomOffPrefix: "toasty.buildroomoff.",
} as const;

/** The kind of the one batched passive edit (core/api.ts, the batching rule above PassiveEditData). */
export const PASSIVE_EDIT_KIND = "passive";

/** BACKEND-CONTRACT 1.4: the largest keep-alive request body, UTF-8 bytes. */
export const BEACON_MAX_BODY_BYTES = 60_000;
