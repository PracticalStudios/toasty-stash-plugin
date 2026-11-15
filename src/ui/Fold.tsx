// UI-12: the fold (C-H43, C-F54, C-Y40, C-Y41; C-Y42 is a non-visual wrapper and draws nothing). Drawn from the
// prototype's fold.css (src/ui/fold/ui-12.css). Props: FoldProps (src/ui/props.ts) plus the local extra FoldExtras below.
//
// Two forms:
//  - Fold form (`collapsing` absent): the card (children) or, when `fold` is set, the folded line that replaces it:
//    text, and Undo when `fold.onUndo` is given. The box around them animates its height from the old height to the
//    new one with the token --ts-dur-fold and --ts-ease-sheet (CSS transition on .ts-fold-box). A grid slot (look
//    "slot") is never animated: the slot keeps its size. Reduced motion (prefers-reduced-motion: reduce, the same test
//    AnchoredWindow uses): the end state appears at once.
//  - Collapse form (`collapsing` given, C-Y41): the card collapses to nothing (grid rows 1fr to 0fr, fade) when
//    `collapsing` turns true; the collapsed element is hidden from screen readers and takes no pointer input.
//
// Focus: when the card under focus folds, focus moves to Undo; when Undo unfolds the card, focus moves to the card's
// first control. Focus moves are made without scrolling (preventScroll), so the list does not jump.
//
// Windowed list (src/ui/VirtualList.tsx): the list measures every rendered row with a ResizeObserver, and a row whose
// size changes by itself is measured again. The fold changes its own height, so the list picks the change up with no
// call from here; nothing else is needed.
import * as React from "react";
import type { FoldProps, PinnedState, Text } from "./props";
import { Button } from "./Button";
import { classes } from "./Pressable";
import { resolveText, text } from "./text";

/** Local extra (not in FoldProps): the Undo button's word. FoldProps passes only the line's text, so the word comes from
 *  here. Default: the app string "feedUndo" ("Undo"). See the UI-12 hand-back. */
export interface FoldExtras {
  readonly undoText?: Text;
  /** Force a look on the Undo button (gallery only: the prototype's hover and focus pictures of C-Y40). */
  readonly undoPin?: PinnedState;
}

export type FoldComponentProps = FoldProps & FoldExtras;

const DEFAULT_UNDO: Text = text("feedUndo");
/** Fallbacks when the tokens cannot be read (no layout, e.g. in tests): the token --ts-dur-fold is 180 ms. */
const FALLBACK_FOLD_MS = 180;
/** Extra time before the animation is forced to its end when transitionend never comes (e.g. a hidden tab). */
const TIMEOUT_SLACK_MS = 50;
const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex=\"-1\"])";

function reducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function readTokenMs(el: HTMLElement, name: string, fallback: number): number {
  try {
    if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") return fallback;
    const raw = window.getComputedStyle(el).getPropertyValue(name).trim();
    const n = parseFloat(raw);
    return raw.endsWith("ms") && isFinite(n) && n > 0 ? n : fallback;
  } catch {
    return fallback;
  }
}

function firstControl(root: HTMLElement | null): HTMLElement | null {
  return root ? root.querySelector<HTMLElement>(FOCUSABLE) : null;
}

interface PendingChange {
  /** The box's height before the change (an animation in progress counts at its current height). */
  readonly from: number;
  /** Focus was inside the box before the change. */
  readonly focusInside: boolean;
}

export function Fold(props: FoldComponentProps): React.ReactElement {
  const { fold, look, collapsing, children } = props;
  const undoText = props.undoText ?? DEFAULT_UNDO;
  const collapseForm = collapsing !== undefined;
  const folded = fold !== null;

  const boxRef = React.useRef<HTMLDivElement>(null);
  const lineRef = React.useRef<HTMLDivElement>(null);
  const cardRef = React.useRef<HTMLDivElement>(null);
  /** The fold state of the last commit. */
  const committed = React.useRef<boolean>(folded);
  /** Read during render, before the DOM changes; used once by the layout effect below. */
  const pending = React.useRef<PendingChange | null>(null);
  /** Ends the running height animation (null when none runs). */
  const finish = React.useRef<(() => void) | null>(null);

  if (!collapseForm && folded !== committed.current && pending.current === null) {
    const box = boxRef.current;
    pending.current = { from: box ? box.offsetHeight : 0, focusInside: !!box && box.contains(document.activeElement) };
  }

  React.useLayoutEffect(() => {
    const info = pending.current;
    pending.current = null;
    const was = committed.current;
    committed.current = folded;
    if (collapseForm || info === null || was === folded) return;
    const box = boxRef.current;
    if (!box) return;

    if (info.focusInside) {
      const target = folded ? lineRef.current?.querySelector<HTMLElement>("button") ?? lineRef.current : firstControl(cardRef.current) ?? cardRef.current;
      target?.focus({ preventScroll: true });
    }

    finish.current?.();
    if (look === "slot" || reducedMotion()) return;
    const inner = box.firstElementChild as HTMLElement | null;
    if (!inner) return;
    const to = inner.offsetHeight;
    if (info.from === to) return;

    box.style.height = info.from + "px";
    box.style.overflow = "hidden";
    void box.offsetHeight; // the start point of the transition is applied first
    let timer = 0;
    const end = (): void => {
      box.removeEventListener("transitionend", onEnd);
      window.clearTimeout(timer);
      box.style.height = "";
      box.style.overflow = "";
      finish.current = null;
    };
    const onEnd = (e: TransitionEvent): void => {
      if (e.target === box && e.propertyName === "height") end();
    };
    box.addEventListener("transitionend", onEnd);
    timer = window.setTimeout(end, readTokenMs(box, "--ts-dur-fold", FALLBACK_FOLD_MS) + TIMEOUT_SLACK_MS);
    finish.current = end;
    box.style.height = to + "px";
  }, [folded]);

  React.useEffect(() => () => { finish.current?.(); }, []);

  if (collapseForm) {
    return (
      <div className={classes("ts-fold-collapse", collapsing ? "is-collapsing" : "")}
        data-component={props.componentId ?? "C-Y41"} aria-hidden={collapsing ? true : undefined}>
        <div>{children}</div>
      </div>
    );
  }

  return (
    <div ref={boxRef} className={classes("ts-fold-box", look === "slot" ? "ts-fold-box--fill" : "")}>
      {fold !== null ? (
        <div ref={lineRef} tabIndex={-1}
          className={classes("ts-fold", look === "slot" ? "ts-fold--slot" : "", look === "compact" ? "ts-fold--compact" : "")}
          data-component={props.componentId ?? "C-Y40"}>
          <span className="ts-fold__text">{resolveText(fold.text)}</span>
          {fold.onUndo ? (
            <Button variant="text" text={undoText} className="ts-fold__undo" pin={props.undoPin} onPress={() => fold.onUndo?.()} />
          ) : null}
        </div>
      ) : (
        <div ref={cardRef} tabIndex={-1}>{children}</div>
      )}
    </div>
  );
}
