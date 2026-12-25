// Appearance (SETTINGS-SPEC 4.4): Mode, the Dark look and Light look as preview tiles, Buttons (Cream / Amber). The Organized badge moved to Home > Cards (SETTINGS-DESKTOP-DESIGN 2). The app's
// Appearance (settings/widgets/theme_panel.dart) offers the same lists: the app's own order of the looks, the same names (its table), a preview (the look's
// wall, a surface bar and the accent) and a check on the chosen one, drawn as tiles (LookSwatch.tsx). Accent colors, depth and warmth and the icon style are deferred
// (owner 2026-11-19). A choice is saved through the catalog and put on the page at once (applyLook.ts); the start-up hint follows.
import * as React from "react";
import { Group } from "../Group";
import { ChoiceLine } from "../Rows";
import { LookTile } from "../LookSwatch";
import { PREFS } from "../prefs";
import { usePref } from "../usePref";
import { applyChoice, writeLookHint } from "../applyLook";
import type { DarkLook, LightLook, LookChoice, LookMode } from "../lookHint";
import type { SectionProps } from "../types";
import { OptionGroup } from "../../ui/OptionRow";
import { resolveText, text } from "../../ui/text";
import type { AppText } from "../../ui/props";
import { ts } from "../../core/stringsSettings";

const r = resolveText;

/** The app's order of the looks (theme_setup.dart darkLooks, lightLooks) with the app's names. */
const DARK: ReadonlyArray<{ readonly id: DarkLook; readonly name: AppText }> = [
  { id: "naturalDark", name: text("settingsThemeNaturalDark") },
  { id: "graphite", name: text("settingsLookGraphite") },
  { id: "black", name: text("settingsLookBlack") },
  { id: "naturalDim", name: text("settingsLookNavy") },
  { id: "classic", name: text("settingsLookStashClassic") },
  { id: "toasty", name: text("settingsLookToasty") },
];
const LIGHT: ReadonlyArray<{ readonly id: LightLook; readonly name: AppText }> = [
  { id: "naturalLight", name: text("settingsThemeNaturalLight") },
  { id: "soft", name: text("settingsLookSoft") },
  { id: "paper", name: text("settingsLookPaper") },
  { id: "light", name: text("settingsLookToastyLight") },
];

function LookList<T extends string>(props: { readonly label: AppText; readonly looks: ReadonlyArray<{ readonly id: T; readonly name: AppText }>; readonly value: T; readonly onChange: (v: T) => void }): React.ReactElement {
  return (
    <div className="ts-st-tiles">
      <OptionGroup label={props.label}>
        {props.looks.map((l) => <LookTile key={l.id} look={l.id} name={r(l.name)} on={l.id === props.value} onChoose={() => props.onChange(l.id)} />)}
      </OptionGroup>
    </div>
  );
}

export default function AppearanceSection(props: SectionProps): React.ReactElement {
  const { prefs, s } = props;
  const [mode] = usePref(prefs, PREFS.mode);
  const [dark] = usePref(prefs, PREFS.lookDark);
  const [light] = usePref(prefs, PREFS.lookLight);
  const [buttons] = usePref(prefs, PREFS.buttons);
  const choice: LookChoice = { mode, dark, light, amber: buttons === "amber" };

  // A choice made here: saved, put on the page and written to the start-up hint at once.
  const choose = (next: Partial<LookChoice>): void => {
    const c: LookChoice = { ...choice, ...next };
    if (next.mode !== undefined) prefs.set(PREFS.mode, c.mode);
    if (next.dark !== undefined) prefs.set(PREFS.lookDark, c.dark);
    if (next.light !== undefined) prefs.set(PREFS.lookLight, c.light);
    if (next.amber !== undefined) prefs.set(PREFS.buttons, c.amber ? "amber" : "cream");
    applyChoice(c);
    writeLookHint(s.platform.kv, c);
  };

  // Follow system: the page follows the system's dark or light while this screen is open.
  React.useEffect(() => {
    if (mode !== "system" || typeof window.matchMedia !== "function") return undefined;
    const q = window.matchMedia("(prefers-color-scheme: dark)");
    const on = (): void => { applyChoice(choice, q.matches); };
    try { q.addEventListener("change", on); } catch { return undefined; }
    return () => q.removeEventListener("change", on);
  }, [mode, dark, light, buttons]); // eslint-disable-line react-hooks/exhaustive-deps

  const system = mode === "system";
  return (
    <>
      <Group title={r(text("settingsThemeTitle"))}>
        <ChoiceLine label={ts("stModeLabel")} value={mode as LookMode}
          options={[{ value: "dark", text: r(text("settingsThemeModeDark")) }, { value: "light", text: r(text("settingsThemeModeLight")) }, { value: "system", text: ts("stModeFollow") }]}
          onChange={(v) => choose({ mode: v })} />
      </Group>
      {mode !== "light" ? (
        <Group title={system ? ts("stLookDarkSystem") : r(text("settingsLookDark"))}>
          <LookList label={text("settingsLookDark")} looks={DARK} value={dark} onChange={(v) => choose({ dark: v })} />
        </Group>
      ) : null}
      {mode !== "dark" ? (
        <Group title={system ? ts("stLookLightSystem") : r(text("settingsLookLight"))}>
          <LookList label={text("settingsLookLight")} looks={LIGHT} value={light} onChange={(v) => choose({ light: v })} />
        </Group>
      ) : null}
      <Group title={ts("stButtonsTitle")}>
        <ChoiceLine label={ts("stButtonsLabel")} value={choice.amber ? "amber" : "cream"}
          options={[{ value: "cream", text: ts("stButtonsCream") }, { value: "amber", text: ts("stButtonsAmber") }]}
          onChange={(v) => choose({ amber: v === "amber" })} />
      </Group>
    </>
  );
}
