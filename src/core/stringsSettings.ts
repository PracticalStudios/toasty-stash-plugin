// The words of the settings screen that the app's table lacks (SETTINGS-SPEC 4.6). A table of its own, NOT part of stringsWeb.ts: that one is
// read by the boot script on every Stash page, this one loads only with the settings screen (a lazy chunk). It is the merge of one small file
// per section (src/settings/words/*.ts), so two builders never edit one file. Plain {name} placeholders only.
import { APPEARANCE_WORDS } from "../settings/words/appearance";
import { FEEDREELS_WORDS } from "../settings/words/feedreels";
import { FORYOU_WORDS } from "../settings/words/foryou";
import { HOME_WORDS } from "../settings/words/home";
import { LIBRARY_WORDS } from "../settings/words/library";
import { PLAYBACK_WORDS } from "../settings/words/playback";
import { SEARCH_WORDS } from "../settings/words/search";
import { SECTION_WORDS } from "../settings/words/sections";
import { STASHPAGES_WORDS } from "../settings/words/stashpages";

export const SETTINGS_MESSAGES = {
  ...SECTION_WORDS, ...APPEARANCE_WORDS, ...HOME_WORDS, ...FEEDREELS_WORDS, ...PLAYBACK_WORDS, ...FORYOU_WORDS, ...SEARCH_WORDS,
  ...LIBRARY_WORDS, ...STASHPAGES_WORDS,
} as const;
export type SettingsStringKey = keyof typeof SETTINGS_MESSAGES;

/** The text of a settings word; `{name}` placeholders are filled from `params`. A key that is not in the table (a programming error) shows the key. */
export function ts(key: SettingsStringKey, params?: Readonly<Record<string, string | number>>): string {
  const message = (SETTINGS_MESSAGES as Readonly<Record<string, string>>)[key];
  if (message === undefined) return key;
  return message.replace(/\{(\w+)\}/g, (whole, name: string) => (params && name in params ? String(params[name]) : whole));
}
