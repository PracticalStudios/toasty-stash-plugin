// The texts that only the web plugin shows (W0-WORDS). The app's own texts are in strings.ts (generated, never edited);
// this file holds only what that table does not have, plus web versions that REPLACE an app text on the web (listed in
// ref/STRINGS-WEB.md, section "App texts replaced on the web"). Every key starts with "web" so it never collides with an
// app key. Why each wording: ref/STRINGS-WEB.md. English only, like the app.
//
// Use tw() exactly like t():
//   tw("webCrashTitle");                                                      // no parameters: no second argument
//   const r = webReasonKey(reply.code);                                        // null: no failure line, show progress
//   if (r) tw("webDataBuildFailed", { reason: r });                            // a reason KEY, never a raw message
//   tw("webDataCheckDone", { removed: 12000, added: 3 });                     // "12,000 removed, 3 added"
// Messages use the same ICU subset as the app's table (placeholders and plural forms) and are formatted by the same
// formatMessage() from strings.ts. Counts named in COUNT_PARAMS are shown with digit grouping (1,234,567), as the app's
// table does for the messages that declare a number format; the grouping is done here because the format table in
// strings.ts is private. For such a count `x`, a message may use {x} (the grouped text) and {xCount} (the number, for a
// plural form); tw supplies both from the one number the caller passes.

import { formatMessage } from "./strings";
import type { Params } from "./strings";

export const WEB_MESSAGES = {
  // --- The crash page (C-W06). The Reload button is the app's settingsReload. ---
  "webCrashTitle": "This screen stopped working",
  "webCrashBody": "The rest of Stash still works. Reload to try again.",

  // --- Notices inside the shell (C-N13, C-W10). Dismiss is the app's tasksDismiss. ---
  // Variant (a): data is still saved another way while Python does not answer (the fallback store stays).
  "webNoticeBackendDownSaved": "For you isn't personalized because Toasty Stash's Python program didn't answer. Your likes and settings are kept in Stash's settings for now.",
  // Variant (b): nothing is saved without Python.
  // The For you loading look, once the first ping got no answer in time and the backend may still be starting.
  "webForYouBackendSlow": "Toasty Stash is still starting. This can take a moment.",
  "webNoticeBackendDownNotSaved": "Toasty Stash's Python program didn't answer, so For you isn't personalized. Your changes wait in this browser until it answers.",
  // True for every cause (contract 6.7: a new change is refused once 1,000 are waiting). The queue also fills while Python
  // answers but refuses saves, so it does not say "until Python answers".
  "webNoticeQueueFull": "Too many changes are waiting in this browser, so new ones are refused until the waiting ones are saved.",
  // Contract 6.7: the soft limit of 200 waiting entries (notice "Changes are waiting to be saved"). Promises no more than
  // "sent in order": past 200 the oldest passive learning notes are dropped first.
  "webNoticeQueueWaiting": "Many changes are waiting in this browser to be saved. They are sent in order as soon as saving works again.",
  // Contract 6.7 m9: writing the stored queue or the local copy failed; the change lives only in this tab's memory.
  "webNoticeQueueNotStored": "This browser couldn't store your latest changes, so they are kept only in this tab. Keep this tab open until they are saved, or they will be lost.",
  // Contract 6.7 (N4): shown once for each dropped change (`C-W-DROPPED`).
  "webNoticeDropped": "One change could not be saved, so it was discarded. The changes after it are still being sent.",
  // Shared by both variants: what to do.
  "webNoticeBackendHint": "Install Python 3 on the computer that runs Stash. If it is already installed, enter the full path to the Python program in Stash's Settings > System (Python executable path). Then reload.",
  // Variant (a) only.
  "webNoticeStorageFull": "New changes can't be saved: Stash's settings have no room left. They wait in this browser until Python runs where Stash runs; then reload.",
  // Variant (a) only.
  "webNoticeMoved": "Python is running again. What you saved while it wasn't is now in use.",
  "webNoticeOldChanges": "Some changes from more than a year ago were never saved, so they were discarded.",
  "webNoticeUpdated": "Toasty Stash was updated. Reload to finish the update.",
  // A document was saved by a newer version of Toasty Stash: a reload fixes it.
  "webNoticeNewerDocument": "Your data was saved by a newer version of Toasty Stash. Reload to use it; until then, your changes wait in this browser.",
  // The data file is newer than the Python part (code user_store_newer): the plugin must be updated; writes are refused.
  "webNoticeNewerPlugin": "Your data was saved by a newer version of Toasty Stash. Update Toasty Stash in Stash's Settings > Plugins; until then, changes can't be saved.",
  "webNoticeDeletedElsewhere": "Your Toasty Stash data was deleted. Likes, hidden cards and what For you learned start fresh.",
  "webNoticeDataReset": "Toasty Stash's saved data was damaged and had to be reset. A copy of the damaged file was kept.",
  "webNoticeReadOnly": "Toasty Stash can't save: its folder on the Stash server is read-only.",
  // Replaces the app's connectionServerTooOld on the web ("the server" is the phone app's view).
  "webNoticeStashTooOld": "Stash {found} is too old. Update Stash to {minimum} or newer.",

  // --- The watch and Reels sound and volume words ---
  // The watch page's volume slider (the app has no volume slider; desktop form of G-WATCH-010).
  "webWatchVolume": "Volume",
  // The watch player's row: the theater button (design 2.11: "Theater (T)"; the key suffix is the pointer group's).
  "webWatchTheater": "Theater",
  // The watch player's text flash (design 2.7): the changes the user cannot see. "Muted" is the app's playerMuted; the autoplay lines are the app's.
  "webWatchFlashVolume": "Volume {percent} %",
  "webWatchFlashCaptionsOn": "Captions on",
  "webWatchFlashCaptionsOff": "Captions off",
  "webWatchFlashSpeed": "Speed {rate}x",
  "webWatchFlashFill": "Zoom to fill",
  "webWatchFlashFit": "Fit to window",
  // The gear window's Quality list (the sources Stash's server offers; the row's title is the app's playerSettingsQuality, the labels are the server's own and never translated).
  "webQualityFailed": "Failed",
  "webQualityNotYet": "Not available yet",
  // The theater button while theater is on (design 5: the glyph flips).
  "webWatchDefaultView": "Default view",

  // Play all with suggestions (watch page): the suggestions' heading, the list's open and close, and the name of a list whose page has none.
  "webPlayAllSuggestions": "Suggestions",
  "webPlayAllShow": "Show the list",
  "webPlayAllHide": "Hide the list",
  "webPlayAllScenes": "Scenes",

  // --- Reels (C-W12, C-W13, C-W15, desktop hint of C-R11 to C-R13). Previous and Next are the app's playerPrevious and playerNext. ---
  "webRailLabel": "Reel controls",
  // The Sort by button's name for a sort that has no direction (Random, For you): "Sort by: Random" (the app says "Sort by: Random, Random").
  "webSortA11yNoOrder": "Sort by: {sort}",
  // Home's Sort window (decision page home-chip-sort.html): the order row of a text sort, and the row that opens the full list.
  "webHomeSortAz": "A to Z",
  "webHomeSortZa": "Z to A",
  "webHomeSortMore": "More sorts",
  "webRailFill": "Fill the screen",
  "webRailFit": "Fit to screen",
  "webScrollLeft": "Scroll left",
  "webScrollRight": "Scroll right",

  // --- The image viewer's Previous and Next edge buttons (IV-07; the prototype's labels; the app swipes, it has no such buttons). ---
  "webViewerPrevious": "Previous image",
  "webViewerNext": "Next image",

  // --- The image viewer's top bar (owner 2026-11-19): the two views of a gallery as chips and the sort chip. ---
  "webViewerViews": "Gallery views",
  "webViewerViewGrid": "Gallery",
  "webViewerViewSingle": "Single image",
  "webViewerSortChip": "Sort",

  // --- Navigation (C-N04, C-N05, C-N12). Stash's own entries and sections (Settings, Statistics, Help, Donate, New, Log out,
  // Scenes ... Tags) take their labels from Stash's own language strings at run time: no key of ours copies them
  // (message ids in ref/STRINGS-WEB.md). ---
  // The menu button (scope item 17: the side list is open or minimized; minimized leaves nothing on the page). Its name is
  // "Menu" in both states (also the backdrop of the narrow form).
  "webNavMenuButton": "Menu",
  // Home, Reels and Feed in the side list: the app's own names (its keys navHome, navReels, navFeed), repeated here
  // because the navigation loads on every Stash page and must not pull in the app's whole strings table.
  "webNavHome": "Home",
  "webNavReels": "Reels",
  "webNavFeed": "Feed",
  "webNavForYou": "For you",
  // A file of ours that a page open before an update asks for is gone (src/ui/staleChunk.ts): the toast and its action.
  "webReloadToast": "This page needs a reload",
  "webReloadAction": "Reload",
  // The Stash login ended while the page was open (src/ui/sessionNotice.ts): the notice and its way to Stash's login page.
  "webSessionEnded": "You're signed out of Stash",
  "webSessionSignIn": "Sign in",
  // An address under /plugins/toasty/ that is none of ours (src/shell/NotFound.tsx): title, line and the way Home.
  "webNotFoundTitle": "This page doesn't exist",
  "webNotFoundBody": "The address may be mistyped or out of date.",
  "webNotFoundHome": "Go to Home",
  // The side list entry of the Saved screen (Watch later and playlists; the app's playlistSavedTitle), repeated here for the same reason.
  "webNavSaved": "Saved",
  // The side list entry of the plugin's own settings screen (owner 2026-11-19); also the screen's tab title.
  "webSettings": "Toasty settings",
  // The logo's link name; the gear's name while Stash has jobs running ({name} is Stash's own label for Settings).
  "webNavHomeLink": "Toasty Stash, go to Home",
  "webNavTasksRunning": "{name}, tasks running",
  // the last row of a card's right-click menu (cards are real links; prototype notes item 25)
  "webMenuOpenNewTab": "Open in new tab",
  // the first row of a search result's video menu (the app's wording, D260 Q3)
  "webPlayFromHere": "Play from here",
  "webPageTitle": "{screen} · Toasty Stash",

  // --- Search: the field in the top strip, the results page, the row of links to Stash's list pages (the kind is Stash's
  // own label for it). The field's hint is the app's searchHintLibrary. ---
  "webSearchSeeAllInStash": "Search {kind} in Stash",
  "webSearchNoResults": "No videos match “{query}”. Try different words.",
  "webSearchLibrary": "Search",

  // --- Texts for plugin/toasty-stash.yml: the two switches (C-W07) and the name and description of every plugin task, as
  // Stash shows them on Settings > Tasks and in Settings > Plugins. The .yml cannot call tw(): the skeleton's author
  // copies these into it. (Scope correction 1: data actions are plugin tasks, not a settings page.) ---
  "webPluginKeepTopBarName": "Keep Stash's top bar",
  "webPluginKeepTopBarDesc": "Shows Stash's own top bar as well as the Toasty Stash navigation. Turn this on if that navigation doesn't work.",
  "webPluginKeepLookName": "Keep Stash's own look",
  "webPluginKeepLookDesc": "Only Toasty Stash's screens are restyled; Stash's own pages keep their usual look.",
  "webPluginTaskBuildName": "Rebuild Toasty Stash library copy",
  "webPluginTaskBuildDesc": "Builds the library copy again. No videos are copied. Result in Settings > Logs.",
  "webPluginTaskUpdateName": "Update Toasty Stash library copy",
  "webPluginTaskUpdateDesc": "Adds what changed in Stash since the last update. Result in Settings > Logs.",
  "webPluginTaskVerifyName": "Check Toasty Stash library copy",
  "webPluginTaskVerifyDesc": "Checks the library copy against Stash and repairs it. Result in Settings > Logs.",
  "webPluginTaskImportPreviewName": "Preview Stash Feed import into Toasty Stash",
  "webPluginTaskImportPreviewDesc": "Lists what a Stash Feed import would do. Changes nothing. Result in Settings > Logs.",
  "webPluginTaskImportName": "Import Stash Feed data into Toasty Stash",
  "webPluginTaskImportDesc": "Imports likes, learning and Feed settings from Stash Feed. Parts you already have are skipped. Result in Settings > Logs.",
  "webPluginTaskReplaceName": "Replace Toasty Stash data with Stash Feed data",
  "webPluginTaskReplaceDesc": "Replaces your likes, learning and Feed settings with Stash Feed's. Can't be undone. Result in Settings > Logs.",
  "webPluginTaskDeleteName": "Delete all Toasty Stash data",
  "webPluginTaskDeleteDesc": "Deletes all Toasty Stash data. Your Stash library is not touched. Can't be undone. Nothing is deleted while the library copy is being updated. Result in Settings > Logs.",

  // --- Desktop wordings that replace app texts about touch (see the replacement table) ---
  "webReelsFilterChipA11y": "{kind}: {name}. Click to edit.",

  // --- App texts the web words differently (launch look pass, 2026-12-22; src/ui/registerAppText.ts puts them in place of
  // the app's keys; ref/STRINGS-WEB.md "App texts replaced on the web"). ---
  "webRetry": "Try again",
  "webDetails": "Details",
  "webForYouPausedNote": "Likes and Not for me made while paused count when you resume.",
  "webForYouResetConfirm": "Sliders, mixes and learned picks reset. Likes, Not for me and hidden cards stay.",
  "webForYouNeverIntro": "Never shown in For you, Reels, the Feed or Up next. Search and Stash's pages still show them.",
  "webReelsFilterBlock": "“{name}” applies as one block. Edit it on Stash's Scenes page.",
  "webFilterUnsupportedNote": "Toasty Stash can't read this saved criterion. It's kept on save but not applied.",
  "webPlaylistsEmpty": "No playlists yet",

  // --- The first-load line (Home, Feed, Reels): the library copy is being built. Counts are grouped. Two texts by build
  // step, as the app's first-load texts. ---
  "webStatusBuildingVideos": "{totalCount, plural, =1{Building the library copy: {done} of 1 video} other{Building the library copy: {done} of {total} videos}}",
  "webStatusBuildingGalleries": "{totalCount, plural, =1{Building the library copy: {done} of 1 gallery} other{Building the library copy: {done} of {total} galleries}}",

  // --- The library copy inside the screens: the first-load line while the step is "names", a failed build, and the
  // Feed sheet's check (the running and done lines replace the app's feedVerifying and feedVerifyDone) ---
  "webDataBuildRunning": "Building the library copy…",
  // Our build job waits behind other Stash jobs (contract 1.1: READY in Stash's queue). Nothing is being built yet.
  "webStatusBuildQueued": "Waiting for other Stash jobs to finish before building the library copy…",
  // The two generic endings of our build job (contract 1.1, 5.7 c); a screen opens another build the next time it opens.
  "webStatusBuildEnded": "The library copy could not be built. Stash's Settings > Logs page may say why. Toasty Stash tries again the next time you open Home, Feed or Reels.",
  "webStatusBuildStopped": "Building the library copy was stopped. Toasty Stash starts it again the next time you open Home, Feed or Reels.",
  "webDataBuildFailed": "Couldn't build the library copy: {reason}",
  "webDataCheckRunning": "Checking the library copy…",
  "webDataCheckDone": "Library copy checked: {removed} removed, {added} added",

  // --- The build indicator (C-N12, INDEX-PROGRESS-DESIGN section 2): lead = line 1, count and sentence = line 2, short =
  // the narrow form. The percent's "·" is drawn by the style sheet, not here. The old webStatus* and webData* texts above stay
  // until their screens stop using them. ---
  "webBuildLeadQueued": "Waiting to build the library copy",
  "webBuildLeadBuilding": "Building the library copy",
  "webBuildLeadReady": "Library copy ready",
  "webBuildLeadFailed": "Couldn't build the library copy",
  "webBuildLeadStopped": "The library copy build was stopped",
  "webBuildPercent": "{percent}%",
  "webBuildCountVideos": "{totalCount, plural, =1{{done} of 1 video.} other{{done} of {total} videos.}}",
  "webBuildCountGalleries": "{totalCount, plural, =1{{done} of 1 gallery.} other{{done} of {total} galleries.}}",
  "webBuildSoFarVideos": "{doneCount, plural, =1{1 video so far.} other{{done} videos so far.}}",
  "webBuildSoFarGalleries": "{doneCount, plural, =1{1 gallery so far.} other{{done} galleries so far.}}",
  "webBuildLogsHint": "Stash's Settings > Logs page may say why.",
  "webBuildShortQueued": "Waiting",
  "webBuildShortBuilding": "Building",
  "webBuildShortReady": "Ready",
  "webBuildShortFailed": "Build failed",
  "webBuildShortStopped": "Build stopped",
  "webBuildTryAgain": "Try again",
  "webBuildTryAgainNamed": "{lead}. Try again",

  // --- The Feed's toolbar, states and info sheet: texts the app has no key for (it types them or leaves the control unnamed) ---
  "webFeedFilterWithCount": "{filtersCount, plural, =1{Filter feed, 1 filter applied} other{Filter feed, {filters} filters applied}}",
  "webFeedModeGroup": "Show",
  // the spoken name of the list of filter fields in the Reels filter window (the app leaves the list unnamed)
  "webReelsFilterNavLabel": "Filters",
  "webFeedOfflineLabel": "Offline",
  "webSizeBytes": "{value} B",
  "webSizeKB": "{value} KB",
  "webSizeMB": "{value} MB",
  "webSizeGB": "{value} GB",
  "webSizeTB": "{value} TB",
  "webResolutionValue": "{width} × {height}",

  // --- The Feed settings sheet (C-F44): web versions of four app texts that say "index" ---
  "webFeedSettingsLibraryHeading": "Library copy",
  "webFeedColumnsLabel": "Columns",
  "webFeedColumnsOne": "1 column",
  "webFeedColumnsTwo": "2 columns",
  "webFeedWidthLabel": "Feed width",
  "webFeedWidthNarrow": "Narrow",
  "webFeedWidthStandard": "Standard",
  "webFeedWidthWide": "Wide",
  "webFeedWidthWider": "Wider",
  "webFeedVerifyAction": "Check the library copy",
  "webFeedVerifyFailed": "Couldn't check the library copy",
  "webFeedVerifyFailedReason": "Couldn't check the library copy: {reason}",
  // The row's other states (contract 5.4): waiting behind other Stash jobs, ended with no result, stopped. Running is
  // webDataCheckRunning and done is webDataCheckDone.
  "webFeedVerifyQueued": "Waiting for other Stash jobs to finish before checking the library copy…",
  "webFeedVerifyEnded": "Couldn't check the library copy. Stash's Settings > Logs page may say why.",
  "webFeedVerifyStopped": "The check was stopped.",

  // --- Log lines of the tasks (contract 5.7 a). The Python side writes these to Stash's log, where the user reads them on
  // Stash's Settings > Logs page. One key per event; the event names are the contract's. {task} is the task's name as the
  // manifest shows it (the webPluginTask*Name text); a "pass", "part" or "reason" is the KEY of a text below, given as the
  // webLogPass*, webLogPart* or webLogReason* key (never free text); "counts" is the text of a webLogCounts* key. ---
  // task_started
  "webLogTaskStarted": "“{task}” started.",
  // pass_started (the pass names are the build's three passes, 5.1; 5.7 names no others)
  "webLogPassStarted": "{pass}: started ({total} in all).",
  "webLogPassStartedUnknown": "{pass}: started (the total is not known yet).",
  "webLogPassNames": "Names of tags and performers",
  "webLogPassScenes": "Scenes",
  "webLogPassGalleries": "Galleries",
  // task_finished, one per task
  "webLogTaskFinishedBuild": "“{task}” finished. Scenes stored: {scenes}. Galleries stored: {galleries}.",
  "webLogTaskFinishedUpdate": "“{task}” finished. Scenes changed: {scenes}. Galleries changed: {galleries}. Tag and performer names changed: {names}. Plays synced: {plays}.",
  "webLogTaskFinishedVerify": "“{task}” finished. Scenes in Stash: {stashScenes}. Galleries in Stash: {stashGalleries}. Scenes in the library copy: {copyScenes}. Galleries in the library copy: {copyGalleries}. Removed from the library copy (no longer in Stash): {removed}. Added to it: {added}.",
  "webLogTaskFinishedDelete": "“{task}” finished. Toasty Stash's data was deleted, and it starts again with empty data. Files removed: {removed} ({names}).",
  // delete_all_data, `not_removed` (6.3, warning): kept copies of damaged data that were in use; the reply was still ok.
  "webLogDeleteNotRemoved": "{filesCount, plural, =1{One leftover file from an earlier repair of damaged data is in use by another program, so it was not removed: {names}. Everything else was deleted. Run this task again later to remove it.} other{{files} leftover files from an earlier repair of damaged data are in use by another program, so they were not removed: {names}. Everything else was deleted. Run this task again later to remove them.}}",
  "webLogTaskFinishedImport": "“{task}” finished.",
  "webLogTaskFinishedPreview": "“{task}” finished. Nothing was changed.",
  // import_preview_doc (one line per part; the action decides the key) and import_done_doc
  "webLogPartLikes": "Likes",
  "webLogPartLearning": "Learning",
  "webLogPartFeedSettings": "Feed settings",
  "webLogCountsLikes": "liked: {liked}, not for me: {notForMe}",
  "webLogCountsLearning": "tags learned: {tags}, performers: {performers}, studios: {studios}; Feed interactions: {interactions}; recently shown: {shown}",
  "webLogCountsFeedSettings": "{settingsCount, plural, =1{1 setting} other{{settings} settings}}",
  "webLogPreviewImport": "{part}: would be imported ({counts}).",
  "webLogPreviewReplace": "{part}: would replace what Toasty Stash has ({counts}).",
  "webLogDoneImport": "{part}: imported ({counts}).",
  "webLogDoneReplace": "{part}: replaced ({counts}).",
  // the two skipped lines are shared by the preview and the import (import_preview_doc and import_done_doc)
  "webLogDocSkipNotEmpty": "{part}: skipped, because Toasty Stash already has some. To import it anyway, run “Replace Toasty Stash data with Stash Feed data”, which replaces your likes, learning and Feed settings.",
  "webLogDocSkipNothing": "{part}: skipped, because Stash Feed has none.",
  // not named in 5.7; 6.4 says the log lists the paths tried
  "webLogAddonPathsTried": "Looked for Stash Feed's data in: {paths}.",
  // task_failed (reason chosen from the error code) and its one variant for a bad argument
  "webLogTaskFailed": "“{task}” failed: {reason}.",
  "webLogTaskFailedArgument": "“{task}” could not run because a value in Toasty Stash's plugin file is not valid ({argument}). Nothing was changed. If this keeps happening, reinstall Toasty Stash.",
  // the task's own closing line came first; only the note of its result could not be saved (5.7)
  "webLogRecordNotSaved": "Toasty Stash couldn't save the result of “{task}”: {reason}.",
  "webLogReasonStashUnreachable": "Toasty Stash couldn't reach Stash; run this task again in a few minutes",
  "webLogReasonBusy": "Toasty Stash's data was busy; run this task again in a few minutes",
  "webLogReasonNewer": "your saved data is newer than this version of Toasty Stash; update Toasty Stash in Stash's Settings > Plugins",
  "webLogReasonConflict": "Toasty Stash's data was being saved at the same moment, so nothing was changed; run this task again",
  "webLogReasonAddonNotFound": "Stash Feed's data wasn't found, so nothing was changed",
  "webLogReasonAddonUnreadable": "Stash Feed's data couldn't be read, so nothing was changed",
  "webLogReasonGeneric": "something went wrong; to see why, set Stash's log level to Debug and run this task again",
  // lease_busy (warning): another operation is changing the library copy; the task did nothing
  "webLogLeaseBusy": "“{task}” did not run, because Toasty Stash is updating its library copy right now (it does this by itself while its screens are open). Nothing was changed. Run it again in a few minutes.",
  "webLogLeaseBusyDelete": "“{task}” did not run, because Toasty Stash is updating its library copy right now (it does this by itself while its screens are open). Nothing was deleted. Run it again in a few minutes.",
  // update_skipped (info) and update_needs_build (warning), Update task only
  "webLogUpdateSkipped": "“{task}” did not run, because the library copy was updated less than 2 minutes ago. Nothing needs doing.",
  "webLogUpdateNeedsBuild": "“{task}” did not run, because there is no library copy yet. Run “{buildTask}” first.",

  // --- Plain reasons for the "Couldn't ..." lines (the backend's own message is never shown). Lower-case
  // fragments, like the app's failureReason texts. webReasonKey() maps an error code to one of these. ---
  "webReasonStashUnreachable": "Toasty Stash couldn't reach Stash",
  "webReasonBusy": "Toasty Stash was busy; reload in a moment to try again",
  "webReasonUnavailable": "Toasty Stash's Python program didn't answer",
  "webReasonNewer": "Toasty Stash's saved data is newer than its Python program",
  "webReasonOutdated": "Toasty Stash was updated; reload and try again",
  "webReasonGeneric": "something went wrong",

  // --- The gallery page (GV-01). Each text is the app's English value; the comment names the app's key. ---
  "webGalleryMore": "More", // imageMore
  "webGalleryDetails": "Details", // sceneCardDetails
  "webGalleryNoImages": "This gallery has no images", // galleryImagesEmpty
  "webGalleryWriteOffline": "Couldn't save", // browseWriteOffline
  "webGalleryAddChapterHere": "Add chapter here", // galleryAddChapterHere
  "webGallerySortServerDefault": "Default order", // browseSortServerDefault
  "webGallerySortUseAsDefault": "Use as default", // gallerySortUseAsDefault
  "webGallerySortImages": "Sort images", // imageSortTitle
  "webGallerySortBy": "Sort by", // browseSortBy
  "webGalleryScenes": "Scenes", // browseKindScenes
  "webGalleryImages": "Images", // browseKindImages
  "webGalleryChapters": "Chapters", // galleryChapters
  "webGalleryAddChapter": "Add chapter", // galleryAddChapter
  "webGalleryTags": "Tags", // entityTags
  "webGalleryPerformers": "Performers", // editFieldPerformers
  "webGalleryOrganized": "Organized", // browseSortOrganized
  "webGalleryLinks": "Links", // editFieldUrls
  "webGalleryFileInfo": "File info", // sceneSectionFiles
  "webGalleryDefault": "Default", // gallerySortIsDefault
  "webGalleryCustomFields": "Custom fields", // editFieldCustomFields
  "webGalleryAddTag": "Add tag", // cardMenuAddTag
  "webGalleryAbout": "About", // sceneSectionAbout
  "webGalleryRemoveFromGallery": "Remove from gallery", // galleryRemoveImage
  "webGalleryRemovedFromGallery": "Removed from gallery", // galleryImageRemoved
  "webGalleryAddedBack": "Added back", // galleryImageRestored
  "webGalleryRatingSaved": "Rating saved", // sceneRatingSaved
  "webGalleryRatingRestored": "Rating restored", // sceneRatingRestored
  "webGalleryRatingCleared": "Rating cleared", // sceneRatingCleared
  "webGalleryRatingFailed": "Couldn't save rating", // sceneRatingFailed
  "webGalleryChapterStart": "Starts at image", // galleryChapterImageLabel
  "webGalleryChapterRange": "1 to {max}", // galleryChapterImageRange
  "webGalleryChapterSaved": "Chapter saved", // galleryChapterSaved
  "webGalleryChapterSemantic": "Chapter {title}, from image {index}", // galleryChapterSemantic
  "webGalleryImageN": "Image {index}", // galleryChapterStart
  "webGalleryEditChapter": "Edit chapter", // galleryEditChapter
  "webGalleryDeleteChapter": "Delete chapter", // galleryDeleteChapter
  "webGallerySetCover": "Set as cover", // gallerySetCover
  "webGalleryCoverSet": "Cover set", // galleryCoverSet
  "webGalleryCoverRestored": "Cover restored", // galleryCoverRestored
  "webGalleryCoverReset": "Cover reset", // galleryCoverReset
  "webGalleryLoading": "Loading", // adminLoading
  "webGalleryLoadingKind": "Loading {kind}", // entityLoading
  "webGalleryUndo": "Undo", // settingsUndo
  "webGalleryNoServer": "No server connected", // settingsNoServerTitle
  "webGalleryNotFoundBody": "It may have been deleted or merged.", // entityNotFoundBody
  "webGalleryMoreCount": "+{count}", // sceneMoreTags
  "webGallerySortSemantics": "Sort: {order}, {direction}", // gallerySortSemantics
  "webGallerySortAz": "A–Z", // gallerySortAz
  "webGallerySortZa": "Z–A", // gallerySortZa
  "webGalleryOpenPostsIn": "Gallery posts open in", // settingsFeedGalleryOpenLabel
  // Plugin-only words (no app key): the gallery's Refresh button, its link to Stash, and the close button.
  "webGalleryOpenInStash": "Open in Stash",
  "webGalleryClose": "Close",
  // The watch page's scene controls (More menu, pickers, the + chips): plugin-only words. Row names follow Stash's own scene menu.
  "webSceneMenuThisScene": "This scene",
  "webSceneMenuThisMoment": "This moment",
  "webSceneMenuMaintenance": "Maintenance",
  "webSceneMenuAddTag": "Add tag…",
  "webSceneMenuAddPerformer": "Add performer…",
  "webSceneMenuChangeStudio": "Change studio…",
  "webSceneMenuAddGallery": "Add to gallery…",
  "webSceneMenuAddGroup": "Add to group…",
  "webSceneMenuAddMarker": "Add marker at {time}",
  "webSceneMenuCover": "Cover from this frame",
  "webSceneMenuRescan": "Rescan",
  "webSceneMenuGenerate": "Generate…",
  "webSceneMenuMerge": "Merge…",
  "webSceneMenuDelete": "Delete scene…",
  "webSceneAddTagChip": "+ Add tag",
  "webSceneAddPerformerChip": "+ Add performer",
  "webScenePickTitleTag": "Add tags",
  "webScenePickTitlePerformer": "Add performers",
  "webScenePickTitleStudio": "Change studio",
  "webScenePickTitleGallery": "Add to galleries",
  "webScenePickTitleGroup": "Add to groups",
  "webSceneSavedTag": "Tags updated",
  "webSceneSavedPerformer": "Performers updated",
  "webSceneSavedStudio": "Studio updated",
  "webSceneSavedGallery": "Galleries updated",
  "webSceneSavedGroup": "Groups updated",
  "webScenePickAll": "All",
  "webSceneEditFailed": "Couldn't save the change",
  "webSceneOrganizedOn": "Marked as organized",
  "webSceneOrganizedOff": "Marked as not organized",
  "webSceneRescanStarted": "Rescan started",
  "webSceneRescanFailed": "Couldn't start the rescan",
  // The watch page's scene-action windows (Add marker, Generate, Merge, Delete).
  // --- Add marker ---
  "webActMarkerTitle": "Add marker at {time}",
  "webActMarkerTagLabel": "Primary tag",
  "webActMarkerTagPlaceholder": "Search tags",
  "webActMarkerNameLabel": "Title (optional)",
  "webActMarkerNoTags": "No tags found",
  "webActMarkerChangeTag": "Change tag",
  "webActMarkerSave": "Save marker",
  "webActMarkerSaved": "Marker added at {time}",
  "webActMarkerFailed": "Couldn't add the marker",
  "webActMarkerUndone": "Marker removed",
  "webActMarkerUndoFailed": "Couldn't remove the marker",
  // --- Delete ---
  "webActDeleteTitle": "Delete this scene?",
  "webActDeleteFile": "Also delete the file",
  "webActDeleteConfirm": "Delete",
  "webActDeleted": "Scene deleted",
  "webActDeleteFailed": "Couldn't delete the scene",
  // --- Generate ---
  "webActGenerateTitle": "Generate",
  "webActGenerateCovers": "Covers",
  "webActGeneratePreviews": "Previews",
  "webActGenerateImagePreviews": "Animated image previews",
  "webActGenerateMarkerImagePreviews": "Marker animated image previews",
  "webActGenerateMarkerScreenshots": "Marker screenshots",
  "webActGenerateTranscodes": "Transcodes",
  "webActGenerateSprites": "Scrubber sprites",
  "webActGenerateMarkers": "Markers",
  "webActGeneratePhashes": "Perceptual hashes",
  "webActGenerateHeatmaps": "Interactive heatmaps and speeds",
  "webActGenerateOverwrite": "Overwrite existing files",
  "webActGenerateStart": "Generate",
  "webActGenerateStarted": "Generate started",
  "webActGenerateFailed": "Couldn't start Generate",
  // --- Merge ---
  "webActMergeTitle": "Merge other scenes into this one",
  "webActMergeSearchPlaceholder": "Search scenes",
  "webActMergeNoScenes": "No scenes found",
  "webActMergeChosen": "{count, plural, one {# scene chosen} other {# scenes chosen}}",
  "webActMergeNext": "Next",
  "webActMergeBack": "Back",
  "webActMergeConfirmTitle": "{count, plural, one {Merge this scene in?} other {Merge these # scenes in?}}",
  "webActMergeConfirmBody": "This scene keeps its own details. The files, play history and O history of the chosen scenes are added to it, and the chosen scenes are removed from Stash.",
  "webActMergeStart": "Merge",
  "webActMerged": "Scenes merged",
  "webActMergeFailed": "Couldn't merge the scenes",
  "webActMergeUntitled": "Untitled scene",
  // --- Shared ---
  "webActSearchFailed": "Couldn't search",
  "webActCancel": "Cancel",
  "webActUndo": "Undo",
  "webActLoading": "Loading",
  // --- Deleting a playlist (the app keeps these as constants in delete_playlist_flow.dart:12-20; owner 2026-11-19 playlists). ---
  "webPlaylistDeleteTitle": "Delete playlist ''{name}''?",
  "webPlaylistDeleteAction": "Delete playlist",
  "webPlaylistDeleteBody": "The videos stay in your library.",
  "webPlaylistDeleteConfirm": "Delete",
  "webPlaylistDeleted": "Deleted ''{name}''",
  "webPlaylistDeleteFailed": "Playlist deletion was not confirmed.",
} as const;

export type WebStringKey = keyof typeof WEB_MESSAGES;
export type WebReasonKey = Extract<WebStringKey, `webReason${string}`>;
export type WebLogReasonKey = Extract<WebStringKey, `webLogReason${string}`>;
export type WebLogPassKey = Extract<WebStringKey, `webLogPass${"Names" | "Scenes" | "Galleries"}`>;
export type WebLogPartKey = Extract<WebStringKey, `webLogPart${string}`>;

// The parameters of every key that has any. A key not listed here takes none. tools check that the list and the texts agree.
// A "reason" is a reason KEY (WebReasonKey), never free text. Counts are numbers; tw groups the digits.
export interface WebStringParams {
  "webActMarkerTitle": { "time": string };
  "webActMarkerSaved": { "time": string };
  "webActMergeChosen": { "count": number };
  "webActMergeConfirmTitle": { "count": number };
  "webSceneMenuAddMarker": { "time": string };
  "webSortA11yNoOrder": { "sort": string };
  "webNoticeStashTooOld": { "found": string; "minimum": string };
  "webWatchFlashVolume": { "percent": string };
  "webWatchFlashSpeed": { "rate": string };
  "webPageTitle": { "screen": string };
  "webNavTasksRunning": { "name": string };
  "webPlaylistDeleteTitle": { "name": string };
  "webPlaylistDeleted": { "name": string };
  "webReelsFilterChipA11y": { "kind": string; "name": string };
  "webReelsFilterBlock": { "name": string };
  "webSearchSeeAllInStash": { "kind": string };
  "webStatusBuildingVideos": { "done": number; "total": number };
  "webStatusBuildingGalleries": { "done": number; "total": number };
  "webBuildPercent": { "percent": number };
  "webBuildCountVideos": { "done": number; "total": number };
  "webBuildCountGalleries": { "done": number; "total": number };
  "webBuildSoFarVideos": { "done": number };
  "webBuildSoFarGalleries": { "done": number };
  "webBuildTryAgainNamed": { "lead": string };
  "webSearchNoResults": { "query": string };
  "webDataBuildFailed": { "reason": WebReasonKey };
  "webFeedVerifyFailedReason": { "reason": WebReasonKey };
  "webDataCheckDone": { "removed": number; "added": number };
  "webLogTaskStarted": { "task": string };
  "webLogPassStarted": { "pass": WebLogPassKey; "total": number };
  "webLogPassStartedUnknown": { "pass": WebLogPassKey };
  "webLogTaskFinishedBuild": { "task": string; "scenes": number; "galleries": number };
  "webLogTaskFinishedUpdate": { "task": string; "scenes": number; "galleries": number; "names": number; "plays": number };
  "webLogTaskFinishedVerify": { "task": string; "stashScenes": number; "stashGalleries": number; "copyScenes": number; "copyGalleries": number; "removed": number; "added": number };
  "webLogTaskFinishedDelete": { "task": string; "removed": number; "names": string };
  "webLogDeleteNotRemoved": { "files": number; "names": string };
  "webLogTaskFinishedImport": { "task": string };
  "webLogTaskFinishedPreview": { "task": string };
  "webLogCountsLikes": { "liked": number; "notForMe": number };
  "webLogCountsLearning": { "tags": number; "performers": number; "studios": number; "interactions": number; "shown": number };
  "webLogCountsFeedSettings": { "settings": number };
  "webFeedFilterWithCount": { "filters": number };
  "webSizeBytes": { "value": string };
  "webSizeKB": { "value": string };
  "webSizeMB": { "value": string };
  "webSizeGB": { "value": string };
  "webSizeTB": { "value": string };
  "webResolutionValue": { "width": string; "height": string };
  "webLogPreviewImport": { "part": WebLogPartKey; "counts": string };
  "webLogPreviewReplace": { "part": WebLogPartKey; "counts": string };
  "webLogDoneImport": { "part": WebLogPartKey; "counts": string };
  "webLogDoneReplace": { "part": WebLogPartKey; "counts": string };
  "webLogDocSkipNotEmpty": { "part": WebLogPartKey };
  "webLogDocSkipNothing": { "part": WebLogPartKey };
  "webLogAddonPathsTried": { "paths": string };
  "webLogTaskFailed": { "task": string; "reason": WebLogReasonKey };
  "webLogTaskFailedArgument": { "task": string; "argument": string };
  "webLogRecordNotSaved": { "task": string; "reason": WebLogReasonKey };
  "webLogLeaseBusy": { "task": string };
  "webLogLeaseBusyDelete": { "task": string };
  "webLogUpdateSkipped": { "task": string };
  "webLogUpdateNeedsBuild": { "task": string; "buildTask": string };
}

// Parameters shown as grouped counts (12,000). For each, the message may use {x} and {xCount} (see the top of the file).
const COUNT_PARAMS: Partial<Record<WebStringKey, readonly string[]>> = {
  "webStatusBuildingVideos": ["done", "total"],
  "webStatusBuildingGalleries": ["done", "total"],
  "webBuildCountVideos": ["done", "total"],
  "webBuildCountGalleries": ["done", "total"],
  "webBuildSoFarVideos": ["done"],
  "webBuildSoFarGalleries": ["done"],
  "webDataCheckDone": ["removed", "added"],
  "webLogPassStarted": ["total"],
  "webLogTaskFinishedBuild": ["scenes", "galleries"],
  "webLogTaskFinishedUpdate": ["scenes", "galleries", "names", "plays"],
  "webLogTaskFinishedVerify": ["stashScenes", "stashGalleries", "copyScenes", "copyGalleries", "removed", "added"],
  "webLogTaskFinishedDelete": ["removed"],
  "webLogDeleteNotRemoved": ["files"],
  "webLogCountsLikes": ["liked", "notForMe"],
  "webLogCountsLearning": ["tags", "performers", "studios", "interactions", "shown"],
  "webLogCountsFeedSettings": ["settings"],
  "webFeedFilterWithCount": ["filters"],
};
// Parameters that are the KEY of another text: the text of that key is put in. A value that is not a key with the given
// prefix gets the fallback (the generic reason; the first pass or part name).
const KEY_PARAMS: Partial<Record<WebStringKey, Record<string, { prefix: string; fallback: WebStringKey }>>> = {
  "webDataBuildFailed": { reason: { prefix: "webReason", fallback: "webReasonGeneric" } },
  "webFeedVerifyFailedReason": { reason: { prefix: "webReason", fallback: "webReasonGeneric" } },
  "webLogTaskFailed": { reason: { prefix: "webLogReason", fallback: "webLogReasonGeneric" } },
  "webLogRecordNotSaved": { reason: { prefix: "webLogReason", fallback: "webLogReasonGeneric" } },
  "webLogPassStarted": { pass: { prefix: "webLogPass", fallback: "webLogPassScenes" } },
  "webLogPassStartedUnknown": { pass: { prefix: "webLogPass", fallback: "webLogPassScenes" } },
  "webLogPreviewImport": { part: { prefix: "webLogPart", fallback: "webLogPartLikes" } },
  "webLogPreviewReplace": { part: { prefix: "webLogPart", fallback: "webLogPartLikes" } },
  "webLogDoneImport": { part: { prefix: "webLogPart", fallback: "webLogPartLikes" } },
  "webLogDoneReplace": { part: { prefix: "webLogPart", fallback: "webLogPartLikes" } },
  "webLogDocSkipNotEmpty": { part: { prefix: "webLogPart", fallback: "webLogPartLikes" } },
  "webLogDocSkipNothing": { part: { prefix: "webLogPart", fallback: "webLogPartLikes" } },
};

type WebParamsArgs<K extends WebStringKey> = K extends keyof WebStringParams ? [params: WebStringParams[K]] : [];

const warned = new Set<string>();

// Digit grouping, as the app's number format shows it (en: 1,234,567).
export function formatWebCount(n: number): string {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 3 }).format(n);
}

// The plain reason for a backend error code (contract 1.3). Anything not listed gets the generic reason. null means
// "show no failure line": a held lease (lease_held: a build is already running) and a reset library copy (index_reset: the
// browser starts a build) show the build's progress instead.
// The plain reason for a task's log line (task_failed), from an error code (contract 1.3). The Python side has the same
// mapping (ref/STRINGS-WEB.md, "Log lines"); `bad_request` has its own line (webLogTaskFailedArgument), not a reason.
export function webLogReasonKey(code: string | null | undefined): WebLogReasonKey {
  switch (code) {
    case "stash_unreachable": return "webLogReasonStashUnreachable";
    case "busy": return "webLogReasonBusy";
    case "user_store_newer": return "webLogReasonNewer";
    case "conflict": return "webLogReasonConflict";
    case "addon_not_found": return "webLogReasonAddonNotFound";
    case "addon_schema_unknown": return "webLogReasonAddonUnreadable";
    default: return "webLogReasonGeneric";
  }
}

/** Line 2 of a failed build (C-N12): the reason text with a capital first letter and a period ("Toasty Stash couldn't reach
 *  Stash."), or null when the code has no specific reason (generic, unknown, null): the caller then shows webBuildLogsHint. */
export function webBuildReasonSentence(code: string | null | undefined): string | null {
  const key = webReasonKey(code);
  if (key === null || key === "webReasonGeneric") return null;
  const text = WEB_MESSAGES[key];
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

export function webReasonKey(code: string | null | undefined): WebReasonKey | null {
  switch (code) {
    case "lease_held":
    case "index_reset": return null;
    case "stash_unreachable": return "webReasonStashUnreachable";
    case "busy": return "webReasonBusy";
    case "user_store_newer": return "webReasonNewer";
    case "client_too_old": return "webReasonOutdated";
    case "unavailable": return "webReasonUnavailable";
    default: return "webReasonGeneric";
  }
}

// Returns the text for a key with its placeholders filled and its plural form picked (same use as t()).
export function tw<K extends WebStringKey>(key: K, ...args: WebParamsArgs<K>): string {
  const message: string = WEB_MESSAGES[key];
  const given = ((args as unknown[])[0] ?? {}) as Record<string, unknown>;
  const params: Params = {};
  for (const name of Object.keys(given)) {
    const v = given[name];
    if (typeof v === "string" || typeof v === "number") {
      params[name] = v;
    }
  }
  for (const name of COUNT_PARAMS[key] ?? []) {
    const v = given[name];
    if (typeof v === "number" && !Number.isNaN(v)) {
      params[name] = formatWebCount(v);
      params[name + "Count"] = v;
    }
  }
  const keyParams: Record<string, { prefix: string; fallback: WebStringKey }> = KEY_PARAMS[key] ?? {};
  for (const name of Object.keys(keyParams)) {
    const { prefix, fallback } = keyParams[name];
    const r = String(given[name]);
    const ok = Object.prototype.hasOwnProperty.call(WEB_MESSAGES, r) && r.startsWith(prefix) && r !== key;
    params[name] = WEB_MESSAGES[(ok ? r : fallback) as WebStringKey];
  }
  try {
    return formatMessage(message, params, "en", key);
  } catch (err) {
    if (!warned.has(key)) {
      warned.add(key);
      console.warn("stringsWeb: cannot format " + key + " (" + String(err) + ")");
    }
    return key;
  }
}
