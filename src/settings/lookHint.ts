// The look hint (SETTINGS-SPEC 4.4 "Start-up hint"): one small localStorage string, key `toasty.look`, that holds the RESOLVED look choice so
// boot can set the look on <html> before first paint (the user store is not ready then). Pure and with NO imports, so boot may reuse it (P3).
//   d:<dark look>            mode Dark          e.g. d:naturalDim
//   l:<light look>           mode Light         e.g. l:paper
//   s:<dark look>:<light>    follow the system  e.g. s:naturalDim:paper
// plus ";a" at the end for amber buttons. A missing or damaged hint means Toasty (dark), cream buttons.

export const LOOK_HINT_KEY = "toasty.look";

/** The dark looks of the app's Dark look list (theme_setup.dart darkLooks) under the plugin's look names (src/core/tokens.css). */
export const DARK_LOOKS = ["toasty", "naturalDim", "naturalDark", "classic", "graphite", "black"] as const;
/** The light looks of the app's Light look list (lightLooks); "light" is the app's Toasty Light. */
export const LIGHT_LOOKS = ["light", "naturalLight", "soft", "paper"] as const;
export type DarkLook = (typeof DARK_LOOKS)[number];
export type LightLook = (typeof LIGHT_LOOKS)[number];
export type LookMode = "dark" | "light" | "system";

export interface LookChoice {
  readonly mode: LookMode;
  readonly dark: DarkLook;
  readonly light: LightLook;
  readonly amber: boolean;
}

export const DEFAULT_LOOK_CHOICE: LookChoice = { mode: "dark", dark: "toasty", light: "light", amber: false };

const isDark = (v: unknown): v is DarkLook => (DARK_LOOKS as ReadonlyArray<unknown>).includes(v);
const isLight = (v: unknown): v is LightLook => (LIGHT_LOOKS as ReadonlyArray<unknown>).includes(v);

/** The hint may end in ";u": the plugin's "leave Stash's own pages unthemed" switch is on (kept in step by the shell, src/shell/mount.ts; read by src/entry.ts). It is not part
 *  of a look choice: the text without it. */
export const stripUnthemed = (hint: string): string => (hint.endsWith(";u") ? hint.slice(0, -2) : hint);

/** The hint text of a choice. */
export function lookHintOf(c: LookChoice): string {
  const body = c.mode === "dark" ? "d:" + c.dark : c.mode === "light" ? "l:" + c.light : "s:" + c.dark + ":" + c.light;
  return c.amber ? body + ";a" : body;
}

/** The choice a hint holds; null for a missing or damaged hint (the caller then shows Toasty). A mode's unused look is the default. */
export function parseLookHint(raw: unknown): LookChoice | null {
  if (typeof raw !== "string") return null;
  const bare = stripUnthemed(raw);
  const amber = bare.endsWith(";a");
  const parts = (amber ? bare.slice(0, -2) : bare).split(":");
  const [m, a, b] = parts;
  if (m === "d" && parts.length === 2 && isDark(a)) return { mode: "dark", dark: a, light: DEFAULT_LOOK_CHOICE.light, amber };
  if (m === "l" && parts.length === 2 && isLight(a)) return { mode: "light", dark: DEFAULT_LOOK_CHOICE.dark, light: a, amber };
  if (m === "s" && parts.length === 3 && isDark(a) && isLight(b)) return { mode: "system", dark: a, light: b, amber };
  return null;
}

/** The look name to put on <html data-ts-look>: the dark look, the light look, or the one the system's mode picks. "toasty" means no attribute. */
export function resolveLook(c: LookChoice, systemDark: boolean): DarkLook | LightLook {
  return c.mode === "dark" || (c.mode === "system" && systemDark) ? c.dark : c.light;
}
