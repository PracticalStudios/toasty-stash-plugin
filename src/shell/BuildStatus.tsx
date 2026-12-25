// C-N12: the plugin's ONE indicator that the library copy (the index database on the Stash server) is being built.
// Spec: .planning/plugin/ref/INDEX-PROGRESS-DESIGN.md (build status P2). It is the lazily loaded chunk of the top strip:
// TopStrip.tsx loads it with import() after the shell is up and draws it only on pages of ours (never on Stash's own pages).
//
// It draws two things and adds NOTHING to the strip's layout:
//   - the text, in the strip's slot (.ts-strip__status: flex 1 1 0, min-width 0, container-type inline-size, so its content never
//     counts in the strip's measurements);
//   - the bar, an out-of-flow 3 px line on the strip's bottom edge (a portal into the strip, position absolute).
// State comes from firstLoadLineOf (src/core/firstLoadLine.ts, unchanged rules) and buildProgressOf; the 300 ms appear gate, the
// 500 ms minimum, the 5 s ready hold, the never-backward fraction and the 15 s throttle of observe() are kept here.
// It looks (observe()); the FIRST look of a page load, when the copy is not known to be finished, also asks refresh("page_open") (a finished copy is only observed), so a screen that
// never asked itself (Reels, For you, Search, Settings, Saved) still starts the first build. "Try again" calls refresh("pull") on a press.
import * as React from "react";
import * as ReactDOM from "react-dom";
import type { LibraryIndex, Scheduler } from "../core/api";
import type { FeedClock } from "../engine/savePolicy";
import { STORAGE_KEYS } from "../core/constants";
import { buildProgressOf, firstLoadLineOf } from "../core/firstLoadLine";
import type { FirstLoadLine } from "../core/firstLoadLine";
import { tw, webBuildReasonSentence } from "../core/stringsWeb";
import { Button } from "../ui/Button";
import { resolveText, text, webText } from "../ui/text";
import "../ui/registerAppText";
import { ensureScreensStylesheet, screenServices } from "./screenServices";

/** The ready text stays this long (decision D195; the pointer over it or the focus inside it restarts the count). */
export const READY_HOLD_MS = 5000;
/** The state must last this long before anything shows (durSpinnerDelay), and once shown stay at least this long (durSpinnerMin). */
export const APPEAR_DELAY_MS = 300;
export const MIN_SHOWN_MS = 500;
/** The fade (--ts-dur-fade): the text and bar are removed after it. */
export const FADE_MS = 220;
/** observe() is asked at most this often. */
export const OBSERVE_EVERY_MS = 15000;

export interface BuildStatusProps {
  /** The strip's slot element (.ts-strip__status); null until it exists. The bar goes into the strip that holds it. */
  readonly slot: HTMLElement | null;
  /** The page's path: a move to another page of ours looks again (observe). */
  readonly path?: string;
  /** Tests and the gallery hand these in; the strip leaves them out and the page's own services are used. */
  readonly index?: LibraryIndex;
  readonly scheduler?: Scheduler;
  readonly clock?: FeedClock;
}

type Kind = "queued" | "building" | "ready" | "failed" | "stopped";
export interface BuildTexts {
  readonly kind: Kind;
  /** Line 1: the lead, and its short word. */
  readonly lead: string;
  readonly short: string;
  /** The percent ("42%"); "" when there is none. */
  readonly pct: string;
  /** Line 2: the count, and the sentence (each whole or absent). */
  readonly cnt: string;
  readonly keep: string;
  /** What the bar shows: "none" (not drawn), "rail" (no fill), "known" (fill at `fraction`), "unknown" (travelling segment), "full". */
  readonly bar: "none" | "rail" | "known" | "unknown" | "full";
  readonly fraction: number;
  readonly retry: boolean;
}

/** The words and the bar of one state; null for hidden. `shownFraction` is the largest fraction seen in this build. Pure. */
export function buildTextsOf(line: FirstLoadLine, status: Parameters<typeof buildProgressOf>[0], shownFraction: number): BuildTexts | null {
  switch (line.state) {
    case "hidden": return null;
    case "queued":
      return { kind: "queued", lead: tw("webBuildLeadQueued"), short: tw("webBuildShortQueued"), pct: "", cnt: "", keep: "", bar: "rail", fraction: 0, retry: false };
    case "building": {
      const p = buildProgressOf(status);
      const common = { kind: "building" as const, lead: tw("webBuildLeadBuilding"), short: tw("webBuildShortBuilding"), keep: "", retry: false };
      if (p.kind === "known") {
        const fraction = Math.max(shownFraction, p.fraction);
        // the exact integer percent from buildProgressOf; a larger fraction kept from earlier in this build is floored with a margin for float error
        const percent = fraction === p.fraction ? p.percent : Math.max(p.percent, Math.min(99, Math.floor(fraction * 100 + 1e-9)));
        const cnt = p.pass === "scenes" ? tw("webBuildCountVideos", { done: p.done, total: p.total })
          : tw("webBuildCountGalleries", { done: p.done, total: p.total });
        return { ...common, pct: tw("webBuildPercent", { percent }), cnt, bar: "known", fraction };
      }
      const cnt = p.done > 0 && p.pass === "scenes" ? tw("webBuildSoFarVideos", { done: p.done })
        : p.done > 0 && p.pass === "galleries" ? tw("webBuildSoFarGalleries", { done: p.done }) : "";
      return { ...common, pct: "", cnt, bar: "unknown", fraction: 0 };
    }
    case "ready":
      return { kind: "ready", lead: tw("webBuildLeadReady"), short: tw("webBuildShortReady"), pct: "", cnt: "", keep: resolveText(text("homeFirstLoadReady")), bar: "full", fraction: 1, retry: false };
    case "notBuilt": {
      const r = line.reason;
      if (r.kind === "stopped") {
        return { kind: "stopped", lead: tw("webBuildLeadStopped"), short: tw("webBuildShortStopped"), pct: "", cnt: "", keep: "", bar: "none", fraction: 0, retry: true };
      }
      const reason = r.kind === "failed" ? webBuildReasonSentence(r.code) : null;
      // Line 2 is the reason, or the Logs hint.
      return { kind: "failed", lead: tw("webBuildLeadFailed"), short: tw("webBuildShortFailed"), pct: "", cnt: "",
        keep: reason ?? tw("webBuildLogsHint"),
        bar: "none", fraction: 0, retry: true };
    }
  }
}

/** The spoken name: line 1 and line 2 in full, whatever form shows. */
function nameOf(t: BuildTexts): string {
  return [t.lead, t.pct, t.cnt, t.keep].filter((s) => s !== "").join(" ");
}

/** The second key of the room (INDEX-PROGRESS-DESIGN A1.1 item 6): while the backend is "unavailable" or "old" the next page load keeps no room
 *  for the text; "ready" takes the key away. Read by TopStrip.tsx at the next page load only. */
function noteBackend(backend: string): void {
  try {
    const key = STORAGE_KEYS.buildRoomOffPrefix + document.baseURI;
    if (backend === "unavailable" || backend === "old") localStorage.setItem(key, "1");
    else if (backend === "ready") localStorage.removeItem(key);
  } catch { /* storage blocked: the room stays as decided */ }
}

interface Snap { readonly line: FirstLoadLine; readonly texts: BuildTexts | null }

const lastObserve = new WeakMap<LibraryIndex, number>();
const starters = new WeakSet<LibraryIndex>();

/** The forms of the text, widest first (INDEX-PROGRESS-DESIGN A1.2); sh-05.build.css draws each by `data-form`. */
export const BUILD_FORMS = ["full", "count", "line", "short", "button", "none"] as const;
export type BuildForm = typeof BUILD_FORMS[number];

/** Chooses the form by measuring, never by a width threshold: the first form of the ladder whose natural width (the status element's own box,
 *  every piece `flex: none`, nothing clipped) is at most the slot's clientWidth. count = line 2 is the count alone (skipped without a count or
 *  without a sentence); line = line 1 alone (skipped when line 2 has nothing); button = the button alone (skipped without a button); none =
 *  nothing visible. Writes `data-form` on the element. Runs before paint, on every render, on every slot resize and once after fonts load. */
export function fitBuild(root: HTMLElement, slot: HTMLElement): BuildForm {
  const q = (s: string): HTMLElement | null => root.querySelector<HTMLElement>(s);
  const txt = q(".ts-build__text"), l2 = q(".ts-build__l2"), cnt = q(".ts-build__cnt"), keep = q(".ts-build__keep"), btn = q(".ts-build__try");
  if (!txt || !l2 || !cnt || !keep) return "full";
  const hasCnt = cnt.textContent !== "", hasKeep = keep.textContent !== "";
  l2.hidden = !hasCnt && !hasKeep; // line 2 with nothing: line 1 stands alone
  const skipped = (f: BuildForm): boolean => (f === "count" ? !(hasCnt && hasKeep) : f === "line" ? !(hasCnt || hasKeep) : f === "button" ? btn === null : false);
  let pick: BuildForm = "none";
  for (const f of BUILD_FORMS) {
    if (skipped(f)) continue;
    root.setAttribute("data-form", f);
    txt.hidden = f === "button" || f === "none";
    // the element's own box; the text block is added in case a box reports less than its text (the fit is by the larger)
    if (f === "none" || Math.max(root.scrollWidth, txt.hidden ? 0 : txt.scrollWidth) <= slot.clientWidth) { pick = f; break; }
  }
  // the button alone has no line 1 beside it: its spoken name is line 1 and the button's words (the visible text stays "Try again")
  if (btn) {
    if (pick === "button") btn.setAttribute("aria-label", tw("webBuildTryAgainNamed", { lead: q(".ts-build__lead")?.textContent ?? "" }));
    else btn.removeAttribute("aria-label");
  }
  return pick;
}

function usePlatform(props: BuildStatusProps): { index: LibraryIndex; scheduler: Scheduler; clock: FeedClock } | null {
  return React.useMemo(() => {
    if (props.index && props.scheduler && props.clock) return { index: props.index, scheduler: props.scheduler, clock: props.clock };
    try {
      const s = screenServices(); // the one coordinator of this page load (built by the first screen, or here when this runs first)
      return { index: props.index ?? s.index, scheduler: props.scheduler ?? s.platform.scheduler, clock: props.clock ?? s.platform.clock };
    } catch (e) {
      console.error("[toasty] the build indicator could not read the library copy; the strip stays as it is", e);
      return null;
    }
  }, [props.index, props.scheduler, props.clock]);
}

/** The screens stylesheet holds this indicator's rules; until it is there nothing is drawn. */
function stylesReady(): boolean {
  const l = document.querySelector<HTMLLinkElement>('link[data-toasty="screens-css"]');
  return l === null || l.sheet !== null;
}

export function BuildStatus(props: BuildStatusProps): React.ReactElement | null {
  const pf = usePlatform(props);
  if (pf === null) return null;
  return <BuildStatusInner {...props} pf={pf} />;
}

function BuildStatusInner(props: BuildStatusProps & { pf: { index: LibraryIndex; scheduler: Scheduler; clock: FeedClock } }): React.ReactElement | null {
  const { slot, path, pf } = props;
  const { index, scheduler, clock } = pf;
  const prev = React.useRef<FirstLoadLine | null>(null);
  const maxFraction = React.useRef(0);
  const compute = React.useCallback((): Snap => {
    const view = index.view();
    noteBackend(view.backend);
    const line = firstLoadLineOf(view, prev.current);
    prev.current = line;
    if (line.state !== "building") maxFraction.current = 0; // the never-backward rule lasts while the state stays "building"
    const texts = buildTextsOf(line, view.status, maxFraction.current);
    if (texts !== null && line.state === "building" && texts.bar === "known") maxFraction.current = Math.max(maxFraction.current, texts.fraction);
    return { line, texts };
  }, [index]);
  const [snap, setSnap] = React.useState<Snap>(compute);
  const lastShown = React.useRef<Snap | null>(null);
  if (snap.texts !== null) lastShown.current = snap;
  const [phase, setPhase] = React.useState<"off" | "on" | "leaving">("off");
  const [engaged, setEngaged] = React.useState(false);
  const shownAt = React.useRef(0);
  const want = snap.texts !== null;

  React.useEffect(() => {
    try { ensureScreensStylesheet(); } catch { /* logged inside */ }
    setSnap(compute());
    return index.subscribe(() => setSnap(compute()));
  }, [index, compute]);

  // Looking without starting: on mount and on a move to another page of ours, at most once per 15 s, never once the copy is done.
  React.useEffect(() => {
    if (index.view().copyDone) return;
    const now = clock.nowMs();
    const last = lastObserve.get(index);
    if (last !== undefined && now - last < OBSERVE_EVERY_MS) return;
    lastObserve.set(index, now);
    // The first look of a page load also starts the first copy when none exists (Reels, For you, Search, Settings and Saved open it
    // like Home and Feed do); the pipeline joins a build another screen already started, so it is one build.
    // A copy already known to be finished is only observed: the screens that want an update ask for it themselves.
    const v = index.view();
    const finished = v.copyDone || v.status?.complete === true;
    if (!finished && !starters.has(index)) { starters.add(index); index.refresh("page_open"); } else index.observe();
  }, [index, path]);

  // Appear: the state lasts 300 ms first (and the stylesheet is there).
  React.useEffect(() => {
    if (!want || phase !== "off") return undefined;
    let h = 0;
    const arm = (ms: number): void => {
      h = scheduler.setTimeout(() => {
        if (!stylesReady()) { arm(100); return; }
        shownAt.current = clock.nowMs();
        setPhase("on");
      }, ms);
    };
    arm(APPEAR_DELAY_MS);
    return () => scheduler.clearTimeout(h);
  }, [want, phase, scheduler, clock]);
  // Leave: at least 500 ms after it showed, then fade.
  React.useEffect(() => {
    if (want && phase === "leaving") { setPhase("on"); return undefined; }
    if (want || phase !== "on") return undefined;
    const h = scheduler.setTimeout(() => setPhase("leaving"), Math.max(0, shownAt.current + MIN_SHOWN_MS - clock.nowMs()));
    return () => scheduler.clearTimeout(h);
  }, [want, phase, scheduler, clock]);
  React.useEffect(() => {
    if (phase !== "leaving") return undefined;
    const h = scheduler.setTimeout(() => setPhase("off"), FADE_MS);
    return () => scheduler.clearTimeout(h);
  }, [phase, scheduler]);
  // Ready: 5 s, restarted while the pointer is over the status or the focus is inside it.
  const isReady = snap.line.state === "ready";
  React.useEffect(() => {
    if (!isReady || phase !== "on" || engaged) return undefined;
    const h = scheduler.setTimeout(() => {
      prev.current = { state: "hidden", copyDone: true };
      setSnap(compute());
    }, READY_HOLD_MS);
    return () => scheduler.clearTimeout(h);
  }, [isReady, phase, engaged, scheduler, compute]);

  const shown = snap.texts !== null ? snap : lastShown.current;
  const texts = shown?.texts ?? null;
  const statusRef = React.useRef<HTMLDivElement>(null);
  // Fit to the slot before paint (every render: a text change), again when the slot's width changes and once the fonts are loaded.
  React.useLayoutEffect(() => {
    const el = statusRef.current;
    if (el && slot) fitBuild(el, slot);
  });
  React.useEffect(() => {
    if (!slot) return undefined;
    const refit = (): void => { const el = statusRef.current; if (el) fitBuild(el, slot); };
    let live = true;
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refit);
    ro?.observe(slot);
    void (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts?.ready?.then(() => { if (live) refit(); });
    return () => { live = false; ro?.disconnect(); };
  }, [slot]);
  const onFocusOut = (e: React.FocusEvent<HTMLDivElement>): void => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEngaged(false);
  };

  if (phase === "off" || texts === null || slot === null) return null;
  const strip = slot.closest<HTMLElement>(".ts-strip");
  const leaving = phase === "leaving";
  const text = (
    <div ref={statusRef} className={"ts-build" + (leaving ? " is-leaving" : "")} role="status" tabIndex={0} aria-label={nameOf(texts)}
      data-component="C-N12" data-state={texts.kind}
      onPointerEnter={() => setEngaged(true)} onPointerLeave={() => setEngaged(false)} onFocus={() => setEngaged(true)} onBlur={onFocusOut}>
      <span className="ts-build__text">
        <span className="ts-build__l1">
          <span className="ts-build__lead">{texts.lead}</span>
          <span className="ts-build__word">{texts.short}</span>
          <span className="ts-build__pct">{texts.pct}</span>
        </span>
        <span className="ts-build__l2">
          <span className="ts-build__cnt">{texts.cnt}</span>
          <span className="ts-build__keep">{texts.keep}</span>
        </span>
      </span>
      {texts.retry ? (
        <Button className="ts-build__try" variant="tonal" size="sm" text={webText("webBuildTryAgain")}
          onPress={() => index.refresh("pull")} />
      ) : null}
    </div>
  );
  const bar = texts.bar === "none" || strip === null ? null : (
    <div className={"ts-build-bar is-" + texts.bar + (leaving ? " is-leaving" : "")} aria-hidden="true"
      style={{ ["--p" as string]: String(texts.fraction) } as React.CSSProperties}><i /></div>
  );
  return <>{ReactDOM.createPortal(text, slot)}{bar !== null && strip !== null ? ReactDOM.createPortal(bar, strip) : null}</>;
}
