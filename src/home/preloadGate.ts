/**
 * Home chip preload: the start gate and the network guard (build home-preload P1; the owner's policy of 2026-12-23). Lives in the Home chunk,
 * never in the entry bundle.
 *
 * Card data: the reads start after (a) the browser is idle (whenIdle) and (b) the first screen's pictures have loaded or failed, or
 * HOME_PRELOAD_PICTURES_MS passed. Input does not stop them. A hidden tab (document.visibilityState) stops them; they start again when the
 * tab is shown. Pictures: they wait for a quiet moment, HOME_PRELOAD_QUIET_MS with no input (pointer, key, wheel, touch, scroll); any input
 * holds them again. (Home leaving the route unmounts the gate: its cancel removes everything.)
 */
import { whenIdle } from "./idle";

/** The first-screen pictures get this long to settle before the gate stops waiting for them. */
export const HOME_PRELOAD_PICTURES_MS = 3000;
/** No input (pointer, key, wheel, touch, scroll) for this long before pictures may be asked for in advance. */
export const HOME_PRELOAD_QUIET_MS = 1000;
const PICTURE_POLL_MS = 150;

const INPUT_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;

/** What the network allows: "off" = Data Saver is on (no preload); "slow" = a 2g/3g class link (2 chips, no pictures); "full" otherwise.
 *  Read through try/catch: where the API is missing (Firefox, Safari) or throws, the answer is "full" and nothing changes. */
export type PreloadNetwork = "full" | "slow" | "off";
export function preloadNetwork(): PreloadNetwork {
  try {
    const c = (navigator as unknown as { connection?: { saveData?: unknown; effectiveType?: unknown } }).connection;
    if (c === undefined || c === null) return "full";
    if (c.saveData === true) return "off";
    const t = c.effectiveType;
    if (t === "slow-2g" || t === "2g" || t === "3g") return "slow";
  } catch { /* an unreadable connection API changes nothing */ }
  return "full";
}

/** True when every picture now in the page has loaded or failed. */
function picturesSettled(): boolean {
  try {
    const imgs = document.querySelectorAll("img");
    for (let i = 0; i < imgs.length; i++) if (!imgs[i].complete) return false;
  } catch { /* no document: nothing to wait for */ }
  return true;
}

function tabHidden(): boolean {
  try { return document.visibilityState === "hidden"; } catch { return false; }
}

export interface PreloadGateHandlers {
  /** The gate is open (or the tab is shown again): start or resume the reads. */
  readonly start: () => void;
  /** The tab is hidden: no new read may start until `start` is called again. */
  readonly stop: () => void;
  /** True: a quiet moment, pictures may be asked for. False: input arrived, they wait. */
  readonly pictures: (quiet: boolean) => void;
}

/** Runs the gate described above; returns a cancel that removes every listener and timer. */
export function startPreloadGate(h: PreloadGateHandlers): () => void {
  let cancelled = false;
  let running = false;
  let calm = false;
  let idle = false;
  let lastInput = Date.now();
  let timer: number | null = null;
  const t0 = Date.now();
  const clear = (): void => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
  };
  const arm = (): void => {
    clear();
    if (cancelled || !idle || (running && calm)) return;
    timer = window.setTimeout(check, PICTURE_POLL_MS);
  };
  const onInput = (): void => {
    lastInput = Date.now();
    if (calm) {
      calm = false;
      h.pictures(false);
      arm();
    }
  };
  const onVisibility = (): void => {
    if (tabHidden() && running) {
      running = false;
      h.stop();
    }
    onInput();
    arm();
  };
  const check = (): void => {
    timer = null;
    if (cancelled) return;
    const now = Date.now();
    if (!tabHidden() && (running || now - t0 >= HOME_PRELOAD_PICTURES_MS || picturesSettled())) {
      if (!running) {
        running = true;
        h.start();
      }
      if (!calm && now - lastInput >= HOME_PRELOAD_QUIET_MS) {
        calm = true;
        h.pictures(true);
      }
    }
    arm();
  };
  for (const e of INPUT_EVENTS) window.addEventListener(e, onInput, { capture: true, passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  const cancelIdle = whenIdle(() => { idle = true; if (!cancelled) arm(); });
  return () => {
    cancelled = true;
    clear();
    cancelIdle();
    document.removeEventListener("visibilitychange", onVisibility);
    for (const e of INPUT_EVENTS) window.removeEventListener(e, onInput, { capture: true } as EventListenerOptions);
  };
}
