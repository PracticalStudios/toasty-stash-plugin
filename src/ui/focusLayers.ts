// UI-04 / UI-05 / UI-09 shared: the stack of open layers (sheets, anchored windows, menus) and the one rule of focus between them.
//  - A layer is { its root element, its opener (the control focus returns to) }. Opening pushes it; closing removes it.
//  - Only the TOP layer traps Tab, takes Escape and pulls stray focus back (isTopLayer); the pull-back lives HERE, once, for every kind
//    of layer: focus that lands in a lower layer, or (when some open layer is modal, i.e. a sheet) anywhere else on the page behind,
//    is moved to the top layer's first control (else its root). A window or menu with no modal layer below it is not modal: focus in the
//    page behind it is left alone. Focus in a dialog we do not own (OTHER_LAYER) is left alone. A layer that sits under it, and a layer
//    reached through a React portal (a window inside a sheet's React children), never acts on a key meant for the top one.
//  - Closing returns focus once, after every layer that closes in the same render has closed (the work waits for a microtask):
//    to the nearest opener that is still in the document and not inside a layer that is closing in the same batch; else the
//    next one down; the last one tried is the first opener. When none of those openers is usable and a layer stays open, focus goes into
//    the top layer that stays open (its first control, else its root); never to the body while a candidate exists. Nothing is moved
//    when focus has meanwhile gone somewhere live.
// No React in here: it is a plain module, so the sheet, the window and the menu use it the same way.

export interface FocusLayer {
  readonly id: number;
  /** The layer's root element, read when needed (it may not exist yet when the layer opens). */
  readonly getRoot: () => HTMLElement | null;
  readonly opener: HTMLElement | null;
  /** The openers further up: the opener of the layer the opener sat in, and so on (tried in order when the opener is gone from the page). */
  readonly chain?: ReadonlyArray<HTMLElement>;
  /** The root as last seen (kept for the batch after the layer has left, when its element may be gone). */
  lastRoot: HTMLElement | null;
  /** True for a layer that makes the page behind it inert (a sheet): focus in the page behind is pulled back while it is open. */
  readonly modal: boolean;
}

let serial = 0;
const stack: FocusLayer[] = [];
let batch: FocusLayer[] = [];
let scheduled = false;

/** The control that has focus now, as an opener: null for the page itself (body). */
export function currentOpener(): HTMLElement | null {
  const a = typeof document !== "undefined" ? document.activeElement : null;
  return a instanceof HTMLElement && a !== document.body ? a : null;
}

/** The openers up the chain from `opener`: for each layer (open, or closed in this same batch) whose root holds the element, that layer's opener. */
function openerChain(opener: HTMLElement | null): HTMLElement[] {
  const out: HTMLElement[] = [];
  let el = opener;
  for (let guard = 0; el && guard < 16; guard++) {
    const cur: HTMLElement = el;
    const holder = stack.concat(batch).filter((l) => { const r = l.getRoot() || l.lastRoot; return !!r && r.contains(cur); }).sort((a, b) => b.id - a.id)[0];
    if (!holder || !holder.opener || out.indexOf(holder.opener) >= 0) break;
    out.push(holder.opener);
    el = holder.opener;
  }
  return out;
}

/** A layer opens: it goes on top of the stack. */
export function openLayer(getRoot: () => HTMLElement | null, opener: HTMLElement | null, modal = false): FocusLayer {
  // An opener that sits inside a layer closing in this same render (dialog A's confirm opens dialog B) is unmounted soon:
  // B then hands on A's own opener, so focus can return to a control that stays.
  const chain = openerChain(opener);
  const via = batch.find((l) => { const r = l.getRoot() || l.lastRoot; return !!opener && !!r && r.contains(opener); });
  if (via) opener = via.opener;
  const layer: FocusLayer = { id: ++serial, getRoot, opener, chain, lastRoot: null, modal };
  if (stack.length === 0 && typeof document !== "undefined") document.addEventListener("focusin", onFocusIn);
  stack.push(layer);
  return layer;
}

/** Layers outside the shared stack that focus may be in while a layer is on top (a dialog we do not own). */
const OTHER_LAYER = ".ts-dialog, [data-ts-layer]";
const TABBABLE = "a[href], button:not([disabled]), input:not([disabled]):not([type=\"hidden\"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex=\"-1\"]), [contenteditable=\"true\"]";

function seen(el: HTMLElement): boolean {
  return !el.hidden && el.getAttribute("aria-hidden") !== "true" && (el.getClientRects().length > 0 || el.offsetParent !== null || getComputedStyle(el).position === "fixed");
}

/** Focus into a layer: its first visible control, else the root itself. */
function focusInto(root: HTMLElement): void {
  const first = Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).find((el) => seen(el) && el.tabIndex >= 0);
  try { (first || root).focus({ preventScroll: true }); } catch { /* focus is a courtesy */ }
}

/** The one pull-back: the top layer takes back focus that lands in a lower layer or in the page behind a modal layer. */
function onFocusIn(e: FocusEvent): void {
  const top = stack[stack.length - 1];
  const t = e.target;
  if (!top || !(t instanceof Element)) return;
  const root = top.getRoot();
  if (!root || root.contains(t)) return;
  if (t.closest(OTHER_LAYER)) return;
  const inLower = stack.some((l) => l !== top && !!l.getRoot()?.contains(t));
  if (!inLower && !stack.some((l) => l.modal)) return;
  focusInto(root);
}

export function isTopLayer(layer: FocusLayer | null): boolean {
  return !!layer && stack[stack.length - 1] === layer;
}

export function isOpenLayer(layer: FocusLayer | null): boolean {
  return !!layer && stack.indexOf(layer) >= 0;
}

export function topLayer(): FocusLayer | null {
  return stack.length ? stack[stack.length - 1] : null;
}

/** True when `target` is in the DOM of the layer (a React-portal child is not: its event may still bubble through React). */
export function inLayer(layer: FocusLayer | null, target: EventTarget | null): boolean {
  const root = layer ? layer.getRoot() : null;
  return !!root && target instanceof Node && root.contains(target);
}

function usable(el: HTMLElement | null, closing: FocusLayer[]): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  for (const l of closing) {
    const r = l.getRoot() || l.lastRoot;
    if (r && r.contains(el)) return false;
  }
  return true;
}

function flush(): void {
  scheduled = false;
  const closing = batch;
  batch = [];
  if (closing.length === 0) return;
  const now = typeof document !== "undefined" ? document.activeElement : null;
  const lost = !now || now === document.body || closing.some((l) => { const r = l.getRoot() || l.lastRoot; return !!r && r.contains(now); });
  if (!lost) return;
  const topFirst = closing.slice().sort((a, b) => b.id - a.id);
  for (const l of topFirst) {
    // the opener, else (when it has left the page: a menu item whose menu closed) the opener of the layer it sat in, up the chain
    const cands = [l.opener, ...(l.chain || [])];
    for (const c of cands) {
      if (!usable(c, closing)) continue;
      try { c.focus({ preventScroll: true }); } catch { /* focus is a courtesy */ }
      return;
    }
  }
  // no opener is usable: into the top layer that stays open (never the body while a candidate exists)
  const stay = stack[stack.length - 1];
  const root = stay ? stay.getRoot() : null;
  if (root && root.isConnected) { focusInto(root); return; }
  // the chain ends and no layer stays: the page's main region (never the body while it exists)
  const main = typeof document !== "undefined" ? document.querySelector<HTMLElement>("main, [role=\"main\"], .ts-screen") : null;
  if (main && main.isConnected) focusInto(main);
}

/** A layer closes (unmount, `open` false, a close of any kind). Safe to call twice. Returns true the first time. */
export function closeLayer(layer: FocusLayer | null): boolean {
  if (!layer) return false;
  const at = stack.indexOf(layer);
  if (at < 0) return false;
  layer.lastRoot = layer.getRoot() || layer.lastRoot;
  stack.splice(at, 1);
  if (stack.length === 0 && typeof document !== "undefined") document.removeEventListener("focusin", onFocusIn);
  batch.push(layer);
  if (!scheduled) {
    scheduled = true;
    Promise.resolve().then(flush);
  }
  return true;
}
