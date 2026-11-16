// FD-10: the Feed settings sheet (C-F42), the grid size control (C-F43) and the "Verify index" row (C-F44).
// Choices are a draft that the screen applies when the sheet closes; this file only draws and calls back.
// Rows: For you settings (closes this sheet and opens the shared For you sheet), Playback with the grid size, and the
// library check. "More Feed settings" is not drawn (scope correction 1: no settings page).
import * as React from "react";
import type { FeedVerifyRow } from "./api";
import type { FeedSettingsSheetProps, PinnedState, Text, VerifyIndexRowProps } from "../ui/props";
import { AnchoredWindow, WindowFrame } from "../ui/AnchoredWindow";
import { WindowDivider, WindowRow } from "../ui/WindowRow";
import { Segmented } from "../ui/Segmented";
import { Button } from "../ui/Button";
import { resolveText, text, webText } from "../ui/text";
import { webReasonKey } from "../core/stringsWeb";

/** The grid size control (C-F43): a labelled segmented control, one segment per size. */
export interface GridSizeRowProps {
  readonly value: number;
  readonly sizes: ReadonlyArray<number>;
  readonly onChange: (n: number) => void;
  /** Gallery only: forces the hover or keyboard-focus look. */
  readonly pin?: PinnedState;
}

export function GridSizeRow(props: GridSizeRowProps): React.ReactElement {
  const { value, sizes, onChange, pin } = props;
  const label: Text = text("feedGridSizeLabel");
  return (
    <div className="ts-fs-settings__row ts-fs-settings__row--stack">
      <span className="ts-fs-settings__label">{resolveText(label)}</span>
      <div className="ts-fs-settings__control">
        <Segmented
          componentId="C-F43"
          hug
          label={label}
          options={sizes.map((n) => ({ value: n, text: String(n), label: text("feedGridSize", { count: n }) }))}
          value={value}
          pin={pin}
          onChange={onChange}
        />
      </div>
    </div>
  );
}

/** The columns control: a labelled segmented control, "1" and "2" (owner 2026-11-14). Not disabled in a narrow window:
 *  the choice stays shown, the list shows one column until it is wide enough for two. */
export function ColumnsRow(props: { readonly value: 1 | 2; readonly onChange: (n: 1 | 2) => void }): React.ReactElement {
  const label: Text = webText("webFeedColumnsLabel");
  return (
    <div className="ts-fs-settings__row">
      <span className="ts-fs-settings__label">{resolveText(label)}</span>
      <div className="ts-fs-settings__control">
        <Segmented
          componentId="C-F43"
          hug
          label={label}
          options={[
            { value: 1, text: "1", label: webText("webFeedColumnsOne") },
            { value: 2, text: "2", label: webText("webFeedColumnsTwo") },
          ]}
          value={props.value}
          onChange={(n: number) => props.onChange(n === 2 ? 2 : 1)}
        />
      </div>
    </div>
  );
}

/** The Feed width control: a labelled segmented control of four steps (Narrow, Standard = today's width, Wide, Wider), the same stacked
 *  row as the grid size, each step shown by its name. `enabled[i]` false draws step i + 1 disabled (its card would be no wider than the
 *  step below in this window). The old Stash feed plugin has a slider for the column's maximum width; here the kit's segmented control
 *  does the same in steps. */
export type FeedWidthStep = 1 | 2 | 3 | 4;
export function WidthRow(props: {
  readonly value: FeedWidthStep;
  readonly onChange: (n: FeedWidthStep) => void;
  readonly enabled?: ReadonlyArray<boolean>;
}): React.ReactElement {
  const label: Text = webText("webFeedWidthLabel");
  const off = (i: number): boolean => props.enabled !== undefined && props.enabled[i] === false;
  return (
    <div className="ts-fs-settings__row ts-fs-settings__row--stack">
      <span className="ts-fs-settings__label">{resolveText(label)}</span>
      <div className="ts-fs-settings__control ts-fs-settings__control--width">
        <Segmented
          componentId="C-F43"
          hug
          label={label}
          options={[
            { value: 1, text: webText("webFeedWidthNarrow"), disabled: off(0) },
            { value: 2, text: webText("webFeedWidthStandard"), disabled: off(1) },
            { value: 3, text: webText("webFeedWidthWide"), disabled: off(2) },
            { value: 4, text: webText("webFeedWidthWider"), disabled: off(3) },
          ]}
          value={props.value}
          onChange={(n: number) => props.onChange(n === 1 ? 1 : n === 3 ? 3 : n === 4 ? 4 : 2)}
        />
      </div>
    </div>
  );
}

/** The one line the row shows for a state (no toast). Idle has none. */
function lineOf(row: FeedVerifyRow): Text | null {
  if (row.kind === "queued") return webText("webFeedVerifyQueued");
  if (row.kind === "running") return webText("webDataCheckRunning");
  if (row.kind === "done") return webText("webDataCheckDone", { removed: row.removed, added: row.added });
  if (row.kind === "failed") {
    const reason = webReasonKey(row.code);
    return reason ? webText("webFeedVerifyFailedReason", { reason }) : webText("webFeedVerifyFailed");
  }
  if (row.kind === "couldNotCheck") return webText("webFeedVerifyEnded");
  if (row.kind === "stopped") return webText("webFeedVerifyStopped");
  return null;
}

/** The "Verify index" row (C-F44): a full-width outline button with a spinner while queued or running (disabled then),
 *  and the line for the state. */
export function VerifyIndexRow(props: VerifyIndexRowProps & { readonly pin?: PinnedState }): React.ReactElement {
  const { row, onVerify, pin } = props;
  const busy = row.kind === "queued" || row.kind === "running";
  const line = lineOf(row);
  return (
    <>
      <div className="ts-fs-settings__action">
        <Button
          componentId="C-F44"
          variant="outline"
          expand
          text={webText("webFeedVerifyAction")}
          loading={busy}
          disabled={busy}
          pin={pin}
          onPress={onVerify}
        />
      </div>
      {line ? <p className="ts-quiet-line" aria-live="polite">{resolveText(line)}</p> : null}
    </>
  );
}

/** FeedSettingsSheetProps plus gallery-only inputs. */
export interface FeedSettingsSheetViewProps extends FeedSettingsSheetProps {
  /** Gallery only: drawn without focus handling, scroll lock or history entry (Sheet's staticView). */
  readonly staticView?: boolean;
  /** Gallery only: forces the hover or keyboard-focus look on one row. */
  /** The chosen number of columns (the row is drawn only when `onColumns` is given). */
  readonly columns?: 1 | 2;
  readonly onColumns?: (n: 1 | 2) => void;
  /** The chosen Feed width step (the row is drawn only when `onWidth` is given). */
  readonly widthStep?: FeedWidthStep;
  readonly onWidth?: (n: FeedWidthStep) => void;
  /** Per step (index 0 = step 1): false draws it disabled. */
  readonly widthEnabled?: ReadonlyArray<boolean>;
  readonly pins?: { readonly forYou?: PinnedState; readonly grid?: PinnedState; readonly verify?: PinnedState };
}

/** DL-05: the library check as a window row ("Check the library copy": a row, not a full-width button), disabled while queued or
 *  running, with the line for the state under it. */
function VerifyWindowRow(props: VerifyIndexRowProps & { readonly pin?: PinnedState }): React.ReactElement {
  const { row, onVerify, pin } = props;
  const busy = row.kind === "queued" || row.kind === "running";
  const line = lineOf(row);
  return (
    <>
      <WindowRow componentId="C-F44" kind="menu" text={webText("webFeedVerifyAction")} disabled={busy} pin={pin} onPress={onVerify} />
      {line ? <p className="ts-quiet-line ts-fs-settings__line" aria-live="polite">{resolveText(line)}</p> : null}
    </>
  );
}

/** DL-05: the Feed settings are a small window hanging from the settings button (kit AnchoredWindow, 320 px, clear barrier, the
 *  title row as its head, no close button). The same four things as the old side panel, the same words; the sections' labels are
 *  not drawn (two dividers do their job). Pressing a segment does not close it; Escape and an outside click do. */
export function FeedSettingsSheet(props: FeedSettingsSheetViewProps): React.ReactElement | null {
  const { open, gridSize, gridSizes, onGridSize, columns = 1, onColumns, widthStep = 2, onWidth, widthEnabled, verify, onForYou, onDismiss, staticView, pins, overlays, anchor } = props;
  const openForYou = (): void => {
    onDismiss();
    onForYou();
  };
  const body = (
    <div className="ts-fs-settings__body">
      <WindowRow componentId="C-F42" kind="nav" icon="sparkle" text={text("forYouSettingsShortcut")} sub={text("forYouSettingsShortcutDesc")} pin={pins?.forYou} onPress={openForYou} />
      <WindowDivider />
      {onColumns !== undefined ? <ColumnsRow value={columns} onChange={onColumns} /> : null}
      {onWidth !== undefined ? <WidthRow value={widthStep} onChange={onWidth} enabled={widthEnabled} /> : null}
      <GridSizeRow value={gridSize} sizes={gridSizes} onChange={onGridSize} pin={pins?.grid} />
      <WindowDivider />
      <VerifyWindowRow row={verify.row} onVerify={verify.onVerify} pin={pins?.verify} />
    </div>
  );
  if (staticView) {
    return <WindowFrame componentId="C-F42" open title={text("feedSettingsTitle")} titleId="ts-fs-settings-title">{body}</WindowFrame>;
  }
  return (
    <AnchoredWindow componentId="C-F42" open={open && !!anchor} anchor={anchor ?? null} align="end" title={text("feedSettingsTitle")} holdPosition
      overlays={overlays} onDismiss={onDismiss}>
      {body}
    </AnchoredWindow>
  );
}
