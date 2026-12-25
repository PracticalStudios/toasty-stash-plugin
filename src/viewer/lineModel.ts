/**
 * IV-13 lineModel.ts: the gallery line's motion and gesture state (no DOM, no React; time comes in as numbers), a port of the app's
 * viewer_counter.dart state, viewer_counter_gesture.dart and the growth. Desktop forms: a hover (or a press) makes the segments taller
 * (100 ms delay, 120 ms ease-out), a click selects the image under the pointer on release, a drag moves the strip 1 to 1 after 8 px (left =
 * next), a release faster than 500 px/s coasts (5 % of the speed kept per second, stops under 2 images/s), past the ends the strip gives
 * (rubber band, springs back over 340 ms), a page change from elsewhere slides the strip over 340 ms. Reduced motion: everything lands at once.
 *
 * Calls: `down / move / up / cancel` (pointer), `hover(bool)`, `setIndex(i)` (the viewer's photo changed), then `step(now)` each frame while
 * `animating`. The model reports through `events`: onScrub(i | null) as the app (the photo layer shows image i while a gesture chooses),
 * onSeek(i) when a gesture ends on another image.
 */
import { LINE_TOUCH_HEIGHT, friction, growCurve, indexAtOffset, rubber, slideCurve, slotOf } from "./lineMath";
import type { Friction, LineMetrics } from "./lineMath";

export const LINE_SLIDE_MS = 340;
export const LINE_GROW_DELAY_MS = 100;
export const LINE_GROW_MS = 120;
export const LINE_TOUCH_SLOP = 8;
export const LINE_MIN_FLING = 500;
export const LINE_FLING_DRAG = 0.05;
export const LINE_FLING_STOP = 2;

export interface LineEvents {
  onSeek(index: number): void;
  onScrub(index: number | null): void;
}

export interface LineModelOptions {
  readonly total: number;
  readonly index: number;
  readonly metrics: LineMetrics;
  readonly rtl: boolean;
  readonly reduced: boolean;
  readonly interactive: boolean;
  readonly events: LineEvents;
}

export class LineModel {
  total: number;
  metrics: LineMetrics;
  rtl: boolean;
  reduced: boolean;
  interactive: boolean;
  events: LineEvents;
  /** The viewer's photo (the line's pending choice until the viewer catches up). */
  private viewerIndex: number;
  private scrubIdx: number | null = null;
  private held = false;
  private dragging = false;
  private from = 0;
  private g = 0;
  private tapIndex: number | null = null;
  private caught = false;
  private tickIndex: number | null = null;
  private scrubbing = false;
  private downX = 0;
  private cFrom: number;
  private cTo: number;
  private slideAt: number | null = null;
  private pressing = false;
  private hot = false;
  private tc = 0;
  private t = 0;
  private growAt: number | null = null;
  private gFrom = 0;
  private gDur = 0;
  private gT1 = 0;
  private fling: { readonly sim: Friction; readonly at: number } | null = null;
  private lastNow = 0;
  private samples: { x: number; at: number }[] = [];
  private reconcileFor: number | null = null;

  constructor(o: LineModelOptions) {
    this.total = o.total;
    this.metrics = o.metrics;
    this.rtl = o.rtl;
    this.reduced = o.reduced;
    this.interactive = o.interactive;
    this.events = o.events;
    this.viewerIndex = o.index;
    this.cFrom = this.cTo = o.index;
  }

  get last(): number { return this.total - 1; }
  private get idx(): number { return Math.min(Math.max(this.scrubIdx ?? this.viewerIndex, 0), Math.max(0, this.last)); }
  private get slot(): number { return slotOf(this.metrics); }
  private get raw(): number { return this.from + this.g / this.slot; }
  /** The selection while a drag or fling is in flight; null otherwise. */
  private get pos(): number | null {
    return this.dragging ? Math.min(Math.max(rubber(this.raw, this.last), 0), this.last) : null;
  }
  /** The image the line shows as chosen (the pill's number and the active segments follow it). */
  get selected(): number {
    const p = this.pos;
    return Math.min(Math.max(p === null ? this.idx : Math.round(p), 0), Math.max(0, this.last));
  }
  /** The resting centre (mid-slide included). */
  private centerAt(now: number): number {
    if (this.slideAt === null) return this.cTo;
    const u = Math.min(1, Math.max(0, (now - this.slideAt) / LINE_SLIDE_MS));
    return this.cFrom + (this.cTo - this.cFrom) * slideCurve(u);
  }
  /** The centre the strip is drawn at: the finger's (rubber-banded) while held; else the resting centre. */
  get drawCenter(): number { return this.held ? rubber(this.raw, this.last) : this.centerAt(this.lastNow); }
  /** Pressed progress for the drawn height (0 at rest, 1 fully tall). */
  get grown(): number { return this.t; }
  get isHeld(): boolean { return this.held; }
  get isDragging(): boolean { return this.dragging; }
  get isFlinging(): boolean { return this.fling !== null; }
  get animating(): boolean { return this.slideAt !== null || this.growAt !== null || this.fling !== null; }

  /** The pointer's distance from the line's axis → the image under it. */
  hit(dx: number): number {
    return indexAtOffset(this.metrics, this.total, this.drawCenter, dx, this.rtl);
  }

  // ---- time ----
  step(now: number): void {
    this.lastNow = now;
    if (this.slideAt !== null && now - this.slideAt >= LINE_SLIDE_MS) { this.slideAt = null; this.cFrom = this.cTo; }
    if (this.growAt !== null) this.growTick(now);
    const f = this.fling;
    if (f !== null) {
      const s = Math.max(0, (now - f.at) / 1000);
      const raw = this.from + f.sim.x(s) / this.slot;
      if (raw <= 0 || raw >= this.last) {
        this.g = (Math.min(Math.max(raw, 0), this.last) - this.from) * this.slot;
        this.fling = null;
        this.commit();
      } else if (Math.abs(f.sim.dx(s)) < LINE_FLING_STOP * this.slot) {
        this.g = f.sim.x(s);
        this.fling = null;
        this.commit();
      } else {
        this.g = f.sim.x(s);
        this.tick();
      }
    }
  }

  private growTick(now: number): void {
    const elapsed = now - (this.growAt as number);
    if (this.pressing) {
      const p = Math.min(1, Math.max(0, (elapsed - LINE_GROW_DELAY_MS) / this.gDur));
      this.tc = this.gFrom + (1 - this.gFrom) * p;
      this.t = growCurve(this.tc);
      if (elapsed >= LINE_GROW_DELAY_MS + this.gDur) { this.growAt = null; this.tc = this.t = 1; }
    } else {
      const u = Math.min(1, elapsed / LINE_SLIDE_MS);
      this.t = this.gT1 * (1 - slideCurve(u));
      this.tc = this.t;
      if (u >= 1) { this.growAt = null; this.tc = this.t = 0; }
    }
  }

  private press(now: number): void {
    if (this.reduced) { this.growAt = null; this.tc = this.t = 1; return; }
    if (this.pressing && this.growAt !== null) return;
    if (this.t >= 1) { this.pressing = true; return; }
    this.pressing = true;
    this.gFrom = this.tc;
    this.gDur = Math.max(1, LINE_GROW_MS * (1 - this.tc));
    this.growAt = now;
  }

  private shrink(now: number): void {
    if (this.reduced) { this.growAt = null; this.tc = this.t = 0; return; }
    this.pressing = false;
    this.gT1 = this.t;
    if (this.t <= 0) { this.growAt = null; return; }
    this.growAt = now;
  }

  /** The pointer is over the line (the app's pressed look on a hover) or left it; a held gesture keeps the line grown. */
  hover(on: boolean, now: number): void {
    this.lastNow = now;
    this.hot = on;
    if (on) this.press(now);
    else if (!this.held) this.shrink(now);
  }

  // ---- the viewer's photo ----
  setIndex(i: number, now: number): void {
    this.lastNow = now;
    if (i === this.viewerIndex) return;
    this.viewerIndex = i;
    this.scrubIdx = null;
    // a finger still down keeps its drag, re-anchored on the new photo; a tap in progress ends without a seek
    if (this.held && this.fling === null) {
      const at = i;
      this.slideAt = null;
      this.cFrom = this.cTo = at;
      this.from = at;
      this.g = 0;
      this.tapIndex = null;
      this.samples = [];
      if (this.dragging) {
        this.tickIndex = i;
        if (this.scrubbing) this.events.onScrub(i);
      }
      return;
    }
    const c0 = this.drawCenter;
    if (this.held) this.abandon(now);
    if (this.cTo !== i) this.slideTo(c0, i, now);
  }

  setTotal(total: number): void { this.total = total; }

  private slideTo(from: number, to: number, now: number): void {
    this.cFrom = from;
    this.cTo = to;
    this.slideAt = this.reduced || from === to ? null : now;
    if (this.reduced) this.cFrom = to;
  }

  private freeze(now: number): void {
    const c = this.centerAt(now);
    this.slideAt = null;
    this.cFrom = this.cTo = c;
  }

  // ---- the pointer ----
  /** `dx`: the pointer's distance from the line's axis; `x`: its x (for the slop and speed). */
  down(dx: number, x: number, now: number): void {
    if (!this.interactive) return;
    this.lastNow = now;
    if (this.fling !== null) {
      const p = this.pos;
      this.fling = null;
      this.caught = true;
      this.from = p ?? this.drawCenter;
    } else {
      this.caught = false;
      this.dragging = false;
      this.tapIndex = this.hit(dx);
      this.from = this.drawCenter;
    }
    this.freeze(now);
    this.g = 0;
    this.held = true;
    this.downX = x;
    this.samples = [{ x, at: now }];
    this.press(now);
  }

  move(x: number, now: number): void {
    if (!this.held || this.fling !== null) return;
    this.lastNow = now;
    // the strip follows the pointer from the press (the app counts the drag from touch-down, slop included)
    const travel = x - this.downX;
    this.g = this.rtl ? travel : -travel;
    this.samples.push({ x, at: now });
    while (this.samples.length > 1 && now - this.samples[0]!.at > 100) this.samples.shift();
    if (!this.dragging && Math.abs(travel) >= LINE_TOUCH_SLOP) {
      this.dragging = true;
      this.tapIndex = null;
      this.caught = false;
      if (this.tickIndex === null) this.tickIndex = this.idx;
    }
    if (this.dragging) this.tick();
  }

  /** The pointer went up (px/s speed is worked out from the recent moves). */
  up(now: number): void {
    if (!this.held) return;
    this.lastNow = now;
    if (!this.dragging) {
      const at = this.tapIndex;
      this.tapIndex = null;
      if (this.caught) return this.commit();
      return this.settle(this.interactive && at !== null ? at : this.idx, now);
    }
    const first = this.samples[0];
    const lastS = this.samples[this.samples.length - 1];
    const v = first !== undefined && lastS !== undefined && lastS.at > first.at ? ((lastS.x - first.x) / (lastS.at - first.at)) * 1000 : 0;
    this.dragEnd(v, now);
  }

  cancel(now: number): void {
    if (!this.held) return;
    this.lastNow = now;
    if (this.caught) return this.commit();
    this.settle(this.idx, now);
  }

  private dragEnd(velocity: number, now: number): void {
    if (Math.abs(velocity) < LINE_MIN_FLING) return this.commit();
    const s = this.slot;
    const sim = friction(LINE_FLING_DRAG, this.g, this.rtl ? velocity : -velocity);
    if (this.reduced) {
      const raw = this.from + sim.finalX / s;
      this.g = (Math.min(Math.max(raw, 0), this.last) - this.from) * s;
      return this.commit();
    }
    this.fling = { sim, at: now };
  }

  private commit(): void {
    const p = this.pos;
    this.settle(p === null ? this.idx : Math.min(Math.max(Math.round(p), 0), this.last), this.lastNow);
  }

  /** A selection tick: the viewer hears each new image to show (no haptics on desktop). */
  private tick(): void {
    const at = this.selected;
    if (at === this.tickIndex) return;
    this.tickIndex = at;
    this.scrubbing = true;
    this.events.onScrub(at);
  }

  private settle(at: number, now: number): void {
    const c0 = this.drawCenter;
    this.fling = null;
    const prev = this.idx;
    const shown = this.tickIndex;
    this.held = false;
    this.dragging = false;
    this.caught = false;
    this.tapIndex = null;
    if (at !== prev) this.scrubIdx = at;
    this.tickIndex = null;
    this.slideTo(c0, at, now);
    if (this.hot) this.press(now);
    else this.shrink(now);
    if (at !== prev) {
      if (shown !== at) { this.scrubbing = true; this.events.onScrub(at); }
      this.events.onSeek(at);
      this.reconcileFor = at;
    }
    this.endScrub();
  }

  private abandon(now: number): void {
    this.fling = null;
    this.held = false;
    this.dragging = false;
    this.caught = false;
    this.tapIndex = null;
    this.tickIndex = null;
    if (this.hot) this.press(now);
    else this.shrink(now);
    this.endScrub();
  }

  private endScrub(): void {
    if (!this.scrubbing) return;
    this.scrubbing = false;
    this.events.onScrub(null);
  }

  /** F8: a seek the viewer skipped must not leave the line on a photo it never reached: call after the frame that would show it. */
  reconcile(now: number): void {
    const at = this.reconcileFor;
    this.reconcileFor = null;
    if (at === null || this.scrubIdx !== at || this.viewerIndex === at) return;
    this.lastNow = now;
    const c0 = this.drawCenter;
    this.scrubIdx = null;
    this.slideTo(c0, this.viewerIndex, now);
  }

  get needsReconcile(): boolean { return this.reconcileFor !== null; }
}
