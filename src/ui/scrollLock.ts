// UI-04 / UI-14 shared: the scroll lock of the page behind a modal layer (a sheet, a dialog). A counted lock: two layers open at
// once lock once, and the page's own overflow and padding come back when the last one closes. No React in here.
let locks = 0;
let saved: { html: Inline; body: Inline; pad: string } | null = null;

/** A modal layer opens: the page behind stops scrolling. The width the page really gains when it stops scrolling (the layout width of the root,
 *  measured before and after: the scrollbar's room, 0 with an overlay scrollbar or with a reserved gutter, which `overflow: hidden` keeps) is
 *  kept as padding so the page does not shift. `clientWidth` is not used: with a reserved gutter Chromium reports the full width in it while the
 *  layout keeps the gutter. */
export function lockScroll(): void {
  if (locks++ > 0) return;
  const de = document.documentElement;
  const b = document.body;
  const before = de.getBoundingClientRect().width;
  saved = { html: readOverflow(de), body: readOverflow(b), pad: b.style.paddingRight };
  // Lock the ONE element whose overflow the viewport takes: the root's when it sets one, else the body's. Hiding both made the body a
  // scroll container of its own (it stops being propagated), so every sticky bar re-anchored to the body's top, 48 px (Stash's navbar)
  // lower, and the page behind the sheet jumped down; the page's own scroll position and layout stay put this way.
  if (getComputedStyle(de).overflow !== "visible") de.style.overflow = "hidden";
  else b.style.overflow = "hidden";
  const gained = de.getBoundingClientRect().width - before;
  if (gained > 0) b.style.paddingRight = (parseFloat(getComputedStyle(b).paddingRight) || 0) + gained + "px";
}

/** The matching close. */
export function unlockScroll(): void {
  if (locks === 0 || --locks > 0 || !saved) return;
  restoreOverflow(document.documentElement, saved.html);
  restoreOverflow(document.body, saved.body);
  document.body.style.paddingRight = saved.pad;
  saved = null;
}

type Inline = { all: [string, string]; x: [string, string]; y: [string, string] };
/** The element's inline overflow exactly: the shorthand reads "" when only overflow-x or overflow-y is set inline, so the longhands are kept too. */
function readOverflow(e: HTMLElement): Inline {
  const g = (p: string): [string, string] => [e.style.getPropertyValue(p), e.style.getPropertyPriority(p)];
  return { all: g("overflow"), x: g("overflow-x"), y: g("overflow-y") };
}
function restoreOverflow(e: HTMLElement, v: Inline): void {
  e.style.removeProperty("overflow");
  e.style.removeProperty("overflow-x");
  e.style.removeProperty("overflow-y");
  if (v.all[0] !== "") e.style.setProperty("overflow", v.all[0], v.all[1]);
  else {
    if (v.x[0] !== "") e.style.setProperty("overflow-x", v.x[0], v.x[1]);
    if (v.y[0] !== "") e.style.setProperty("overflow-y", v.y[0], v.y[1]);
  }
}
