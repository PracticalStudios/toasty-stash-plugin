/**
 * FD-11b CriterionRow.tsx: one criterion row of the Feed filter window's criteria panel (C-F69) and the inline editor
 * card that opens under it (C-F70).
 * App: features/browse/ui/filter_panel.dart:476-569 (_FilterRow), 184-210 (the editor slot: a surface card with side
 * padding and the large radius, keyed by the editor generation).
 * Drawing: prototype specimens/feed3.html C-F69, C-F70; src/ui/feed/fd-11b.css.
 *
 * Rules:
 *  - Name at the start, the value at the end (one line, cut with an ellipsis), a chevron down, or up while open; the
 *    label turns semibold while open (fp:521-555). With no value nothing is shown at the end (fp:500, 531): the app
 *    draws no "Any" (the prototype does; the app wins, listed in the hand-back).
 *  - A press toggles the row's editor (fp:94; the panel's onOpen). Spoken: the label, or "Close {label}" while open;
 *    expanded state on the row (fp:507-509).
 *  - The editor card holds whatever the editor slot draws (FD-11c's editors); it takes focus when it opens (its first
 *    control, else the card itself) and is drawn only while open (closed = no room).
 */
import * as React from "react";
import { Pressable, classes } from "../../ui/Pressable";
import { resolveText, text } from "../../ui/text";
import type { CriterionRowProps, PinnedState, Text } from "../../ui/props";

/** CriterionRowProps (src/ui/props.ts) with the title widened to a plain string (an id with no label key reads as the id,
 *  browse_strings.dart:160) and the row's DOM id for aria-controls. */
export type CriterionRowViewProps = Omit<CriterionRowProps, "title"> & {
  readonly title: Text | string;
  /** The editor card's element id (aria-controls), when the panel draws one. */
  readonly controls?: string;
  /** The field id (data-field), so the panel can return focus to this row. */
  readonly field?: string;
};

/** C-F69. */
export function CriterionRow(props: CriterionRowViewProps): React.ReactElement {
  const { title, valueText, open, onPress, onMenu, disabled, pin, controls, field } = props;
  const name = typeof title === "string" ? title : resolveText(title);
  const has = valueText !== null && valueText !== "";
  return (
    <Pressable className={classes("ts-ff-row", open && "is-open")} componentId="C-F69"
      labelText={open ? resolveText(text("browseFilterEditorOpen", { label: name })) : undefined}
      attrs={{ "aria-expanded": open ? "true" : "false", "aria-controls": open ? controls : undefined, "data-field": field }}
      onPress={onPress} onMenu={onMenu} disabled={disabled} pin={pin}>
      <span className="ts-ff-row__label">{name}</span>
      {has ? <span className="ts-ff-row__value">{valueText}</span> : null}
      <span className={classes("ts-icon", open ? "ts-icon--expand-less" : "ts-icon--expand-more", "ts-ff-row__chevron")} aria-hidden="true" />
    </Pressable>
  );
}

/** C-F70: the surface card under an open row. `id` is the row's aria-controls target. */
export const EditorCard = React.forwardRef(function EditorCard(
  props: { readonly id?: string; readonly label?: string; readonly children: React.ReactNode; readonly pin?: PinnedState },
  ref: React.Ref<HTMLDivElement>,
): React.ReactElement {
  return (
    <div ref={ref} id={props.id} className={classes("ts-ff-editor is-open", props.pin === "focus" && "is-focus")}
      data-component="C-F70" role="group" aria-label={props.label} tabIndex={-1}>
      {props.children}
    </div>
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// M-084: the editor slot. The app wraps the editor under a row in AnimatedSize (durState 240 ms, easeSheet, aligned to the
// top; filter_panel.dart:560-562): the card grows out of its row when it opens and the room shrinks when it closes (the old
// card is gone at once; only blank room shrinks). Here the card sits in a grid slot whose row height runs 0fr to 1fr over
// the token --ts-dur-state on --ts-ease-sheet (src/ui/feed/fd-11b.css). On close the card is removed at once (as the app's
// is) and a blank ghost of its measured height shrinks for the same time. A slot that is open on first mount does not
// animate (the app's AnimatedSize does not animate its first child). Under the reduced-motion setting: no animation, no
// ghost.
// ---------------------------------------------------------------------------------------------------------------------

function slotReduced(): boolean {
  try { return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

function slotMs(): number {
  try {
    const m = /^(\d+(?:\.\d+)?)ms$/.exec(getComputedStyle(document.querySelector(".ts-root") ?? document.body).getPropertyValue("--ts-dur-state").trim());
    return m ? Number(m[1]) : 240;
  } catch { return 240; }
}

interface SlotProps { readonly open: boolean; readonly children: React.ReactNode }
interface SlotState { readonly mode: "idle" | "grow" | "shrink"; readonly ghost: number }

export class EditorRoom extends React.Component<SlotProps, SlotState> {
  state: SlotState = { mode: "idle", ghost: 0 };
  private clip: HTMLDivElement | null = null;
  private timer = 0;

  getSnapshotBeforeUpdate(prev: SlotProps): number | null {
    return prev.open && !this.props.open && this.clip !== null ? this.clip.offsetHeight : null;
  }

  componentDidUpdate(prev: SlotProps, _s: SlotState, snap: number | null): void {
    if (prev.open === this.props.open || slotReduced()) return;
    if (this.props.open) this.begin("grow", 0);
    else if (snap !== null && snap > 0) this.begin("shrink", snap);
  }

  componentWillUnmount(): void { window.clearTimeout(this.timer); }

  private begin(mode: "grow" | "shrink", ghost: number): void {
    window.clearTimeout(this.timer);
    this.setState({ mode, ghost });
    this.timer = window.setTimeout(this.end, slotMs() + 80);
  }

  private end = (): void => {
    window.clearTimeout(this.timer);
    this.setState({ mode: "idle", ghost: 0 });
  };

  private endOwn = (e: React.AnimationEvent<HTMLDivElement>): void => { if (e.target === e.currentTarget) this.end(); };

  render(): React.ReactNode {
    const { open, children } = this.props;
    const { mode, ghost } = this.state;
    if (open) {
      return (
        <div className={mode === "grow" ? "ts-ff-slot is-growing" : "ts-ff-slot"} onAnimationEnd={mode === "grow" ? this.endOwn : undefined}>
          <div className="ts-ff-slot__clip" ref={(el) => { this.clip = el; }}>{children}</div>
        </div>
      );
    }
    if (mode === "shrink" && ghost > 0) {
      return (
        <div className="ts-ff-slot is-closing" aria-hidden="true" onAnimationEnd={this.endOwn}>
          <div className="ts-ff-slot__clip"><div className="ts-ff-slot__ghost" style={{ height: ghost + "px" }} /></div>
        </div>
      );
    }
    return null;
  }
}
