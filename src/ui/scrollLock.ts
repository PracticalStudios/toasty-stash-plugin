// UI-04 / UI-14 shared: the scroll lock of the page behind a modal layer (a sheet, a dialog). A counted lock: two layers open at
// once lock once, and the page's own overflow and padding come back when the last one closes. No React in here.
let locks = 0;
let saved: { html: string; body: string; pad: string } | null = null;

/** A modal layer opens: the page behind stops scrolling (its scrollbar's width is kept as padding so the page does not shift). */
export function lockScroll(): void {
  if (locks++ > 0) return;
  const de = document.documentElement;
  const b = document.body;
  const bar = Math.max(0, window.innerWidth - de.clientWidth);
  saved = { html: de.style.overflow, body: b.style.overflow, pad: b.style.paddingRight };
  de.style.overflow = "hidden";
  b.style.overflow = "hidden";
  if (bar > 0) b.style.paddingRight = (parseFloat(getComputedStyle(b).paddingRight) || 0) + bar + "px";
}

/** The matching close. */
export function unlockScroll(): void {
  if (locks === 0 || --locks > 0 || !saved) return;
  document.documentElement.style.overflow = saved.html;
  document.body.style.overflow = saved.body;
  document.body.style.paddingRight = saved.pad;
  saved = null;
}
