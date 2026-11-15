// FY-05: the Never show picker window (C-Y39). Port of _NeverShowWindow in features/foryou/ui/foryou_card_feedback.dart (class at 139, the
// opener above it). Other screens open it from a card's menu: "Never show..." lists the card's performers, studio and tags; the user
// ticks some and confirms; the card then folds and a toast follows (that part is the Feed's actions, src/feed/actions.ts neverShowPicked).
//
// What the app does and this port follows:
//  - A small window titled "Never show in For you": one checkbox row per choice (the card's performers, then its studio, then its tags),
//    the name at the start and the kind (Performer, Studio, Tag) at the end. A row toggles on a press.
//  - The footer has Cancel (text button) and "Never show" (filled; disabled until at least one row is ticked).
//  - Confirm hands back the ticked choices in the order they were offered, not the order they were ticked. Cancel, Escape, Back and a
//    click outside hand back nothing (null). With no choices the app opens nothing (the Feed's actions return before asking).
//  - The window holds no state of its own beyond the ticks; it writes nothing to the Never show list. The caller does that with what it
//    gets back.
// The shape the Feed's actions ask for (src/feed/actions.ts FeedActionsDeps.chooseNever):
//   (post: FeedPost, choices: ReadonlyArray<NeverChoice>) => Promise<ReadonlyArray<NeverChoice> | null>
// useNeverChooser() returns exactly that function as `choose`, and the element to render once, anywhere on the page.
// Web additions: a second request while the window is open closes the first with null. Where the caller gives no anchor the window opens
// beside the control that has the focus once the card's menu has closed (the card's ⋮ button), else near the top of the page. Focus
// returns to the control that opened it.
import * as React from "react";
import type { OverlayHistory } from "../shell/api";
import type { PinnedState } from "../ui/props";
import type { FeedPost } from "../engine/api";
import type { NeverChoice } from "../feed/actions";
import { text, resolveText } from "../ui/text";
import { AnchoredWindow, WindowFrame } from "../ui/AnchoredWindow";
import { Button } from "../ui/Button";
import { WindowRow } from "../ui/WindowRow";
import { currentOpener } from "../ui/focusLayers";
import { kindLabelText, pickedChoices } from "./NeverShow";

/** What the Feed's actions call (src/feed/actions.ts). */
export type ChooseNever = (post: FeedPost, choices: ReadonlyArray<NeverChoice>) => Promise<ReadonlyArray<NeverChoice> | null>;

export interface NeverPickerRowsProps {
  readonly choices: ReadonlyArray<NeverChoice>;
  readonly checked: ReadonlySet<number>;
  readonly onToggle: (index: number) => void;
  /** Gallery only: forced looks on rows, by index. */
  readonly pins?: Readonly<Record<number, PinnedState>>;
}

function Rows(props: NeverPickerRowsProps): React.ReactElement {
  const { choices, checked, onToggle, pins } = props;
  return (
    <>
      {choices.map((c, i) => (
        <WindowRow
          key={c.kind + "-" + c.ref.id}
          kind="check"
          text={c.ref.name}
          trailing={resolveText(kindLabelText(c.kind))}
          selected={checked.has(i)}
          pin={pins ? pins[i] : undefined}
          onPress={() => onToggle(i)}
        />
      ))}
    </>
  );
}

function Footer(props: { readonly anyChecked: boolean; readonly onCancel: () => void; readonly onConfirm: () => void; readonly cancelPin?: PinnedState; readonly confirmPin?: PinnedState }): React.ReactElement {
  return (
    <>
      <Button variant="text" text={text("commonCancel")} pin={props.cancelPin} onPress={props.onCancel} />
      <Button variant="filled" text={text("forYouNeverConfirm")} disabled={!props.anyChecked} pin={props.confirmPin} onPress={props.onConfirm} />
    </>
  );
}

export interface NeverPickerViewProps extends NeverPickerRowsProps {
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
  /** The control focus returns to on close (default the anchor). */
  readonly focusReturn?: HTMLElement | null;
  readonly overlays?: OverlayHistory;
  readonly onConfirm: () => void;
  /** Cancel, Escape, Back, a click outside. */
  readonly onDismiss: () => void;
}

/** C-Y39: the window, drawn from fixed data (controlled: the ticks are the caller's). */
export function NeverPickerView(props: NeverPickerViewProps): React.ReactElement {
  const { open, anchor, focusReturn, overlays, choices, checked, onToggle, onConfirm, onDismiss, pins } = props;
  return (
    <AnchoredWindow
      componentId="C-Y39"
      open={open}
      anchor={anchor}
      align="start"
      title={text("forYouNeverWindowTitle")}
      overlays={overlays}
      focusReturn={focusReturn}
      footer={<Footer anyChecked={checked.size > 0} onCancel={onDismiss} onConfirm={onConfirm} />}
      onDismiss={onDismiss}
    >
      <Rows choices={choices} checked={checked} onToggle={onToggle} pins={pins} />
    </AnchoredWindow>
  );
}

/** Gallery only: the drawn box at a fixed place, as the prototype's specimens place it. */
export function NeverPickerStatic(props: NeverPickerRowsProps & { readonly style?: React.CSSProperties; readonly cancelPin?: PinnedState; readonly confirmPin?: PinnedState }): React.ReactElement {
  const { style, cancelPin, confirmPin, ...rows } = props;
  return (
    <WindowFrame
      componentId="C-Y39"
      open
      title={text("forYouNeverWindowTitle")}
      footer={<Footer anyChecked={rows.checked.size > 0} onCancel={() => undefined} onConfirm={() => undefined} cancelPin={cancelPin} confirmPin={confirmPin} />}
      style={style}
    >
      <Rows {...rows} />
    </WindowFrame>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The chooser the Feed's actions call
// ---------------------------------------------------------------------------------------------------------------------

interface Pending {
  readonly serial: number;
  readonly choices: ReadonlyArray<NeverChoice>;
  readonly anchor: HTMLElement;
  readonly opener: HTMLElement | null;
  readonly resolve: (picked: ReadonlyArray<NeverChoice> | null) => void;
}

export interface NeverChooserOptions {
  readonly overlays?: OverlayHistory;
  /** The control the window opens beside, for the card being acted on (the card's ⋮ button). Absent or null: the control that has the
   *  focus once the menu has closed, else a point near the top of the page. */
  readonly anchorOf?: (post: FeedPost) => HTMLElement | null;
}

export interface NeverChooser {
  readonly choose: ChooseNever;
  /** Render once, anywhere under the screen's root. */
  readonly element: React.ReactElement;
}

/** After the menu that called us has closed and given the focus back (the focus layers move it in a microtask). */
function settled(): Promise<void> {
  return new Promise((done) => { window.setTimeout(done, 0); });
}

/** The picker as the function the Feed's actions take (`chooseNever`) and the element that draws it. */
export function useNeverChooser(options: NeverChooserOptions = {}): NeverChooser {
  const { overlays } = options;
  const [pending, setPending] = React.useState<Pending | null>(null);
  const [open, setOpen] = React.useState(false);
  const [checked, setChecked] = React.useState<ReadonlySet<number>>(new Set());
  const fallback = React.useRef<HTMLSpanElement | null>(null);
  const live = React.useRef<Pending | null>(null);
  const serial = React.useRef(0);
  const optionsRef = React.useRef(options);
  optionsRef.current = options;
  const alive = React.useRef(true);

  const finish = React.useCallback((picked: ReadonlyArray<NeverChoice> | null): void => {
    const p = live.current;
    if (p === null) return;
    live.current = null;
    setOpen(false);
    p.resolve(picked);
  }, []);

  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const p = live.current;
      live.current = null;
      if (p !== null) p.resolve(null);
    };
  }, []);

  const choose = React.useCallback<ChooseNever>(async (post, choices) => {
    if (choices.length === 0) return null; // the app opens nothing without choices
    if (live.current !== null) finish(null); // a second request closes the first
    const mine = ++serial.current;
    const given = optionsRef.current.anchorOf ? optionsRef.current.anchorOf(post) : null;
    if (given === null) await settled();
    if (!alive.current || mine !== serial.current) return null;
    const opener = given ?? currentOpener();
    const anchor = given ?? (opener !== null && opener.isConnected ? opener : fallback.current);
    if (anchor === null) return null;
    return new Promise<ReadonlyArray<NeverChoice> | null>((resolve) => {
      const p: Pending = { serial: mine, choices, anchor, opener, resolve };
      live.current = p;
      setChecked(new Set());
      setPending(p);
      setOpen(true);
    });
  }, [finish]);

  const toggle = (i: number): void => setChecked((c) => { const n = new Set(c); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const element = (
    <>
      <span ref={fallback} className="ts-fyn-anchor" aria-hidden="true" />
      {pending !== null ? (
        <NeverPickerView
          key={pending.serial}
          open={open}
          anchor={pending.anchor}
          focusReturn={pending.opener}
          overlays={overlays}
          choices={pending.choices}
          checked={checked}
          onToggle={toggle}
          onConfirm={() => finish(pickedChoices(pending.choices, checked))}
          onDismiss={() => finish(null)}
        />
      ) : null}
    </>
  );
  return { choose, element };
}
