// The toast of src/ui/staleChunk.ts: "This page needs a reload" with a Reload action. Screens side (imported by registerAppText.ts), so its words come
// from the full table and it costs a Stash page that is not ours nothing. Plain DOM (it must work when a chunk of ours is gone), one at a time, 8 s.
import { tw } from "../core/stringsWeb";

function show(): void {
  try {
    if (!navigator.onLine) return; // a file that cannot arrive offline is not a rebuilt page: the connection block says so, not this toast
    if (document.querySelector(".ts-stale")) return;
    const r = document.createElement("div");
    const b = document.createElement("button");
    r.className = "ts-stale";
    r.setAttribute("role", "status");
    r.style.cssText = "position:fixed;z-index:2000;top:calc(var(--toasty-strip-h,0px) + 1rem);left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:1rem;padding:.5rem;border:1px solid var(--ts-border);border-radius:.5rem;background:var(--ts-raised);color:var(--ts-text);font:var(--ts-body-md)";
    r.append(document.createTextNode(tw("webReloadToast")), b);
    b.textContent = tw("webReloadAction");
    b.style.cssText = "font:inherit;color:inherit;background:var(--ts-fill-strong);border:0;border-radius:.5rem;padding:.5rem 1rem;cursor:pointer";
    b.onclick = () => location.reload();
    document.body.append(r);
    setTimeout(() => r.remove(), 8000);
  } catch {
    /* no toast */
  }
}

if (typeof window !== "undefined") (window as unknown as { _tsStale?: () => void })._tsStale = show;
