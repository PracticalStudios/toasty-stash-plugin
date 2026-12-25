/**
 * D257: the hold on a Home chip. Held 500 ms with any pointer, or right-clicked, or Shift + F10 / the Menu key on the focused chip: the chip's
 * `onHold` runs once (a row chip opens Stash's own list, For you opens its window). A move of more than 18 px, an early release, a lost pointer
 * (the bar took the touch to scroll) or a blur cancels it, and the click that follows a completed hold is swallowed. While held the chip carries
 * `is-holding` (hm-02.css fills it left to right). It lives on the chip bar's element and finds a chip by `data-hold-chip`; the shared
 * Pressable is not touched. A touch hold is timed here: a held touch fires a click and no contextmenu event (checked on 7799), and where a
 * phone browser does send one, it is answered once and its menu is not shown.
 */
import * as React from "react";

export const HOLD_MS = 500;
export const HOLD_SLOP_PX = 18;
/** The For you chip keeps its own right-click and keys (Pressable onMenu); only the pointer hold is added to it. */
const OWN_MENU_ID = "foryou";
const SECOND_FIRE_GUARD_MS = 700;
const CLICK_GUARD_MS = 400;

export function useChipHold(root: React.RefObject<HTMLElement | null>, onHold: (chipId: string, chip: HTMLElement) => void): void {
  const hold = React.useRef(onHold);
  hold.current = onHold;
  React.useEffect(() => {
    const el = root.current;
    if (el === null) return undefined;
    let timer: number | null = null;
    let active: { chip: HTMLElement; id: string; x: number; y: number; pointerId: number } | null = null;
    let swallowUntil = 0;
    let lastFire = { id: "", at: -1e9 };

    const chipOf = (target: EventTarget | null): HTMLElement | null => {
      const t = target instanceof Element ? target.closest<HTMLElement>(".ts-chip[data-hold-chip]") : null;
      return t !== null && el.contains(t) && !t.classList.contains("is-disabled") ? t : null;
    };
    const stopListening = (): void => {
      document.removeEventListener("pointermove", onMove, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onCancel, true);
      window.removeEventListener("blur", onCancel);
      window.removeEventListener("scroll", onCancel, true);
    };
    const clearPress = (): void => {
      // A completed hold ends with the release: the click that follows it is swallowed for a moment.
      if (swallowUntil === Number.POSITIVE_INFINITY) swallowUntil = performance.now() + CLICK_GUARD_MS;
      if (timer !== null) { window.clearTimeout(timer); timer = null; }
      if (active !== null) active.chip.classList.remove("is-holding");
      active = null;
      stopListening();
    };
    const fire = (id: string, chip: HTMLElement): void => {
      const now = performance.now();
      if (lastFire.id === id && now - lastFire.at < SECOND_FIRE_GUARD_MS) return;
      lastFire = { id, at: now };
      hold.current(id, chip);
    };
    function onMove(e: PointerEvent): void {
      if (active === null || e.pointerId !== active.pointerId) return;
      if (Math.hypot(e.clientX - active.x, e.clientY - active.y) > HOLD_SLOP_PX) clearPress();
    }
    function onUp(e: PointerEvent): void {
      if (active === null || e.pointerId !== active.pointerId) return;
      clearPress();
    }
    function onCancel(): void { clearPress(); }

    const onDown = (e: PointerEvent): void => {
      // A mouse hold is the primary button; the right button is the contextmenu path. Any touch or pen contact holds.
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.pointerType !== "mouse" && !e.isPrimary) return;
      clearPress();
      swallowUntil = 0;
      const chip = chipOf(e.target);
      if (chip === null) return;
      const id = chip.dataset["holdChip"] ?? "";
      active = { chip, id, x: e.clientX, y: e.clientY, pointerId: e.pointerId };
      chip.classList.add("is-holding");
      document.addEventListener("pointermove", onMove, true);
      document.addEventListener("pointerup", onUp, true);
      document.addEventListener("pointercancel", onCancel, true);
      window.addEventListener("blur", onCancel);
      window.addEventListener("scroll", onCancel, true);
      timer = window.setTimeout(() => {
        timer = null;
        if (active === null) return;
        const { chip: c, id: cid } = active;
        swallowUntil = Number.POSITIVE_INFINITY; // until the release (then CLICK_GUARD_MS more): the click of this press is not a press
        fire(cid, c);
      }, HOLD_MS);
    };
    const onClickCapture = (e: MouseEvent): void => {
      if (swallowUntil === 0) return;
      if (performance.now() > swallowUntil) { swallowUntil = 0; return; }
      if (chipOf(e.target) === null) return;
      e.preventDefault();
      e.stopPropagation();
      swallowUntil = 0;
    };
    const onContextMenu = (e: MouseEvent): void => {
      const chip = chipOf(e.target);
      if (chip === null) return;
      const id = chip.dataset["holdChip"] ?? "";
      if (id === OWN_MENU_ID) return; // For you: its own handler answers right-click
      e.preventDefault();
      e.stopPropagation();
      clearPress();
      fire(id, chip);
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      const isMenuKey = e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey);
      if (!isMenuKey || !(e.target instanceof HTMLElement) || !e.target.classList.contains("ts-chip")) return;
      const chip = chipOf(e.target);
      if (chip === null) return;
      const id = chip.dataset["holdChip"] ?? "";
      if (id === OWN_MENU_ID) return;
      e.preventDefault();
      e.stopPropagation();
      fire(id, chip);
    };

    el.addEventListener("pointerdown", onDown, true);
    el.addEventListener("click", onClickCapture, true);
    el.addEventListener("contextmenu", onContextMenu, true);
    el.addEventListener("keydown", onKeyDown, true);
    return () => {
      clearPress();
      el.removeEventListener("pointerdown", onDown, true);
      el.removeEventListener("click", onClickCapture, true);
      el.removeEventListener("contextmenu", onContextMenu, true);
      el.removeEventListener("keydown", onKeyDown, true);
    };
  }, [root]);
}
