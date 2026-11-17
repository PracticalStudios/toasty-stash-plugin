/**
 * Runs `work` once the page has painted and the browser is idle (after two animation frames, then requestIdleCallback with a 5 s timeout;
 * a plain timer where the browser has none). Returns a cancel that leaves no timer or callback behind. Used by Home's chip prefetch.
 */
export function whenIdle(work: () => void): () => void {
  let done = false;
  let frame = 0;
  let idle: number | null = null;
  let timer: number | null = null;
  const w = window as unknown as {
    requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  const run = (): void => {
    if (done) return;
    done = true;
    work();
  };
  const idleStep = (): void => {
    if (done) return;
    if (typeof w.requestIdleCallback === "function") idle = w.requestIdleCallback(run, { timeout: 5000 });
    else timer = window.setTimeout(run, 2000);
  };
  try {
    frame = requestAnimationFrame(() => { frame = requestAnimationFrame(idleStep); });
  } catch {
    timer = window.setTimeout(idleStep, 500);
  }
  return () => {
    done = true;
    try {
      if (frame !== 0) cancelAnimationFrame(frame);
      if (idle !== null && typeof w.cancelIdleCallback === "function") w.cancelIdleCallback(idle);
      if (timer !== null) window.clearTimeout(timer);
    } catch { /* nothing left to cancel */ }
  };
}
