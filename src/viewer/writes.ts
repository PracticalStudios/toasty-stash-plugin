/**
 * IV-02 writes.ts: the image viewer's server writes (no drawing, no timers, no optimism: that is controller.ts).
 *
 * Port of the app's lib/features/image/data/image_source.dart: setRating 36-37 and 113-114, changeO 39-40 and 117-118,
 * setTags 42-43 and 121-122, setPerformers 45-46 and 125-126 (`session.mutate(() => _images.xxx(...))`).
 * Documents (src/core/contract.ts): ImageUpdateRating, ImageIncrementO, ImageDecrementO, ImageResetO (IV-222, IV-223),
 * ImageUpdateTags, ImageUpdatePerformers (IV-225, IV-226; new in IV-02, from the app's images.graphql).
 *
 * Rules (PLAN-GALLERY):
 *   IV-222  rating100 on the 1 to 100 scale; null clears it. TWO LEVELS: the controller (controller.ts) maps a rating of 0
 *           or less to null (the clear, as the app) and refuses only NaN, fractions and numbers over 100; THIS source level
 *           sends only a whole number 1 to 100 or null (the explicit clear) and refuses 0, negatives, NaN, fractions and over
 *           100 before any request. Resolves with the rating as stored.
 *   Unreadable answers (kind "unknown", fixed text): a missing imageUpdate (only an explicit null is "not found"), an
 *           answer object without rating100 (explicit null = cleared) or with a rating outside 1 to 100, tags or performers
 *           that are not an array of objects with an id and a name.
 *   IV-223  O-counter: increment, decrement (the server never goes below 0), reset (0). Resolves with the NEW count.
 *   IV-224  Stash has no "set the O-counter" for images: the controller's Undo steps with increment / decrement.
 *   IV-225 / IV-226  the WHOLE list of tags or performers is replaced in one write (imageUpdate tag_ids / performer_ids);
 *                    resolves with the list as stored (id and name, as the app's documents select them).
 *   IV-228  each call is one request; nothing is queued or retried here (the client never retries a write). A refusal
 *           (the server answers null for the image, or a failed request) is a failed result, never a throw.
 */

import type { RequestOptions, Result, StashData } from "../core/api";
import { fail, ok, toastyError } from "../core/errors";
import { requestResult, unexpected } from "./source";

/** The O-counter changes the server has (the app's OCountChange). */
export type OCountChange = "increment" | "decrement" | "reset";

/** An id and a name: what the server answers for a stored tag or performer. */
export interface EntityRef {
  readonly id: string;
  readonly name: string;
}

export interface ImageWrites {
  /** Rating 1-100, or null to clear; resolves with the rating as stored. */
  setRating(id: string, rating100: number | null, opts?: RequestOptions): Promise<Result<number | null>>;
  /** One O-counter change; resolves with the new count. */
  changeO(id: string, change: OCountChange, opts?: RequestOptions): Promise<Result<number>>;
  /** Replaces the tags; resolves with them as stored. */
  setTags(id: string, tagIds: ReadonlyArray<string>, opts?: RequestOptions): Promise<Result<ReadonlyArray<EntityRef>>>;
  /** Replaces the performers; resolves with them as stored. */
  setPerformers(id: string, performerIds: ReadonlyArray<string>, opts?: RequestOptions): Promise<Result<ReadonlyArray<EntityRef>>>;
}

/** A rating the server accepts: a whole number from 1 to 100 (null, the clear, is checked by the caller). */
export function isValidRating(r: unknown): r is number {
  return typeof r === "number" && Number.isInteger(r) && r >= 1 && r <= 100;
}

export function createImageWrites(stash: StashData): ImageWrites {
  const notFound = (id: string) => fail<never>(toastyError("not_found", "image " + id + " does not exist", { missingIds: [id] }));

  async function guarded<T>(operation: string, run: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await run();
    } catch (e) {
      return fail(unexpected(e, operation));
    }
  }

  /** A count that is not a whole number >= 0 is not an answer (the server never sends one). */
  function count(value: unknown, operation: string): Result<number> {
    return typeof value === "number" && Number.isInteger(value) && value >= 0
      ? ok(value)
      : fail(toastyError("unknown", operation + ": the server answered no count", { operation }));
  }

  /** An answer that cannot be read: kind "unknown", fixed text, no server text and no path. */
  function unreadable(operation: string): Result<never> {
    return fail(toastyError("unknown", "the server's answer to " + operation + " could not be read", { operation }));
  }

  /** True when `v` is a plain object (not null, not an array). */
  function isObject(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
  }

  /** A stored tag or performer list: an array whose entries are objects with a string id and name; anything else is null. */
  function refs(list: unknown): ReadonlyArray<EntityRef> | null {
    if (!Array.isArray(list)) return null;
    const out: EntityRef[] = [];
    for (const e of list) {
      if (!isObject(e) || typeof e["id"] !== "string" || typeof e["name"] !== "string") return null;
      out.push({ id: e["id"], name: e["name"] });
    }
    return out;
  }

  return {
    setRating(id, rating100, opts) {
      return guarded("ImageUpdateRating", async () => {
        // Source-level rule: here null is the clear and 0 is refused (the CONTROLLER maps a rating <= 0 to null first, as the app).
        if (rating100 !== null && !isValidRating(rating100)) {
          return fail(toastyError("unknown", "the rating is not a whole number from 1 to 100", { operation: "ImageUpdateRating" }));
        }
        const r = await requestResult(stash, "ImageUpdateRating", { id, rating100 }, opts);
        if (!r.ok) return fail(r.error);
        const u: unknown = r.value.imageUpdate;
        if (u === null) return notFound(id);
        if (!isObject(u)) return unreadable("ImageUpdateRating");
        // An object without rating100 is unreadable; an explicit null is "cleared"; a number must be a stored rating (1 to 100).
        const stored = u["rating100"];
        if (stored === null) return ok(null);
        return isValidRating(stored) ? ok(stored) : unreadable("ImageUpdateRating");
      });
    },

    changeO(id, change, opts) {
      return guarded("ImageO", async () => {
        if (change === "increment") {
          const r = await requestResult(stash, "ImageIncrementO", { id }, opts);
          return r.ok ? count(r.value.imageIncrementO, "ImageIncrementO") : fail(r.error);
        }
        if (change === "decrement") {
          const r = await requestResult(stash, "ImageDecrementO", { id }, opts);
          return r.ok ? count(r.value.imageDecrementO, "ImageDecrementO") : fail(r.error);
        }
        const r = await requestResult(stash, "ImageResetO", { id }, opts);
        return r.ok ? count(r.value.imageResetO, "ImageResetO") : fail(r.error);
      });
    },

    setTags(id, tagIds, opts) {
      return guarded("ImageUpdateTags", async () => {
        const r = await requestResult(stash, "ImageUpdateTags", { id, tag_ids: [...tagIds] }, opts);
        if (!r.ok) return fail(r.error);
        const u: unknown = r.value.imageUpdate;
        if (u === null) return notFound(id);
        if (!isObject(u)) return unreadable("ImageUpdateTags");
        const tags = refs(u["tags"]);
        return tags === null ? unreadable("ImageUpdateTags") : ok(tags);
      });
    },

    setPerformers(id, performerIds, opts) {
      return guarded("ImageUpdatePerformers", async () => {
        const r = await requestResult(stash, "ImageUpdatePerformers", { id, performer_ids: [...performerIds] }, opts);
        if (!r.ok) return fail(r.error);
        const u: unknown = r.value.imageUpdate;
        if (u === null) return notFound(id);
        if (!isObject(u)) return unreadable("ImageUpdatePerformers");
        const performers = refs(u["performers"]);
        return performers === null ? unreadable("ImageUpdatePerformers") : ok(performers);
      });
    },
  };
}
