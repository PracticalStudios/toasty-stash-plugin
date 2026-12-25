// Puts the chosen look on the page at once (SETTINGS-SPEC 4.4 "Appearance") and keeps the start-up hint (`toasty.look`) in step. The look is only
// ever an attribute on <html> (data-ts-look, data-ts-buttons); Stash's Custom CSS is never written.
// This file imports nothing from src/shell/: the shell's looks.ts is part of the start-up bundle, and a screen that imported it would turn it into a
// shared chunk and make every Stash page heavier (the start-up budget has no room). The shell's own watcher (looks.ts watchLooks, started at boot) loads
// dist/app/looks.css as soon as any element of the page gets a data-ts-look (other than toasty) or a data-ts-buttons attribute, so setting the attribute is
// enough; `wakeLooks` gives it an element to see for the swatches.
import { LIGHT_LOOKS, LOOK_HINT_KEY, lookHintOf, resolveLook } from "./lookHint";
import type { LookChoice } from "./lookHint";
import type { PrefsKv } from "./prefs";

const LOOK_ATTR = "data-ts-look"; // the same names as src/shell/looks.ts
const BUTTONS_ATTR = "data-ts-buttons";
const LIGHT_ATTR = "data-ts-light"; // the one "light look" signal for CSS: present on <html> for every look in LIGHT_LOOKS (src/entry.ts sets it at start-up)

export function systemIsDark(): boolean {
  try { return window.matchMedia("(prefers-color-scheme: dark)").matches; } catch { return true; }
}

/** Gives the shell's watcher an element it reacts to, so the looks stylesheet loads while the settings screen is open (the swatches need it). The value
 *  "cream" matches no rule: it only marks the element. */
export function wakeLooks(el: Element): void {
  try { el.setAttribute(BUTTONS_ATTR, "cream"); } catch { /* the looks are a courtesy */ }
}

/** Applies `c` to <html>: the look (Toasty is no attribute) and the button color (Cream is no attribute). */
export function applyChoice(c: LookChoice, systemDark: boolean = systemIsDark()): void {
  const html = document.documentElement;
  const name = resolveLook(c, systemDark);
  if (name === "toasty") html.removeAttribute(LOOK_ATTR);
  else html.setAttribute(LOOK_ATTR, name);
  if ((LIGHT_LOOKS as ReadonlyArray<string>).includes(name)) html.setAttribute(LIGHT_ATTR, "");
  else html.removeAttribute(LIGHT_ATTR);
  if (c.amber) html.setAttribute(BUTTONS_ATTR, "amber");
  else html.removeAttribute(BUTTONS_ATTR);
}

/** Writes the start-up hint when it differs from what is stored (a few bytes; browser-wide). */
export function writeLookHint(kv: PrefsKv, c: LookChoice): void {
  try {
    const cur = kv.getString(LOOK_HINT_KEY) ?? "";
    const next = lookHintOf(c) + (cur.endsWith(";u") ? ";u" : ""); // the unthemed switch's mark stays (the shell owns it)
    if (cur !== next) kv.setString(LOOK_HINT_KEY, next);
  } catch { /* the hint is a courtesy: the next visit corrects it */ }
}
