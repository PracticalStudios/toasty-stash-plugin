// PaneCrossfade: the plugin's StashPaneCrossfade (app: lib/ui/foundation/pane_crossfade.dart:40-60; D91.P7, D182 Q2 A, D245).
// One swap for panes, tabs and state blocks. When `contentKey` changes, the NEW content is drawn at full strength from its first
// frame, underneath, and interactive at once; the OLD content (the element the owner gave last, kept as it was) stays on top for
// --ts-dur-pane-fade (150 ms) fading 1 to 0 on a linear curve, ignoring the pointer and hidden from assistive tech and the tab
// order (aria-hidden, inert); then it is dropped. A second key change during the fade drops the leaving node and makes the content
// that was current the new leaving node (last wins): there is never more than one leaving node. Under reduced motion (the media
// query is read at every change) the swap is one frame and nothing leaves. It never runs on the first render.
// Styles: src/ui/pane/ui-15.css (class names ts-pane, ts-pane__current, ts-pane__leaving, ts-pane--expand).
import * as React from "react";

export interface PaneCrossfadeProps {
  /** A change of this value starts the crossfade. Equal keys never animate (a re-render of the same pane is not a swap). */
  readonly contentKey: string;
  /** Fill the parent (width and height 100 %, the leaving node over the whole box) instead of sizing to the larger child. */
  readonly expand?: boolean;
  /** An extra class on the wrapper (for the owner's own layout rules). */
  readonly className?: string;
  readonly children: React.ReactNode;
}

interface Leaving { readonly key: string; readonly node: React.ReactNode }

/** Fade length used when the token cannot be read (no layout: tests); the same as --ts-dur-pane-fade. */
export const PANE_FADE_FALLBACK_MS = 150;

function reducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function fadeMs(el: Element | null): number {
  try {
    const raw = getComputedStyle(el ?? document.querySelector(".ts-root") ?? document.body).getPropertyValue("--ts-dur-pane-fade").trim();
    const m = /^(\d+(?:\.\d+)?)ms$/.exec(raw);
    return m ? Number(m[1]) : PANE_FADE_FALLBACK_MS;
  } catch {
    return PANE_FADE_FALLBACK_MS;
  }
}

const INERT: Record<string, string> = { inert: "" }; // React 17 has no `inert` prop; an unknown lowercase attribute is passed through

export function PaneCrossfade(props: PaneCrossfadeProps): React.ReactElement {
  const { contentKey, expand, className, children } = props;
  const [seen, setSeen] = React.useState<{ key: string; seq: number; leaving: Leaving | null }>({ key: contentKey, seq: 0, leaving: null });
  const lastNode = React.useRef<React.ReactNode>(children);
  const host = React.useRef<HTMLDivElement | null>(null);

  // A new key: keep what was shown as the leaving node (derived during render, so both are in the same commit). Old and new are
  // keyed siblings (key = contentKey): the old subtree is the SAME instance in the leaving role, never rebuilt, so its state
  // (fetch, scroll, typed text, video) survives the fade. Each key mounts once; the leaving one unmounts when the fade ends.
  if (seen.key !== contentKey) {
    const motion = !reducedMotion();
    setSeen({ key: contentKey, seq: seen.seq + 1, leaving: motion ? { key: seen.key, node: lastNode.current } : null });
  } else {
    lastNode.current = children;
  }

  const leaving = seen.key === contentKey && seen.leaving !== null && seen.leaving.key !== contentKey ? seen.leaving : null;
  const seq = leaving === null ? -1 : seen.seq;
  React.useEffect(() => {
    if (seq < 0) return undefined;
    const t = window.setTimeout(() => setSeen((s) => (s.seq === seq && s.leaving !== null ? { ...s, leaving: null } : s)), fadeMs(host.current));
    return () => window.clearTimeout(t); // also runs on unmount: no state update after it
  }, [seq]);

  const cls = "ts-pane" + (expand ? " ts-pane--expand" : "") + (className ? " " + className : "");
  return (
    <div ref={host} className={cls} data-component="PaneCrossfade">
      <div key={contentKey} className="ts-pane__current">{children}</div>
      {leaving !== null ? <div key={leaving.key} className="ts-pane__leaving" aria-hidden="true" {...INERT}>{leaving.node}</div> : null}
    </div>
  );
}
