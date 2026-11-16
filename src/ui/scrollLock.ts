// UI-04 / UI-14 shared: the scroll lock of the page behind a modal layer (a sheet, a dialog). A counted lock: two layers open at
// once lock once, and the page's own overflow and padding come back when the last one closes. No React in here.
let locks = 0;
let saved: { html: string; body: string; pad: string } | null = null;

/** A modal layer opens: the page behind stops scrolling. The width the page really gains when it stops scrolling (the layout width of the root,
 *  measured before and after: the scrollbar's room, 0 with an overlay scrollbar or with a reserved gutter, which `overflow: hidden` keeps) is
 *  kept as padding so the page does not shift. `clientWidth` is not used: with a reserved gutter Chromium reports the full width in it while the
 *  layout keeps the gutter. */
export function lockScroll(): void {
  if (locks++ > 0) return;
  const de = document.documentElement;
  const b = document.body;
  const before = de.getBoundingClientRect().width;
  saved = { html: de.style.overflow, body: b.style.overflow, pad: b.style.paddingRight };
  de.style.overflow = "hidden";
  b.style.overflow = "hidden";
  const gained = de.getBoundingClientRect().width - before;
  if (gained > 0) b.style.paddingRight = (parseFloat(getComputedStyle(b).paddingRight) || 0) + gained + "px";
}

/** The matching close. */
export function unlockScroll(): void {
  if (locks === 0 || --locks > 0 || !saved) return;
  document.documentElement.style.overflow = saved.html;
  document.body.style.overflow = saved.body;
  document.body.style.paddingRight = saved.pad;
  saved = null;
}
