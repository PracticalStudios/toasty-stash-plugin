/**
 * galleryPage.ts (owner 2026-11-19: "keep Stash's own gallery page but integrate it properly into the UI"): a click on a picture of Stash's
 * own gallery page (`/galleries/<id>`, Images tab) opens the plugin's image viewer, not Stash's lightbox. Lazy (the host chunk).
 *
 * How: one capture-phase click listener on the document, installed while the router is on that page (host.tsx). A plain left click on a
 * picture's thumbnail link (`.image-card a.image-card-link`, its magnifier button included) is taken before Stash's own handler runs, and
 * the viewer opens on that picture. The title link under a card (Stash's own image page), a click with Ctrl, Shift, Alt or Meta, a
 * middle click and the selection checkbox are left to Stash.
 * The list: the gallery's images in the order the page shows them (`sortby`, `sortdir`; position = (`p` - 1) x `perPage` + the card's place)
 * when the page has no search text or filter and no random order; otherwise the pictures on the page, in page order (an id list: a
 * filtered or shuffled page's position cannot be found in the gallery's own list). The remembered viewer order applies as it does to
 * every opener (Layer.tsx startingList: only when the page's order is the gallery default).
 * Cost: one closest() per click while on the page; nothing otherwise.
 */
import { IMAGE_LIST_PER_PAGE, galleryList, idList } from "./imageList";
import type { ImageListRef } from "./imageList";
import { isImageSortKey } from "../gallery/sorts";
import type { ImageSortKey } from "../gallery/sorts";
import { PLUGIN_ID } from "../shell/mount";
import { openViewer, viewerController } from "./open";
import type { ViewerOrigin } from "./open";

const CARD = ".image-card";
const LINK = ".image-card a.image-card-link";

/** The picture's id of a card link (`/images/<id>`, under the page's base), or null. */
export function imageIdOfLink(href: string | null): string | null {
  if (href === null) return null;
  const m = /\/images\/(\d+)(?:[/?#]|$)/.exec(href);
  return m === null ? null : m[1];
}

/** What the page shows: the pictures' ids in page order, the clicked one's place, and the address's list settings. */
export interface GalleryPageView {
  readonly galleryId: string;
  readonly ids: ReadonlyArray<string>;
  readonly place: number;
  readonly search: string;
}

/** The list the viewer opens on (see the file header). Pure. */
export function listForGalleryPage(v: GalleryPageView): ImageListRef {
  const q = new URLSearchParams(v.search);
  const imageId = v.ids[v.place] ?? null;
  const key = q.get("sortby") ?? "path";
  const filtered = (q.get("q") ?? "") !== "" || q.has("c") || q.has("filter");
  const shuffled = key.startsWith("random");
  if (filtered || shuffled || !isImageSortKey(key)) return idList(v.ids, { index: v.place, imageId });
  const page = Math.max(1, parseInt(q.get("p") ?? "1", 10) || 1);
  const perPageParam = parseInt(q.get("perPage") ?? "", 10);
  const perPage = perPageParam > 0 ? perPageParam : IMAGE_LIST_PER_PAGE;
  const direction = (q.get("sortdir") ?? "asc").toLowerCase() === "desc" ? "DESC" : "ASC";
  return galleryList(v.galleryId, {
    sort: { key: key as ImageSortKey, direction },
    index: (page - 1) * perPage + v.place,
    imageId,
  });
}

function originOf(el: Element): ViewerOrigin {
  const b = el.getBoundingClientRect();
  return { left: b.left, top: b.top, width: b.width, height: b.height };
}

/**
 * What the viewer needs and a Stash page does not have yet: the app's words (registerAppText, the whole strings table, about 150 KB) and
 * the screens stylesheet (the viewer's own rules; it stays once loaded, as after any of our screens). Both are asked for at the first
 * click, never at page load. A stylesheet that does not arrive in 5 s lets the viewer open anyway (unstyled is better than a dead click).
 */
export function readyForViewer(doc: Document = document): Promise<void> {
  const css = (): Promise<void> => {
    if (doc.querySelector('link[data-toasty="screens-css"]') !== null) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const link = doc.createElement("link");
      const url = new URL(`plugin/${PLUGIN_ID}/assets/app/screens.css`, doc.baseURI);
      url.searchParams.set("v", __TOASTY_BUILD__);
      link.rel = "stylesheet";
      link.href = url.toString();
      link.setAttribute("data-toasty", "screens-css");
      const timer = setTimeout(resolve, 5000);
      link.onload = () => { clearTimeout(timer); resolve(); };
      link.onerror = () => { clearTimeout(timer); link.remove(); resolve(); };
      doc.head.appendChild(link);
    });
  };
  return Promise.all([import("../ui/registerAppText").then(() => undefined, () => undefined), css()]).then(() => undefined);
}

/** Takes the clicks on the pictures of the gallery page `galleryId` until the returned function is called. */
export function installGalleryPageClicks(galleryId: string, doc: Document = document): () => void {
  const onClick = (e: MouseEvent): void => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target;
    if (!(target instanceof Element)) return;
    const link = target.closest(LINK);
    const card = link === null ? null : link.closest(CARD);
    if (link === null || card === null) return;
    const cards = Array.from(doc.querySelectorAll(CARD));
    const ids = cards.map((c) => imageIdOfLink(c.querySelector("a.image-card-link")?.getAttribute("href") ?? null));
    const place = cards.indexOf(card);
    if (place < 0 || ids.some((id) => id === null)) return; // a page this reading does not understand: Stash's own lightbox
    if (viewerController().env() === null) return; // the host has not attached: Stash's own lightbox
    e.preventDefault();
    e.stopPropagation();
    const list = listForGalleryPage({ galleryId, ids: ids as string[], place, search: location.search });
    const origin = originOf(card);
    void readyForViewer(doc).then(() => { if (!viewerController().isOpen()) openViewer(list, list.index, origin, false); });
  };
  doc.addEventListener("click", onClick, true);
  return () => doc.removeEventListener("click", onClick, true);
}
