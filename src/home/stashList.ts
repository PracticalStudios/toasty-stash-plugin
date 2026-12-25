/**
 * D257: the address of Stash's own list page for a Home row chip (the hold on a chip opens it). Pure: no React, no storage.
 * `/<page>?sortby=<sort>&sortdir=<asc|desc>[&q=<text>]&c=<criterion>&c=<criterion>`, the sort the chip shows (a Random sort carries its
 * seed: `sortby=random_<seed>`), the text as `q`, one `c` per filter condition written the way Stash's own list page writes them
 * (the saved shape with `type` in front, braces as parentheses, quotes as %22, every string value percent-encoded). Not carried: Stash's
 * display mode, zoom and page size. Checked item for item on the test Stash (decision page plugin-chip-to-stash.html, section 3).
 */
import type { BrowseKind, HomeRowSpec } from "./api";
import { DEFAULT_SORT_OF_KIND } from "./rows";
import { criterionHasValue, sortKeyWire } from "../filters/api";
import type { Criterion } from "../filters/api";
import { criterionToSaved } from "../filters/encode";

/** Stash's list page of each kind (a marker's is Scenes > Markers). */
const PAGE: Readonly<Record<BrowseKind, string>> = {
  scene: "scenes", gallery: "galleries", image: "images", performer: "performers", studio: "studios", tag: "tags",
  group: "groups", marker: "scenes/markers",
};

/** A JSON string value or key as Stash's address carries it: quotes as %22, everything unsafe percent-encoded, parentheses too. */
function str(s: string): string {
  return "%22" + encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()) + "%22";
}

/** A JSON value in the address form: objects in parentheses, lists in %5B %5D, no spaces. */
function enc(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") return str(v);
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (Array.isArray(v)) return "%5B" + v.map(enc).join(",") + "%5D";
  if (typeof v === "object") {
    return "(" + Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).map(([k, x]) => str(k) + ":" + enc(x)).join(",") + ")";
  }
  return "null";
}

/** One criterion as the value of a `c` parameter: `type` first, then the keys of its saved object spread next to it (a sub-filter's nested saved object is spread the same way; Stash 0.31.1 has no *_filter criterion type and ignores it); a saved list (custom fields) becomes `value`. */
export function criterionParam(c: Criterion): string {
  const saved = criterionToSaved(c);
  const body: Record<string, unknown> = { type: c.id };
  if (Array.isArray(saved)) body["value"] = saved;
  else if (typeof saved === "object" && saved !== null) Object.assign(body, saved);
  return enc(body);
}

/** The address (path, query; under the page's base) of Stash's list page for a row, with the row's sort as it stands in `row`. */
export function stashListHref(row: HomeRowSpec, baseHref?: string): string {
  const q = row.query;
  const sort = q.find.sort ?? DEFAULT_SORT_OF_KIND[q.kind];
  const parts: string[] = ["sortby=" + encodeURIComponent(sortKeyWire(sort)), "sortdir=" + (sort.direction === "desc" ? "desc" : "asc")];
  const text = q.find.q;
  if (text !== null && text !== "") parts.push("q=" + encodeURIComponent(text));
  if (q.filter !== null) for (const c of q.filter.criteria) if (criterionHasValue(c)) parts.push("c=" + criterionParam(c));
  const base = baseHref ?? (typeof document !== "undefined" && document.baseURI ? document.baseURI : "http://localhost/");
  const u = new URL(PAGE[q.kind], base);
  return u.pathname + "?" + parts.join("&");
}
