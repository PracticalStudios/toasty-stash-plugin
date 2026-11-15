// WATCH-02A (G-WATCH-003): the first-frame gate of the watch page's stage, the browser form of the app's FirstFrameGate
// (first_frame_gate.dart) and PlayerPoster (player_poster.dart).
//
// App rule: the picture over the video goes only when the surface really shows a frame. "Ready" alone is too early (the native
// player was ready a few vsyncs before its texture had a frame: the black stutters). A service that reports a real first frame
// decides alone (first_frame_gate.dart:7-12, :99-112); one that does not uses its own estimate: ready with a size and not
// buffering, then the position moves or it stays so for `settle` = 150 ms (:40-45, :114-131). A new native player (a stream
// switch) closes the gate again (:99-107 and :84-95). Browser mapping:
//  - the real-frame signal is `requestVideoFrameCallback` (the browser calls it when a frame has been handed to the compositor);
//    the cover opens on the animation frame after it ("reveal after the frame that composites it", preview_video_cover.dart:152-170);
//  - without that API the estimate runs on media events: readyState >= HAVE_CURRENT_DATA, a video size, not seeking; then the
//    position moves, or it stays for FIRST_FRAME_SETTLE_MS.
// Nothing here polls: callbacks and one timer at most. `arm()` closes the gate (a new source) and waits again.
export const FIRST_FRAME_SETTLE_MS = 150; // first_frame_gate.dart:44 (defaultSettle)

type FrameCallbackElement = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: { width: number; height: number; mediaTime: number }) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

export interface FirstFrameGate {
  /** The source just changed (call after `el.src` was set): closes the gate (onClose when it was open) and waits for a frame. */
  arm(expectedSrc: string): void;
  isOpen(): boolean;
  dispose(): void;
}

export function createFirstFrameGate(el: HTMLVideoElement, handlers: { onOpen: () => void; onClose: () => void }): FirstFrameGate {
  const v = el as FrameCallbackElement;
  let open = false;
  let epoch = 0;
  let frameId: number | null = null;
  let rafId: number | null = null;
  let settleId: number | null = null;
  let seenAt: number | null = null; // the position when the estimate first saw the video ready
  let expected = "";
  let disposed = false;
  const listeners: Array<[string, () => void]> = [];

  const clearWork = (): void => {
    if (frameId !== null && v.cancelVideoFrameCallback) { try { v.cancelVideoFrameCallback(frameId); } catch { /* gone */ } }
    frameId = null;
    if (rafId !== null) { window.cancelAnimationFrame(rafId); rafId = null; }
    if (settleId !== null) { window.clearTimeout(settleId); settleId = null; }
    for (const [n, f] of listeners) el.removeEventListener(n, f);
    listeners.length = 0;
    seenAt = null;
  };
  const reveal = (mine: number): void => {
    if (disposed || mine !== epoch || open) return;
    // After the frame that composites it.
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      if (disposed || mine !== epoch || open) return;
      open = true;
      handlers.onOpen();
    });
  };
  const sourceIsCurrent = (): boolean => expected === "" || el.currentSrc === expected || el.currentSrc === "";

  const arm = (src: string): void => {
    epoch++;
    const mine = epoch;
    clearWork();
    expected = src;
    if (open) { open = false; handlers.onClose(); }
    if (typeof v.requestVideoFrameCallback === "function") {
      const again = (): void => {
        frameId = v.requestVideoFrameCallback!((_now, meta) => {
          frameId = null;
          if (disposed || mine !== epoch) return;
          if (!sourceIsCurrent() || el.videoWidth === 0 || meta.width === 0) { again(); return; }
          reveal(mine);
        });
      };
      again();
      return;
    }
    // The estimate (no frame signal).
    const check = (): void => {
      if (disposed || mine !== epoch || open) return;
      const ready = el.readyState >= 2 && el.videoWidth > 0 && !el.seeking && sourceIsCurrent();
      if (!ready) { seenAt = null; if (settleId !== null) { window.clearTimeout(settleId); settleId = null; } return; }
      if (seenAt === null) {
        seenAt = el.currentTime;
        settleId = window.setTimeout(() => { settleId = null; reveal(mine); }, FIRST_FRAME_SETTLE_MS);
        return;
      }
      if (el.currentTime !== seenAt) { if (settleId !== null) { window.clearTimeout(settleId); settleId = null; } reveal(mine); }
    };
    for (const n of ["loadeddata", "playing", "timeupdate", "seeked", "canplay"]) {
      el.addEventListener(n, check);
      listeners.push([n, check]);
    }
    check();
  };

  return {
    arm,
    isOpen: () => open,
    dispose() { disposed = true; epoch++; clearWork(); },
  };
}
