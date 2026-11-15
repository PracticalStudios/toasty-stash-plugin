/**
 * SG-01 lookup.ts: the name lookup behind the panel (search_controller.dart:114-129 setText, :217 _suggest, :228 _lookup). No React.
 *
 * Rules:
 *  L1 Nothing is read for a text shorter than SUGGEST_MIN_CHARS after trimming (spaces only included); a shorter text drops the old
 *     answer and aborts what is in flight.
 *  L2 A read round starts SUGGEST_WAIT_MS after the LAST change of the text, never per key; the same trimmed text twice in a row
 *     (a space added at the end, a re-focus) starts no new round while its answer is here or on its way.
 *  L3 Every change aborts the round in flight (their requests are torn down); a late answer of an older round is dropped by a
 *     generation counter even if the abort came too late (an answer for "ab" never lands under "abc").
 *  L4 One round = one read per kind (performers, tags, studios), in parallel. A kind that fails gives no rows; when EVERY kind failed the
 *     state says `failed` (the panel then shows only the stored rows, no error text).
 *  L5 The last answer stays in `names` while the next round runs (the panel filters it by the new text); `forText` is the trimmed text it is for.
 */
import type { Timers } from "./timers";
import { SUGGEST_KINDS, SUGGEST_LIMIT, SUGGEST_MIN_CHARS, SUGGEST_WAIT_MS, rankNames } from "./rules";
import type { NameRow } from "./rules";
import type { SuggestSource } from "./source";

export interface LookupState {
  /** The names of the last finished round, kind by kind, each kind ranked by name (search_rank.dart searchRanked). */
  readonly names: ReadonlyArray<NameRow>;
  /** The trimmed text `names` are for; "" = no answer yet. */
  readonly forText: string;
  /** A round is waiting for its quiet time or reading. */
  readonly loading: boolean;
  /** The last round failed in every kind. */
  readonly failed: boolean;
}

export interface Lookup {
  state(): LookupState;
  subscribe(l: (s: LookupState) => void): () => void;
  /** The field's text changed (or the field was focused with this text). */
  setText(text: string): void;
  /** The owner (the panel) is gone or the page changed: the waiting timer is cleared and a round in flight is aborted; nothing is read or
   *  changed afterwards until the next setText. The lookup stays usable. */
  cancel(): void;
  dispose(): void;
}

export const EMPTY_LOOKUP: LookupState = { names: [], forText: "", loading: false, failed: false };

export function createLookup(source: SuggestSource, timers: Timers, waitMs: number = SUGGEST_WAIT_MS): Lookup {
  let s: LookupState = EMPTY_LOOKUP;
  const listeners = new Set<(s: LookupState) => void>();
  let timer: number | null = null;
  let abort: AbortController | null = null;
  let generation = 0;
  /** The trimmed text a round is running or ran for (L2). */
  let roundFor = "";
  let disposed = false;

  const set = (next: LookupState): void => {
    s = next;
    for (const l of [...listeners]) l(s);
  };
  const stopRound = (): void => {
    if (timer !== null) { timers.clear(timer); timer = null; }
    if (abort !== null) { abort.abort(); abort = null; }
    generation++;
  };

  async function run(q: string, gen: number): Promise<void> {
    const ctl = new AbortController();
    abort = ctl;
    const answers = await Promise.all(SUGGEST_KINDS.map((k) => source.names(k, q, { signal: ctl.signal }).catch(() => null)));
    if (disposed || gen !== generation) return; // L3: an older round's answer is dropped
    abort = null;
    const failedAll = answers.every((a) => a === null || !a.ok);
    const lists: NameRow[][] = answers.map((a) => (a !== null && a.ok ? rankNames(a.value, q) : []));
    const names = lists.flat().slice(0, SUGGEST_LIMIT);
    if (failedAll) roundFor = ""; // the same text asked again later tries again
    set({ names, forText: q, loading: false, failed: failedAll });
  }

  return {
    state: () => s,
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    setText(text) {
      if (disposed) return;
      const q = text.trim();
      if (q.length < SUGGEST_MIN_CHARS) { // L1
        stopRound();
        roundFor = "";
        if (s !== EMPTY_LOOKUP) set(EMPTY_LOOKUP);
        return;
      }
      if (q === roundFor) return; // L2
      stopRound();
      roundFor = q;
      const gen = generation;
      if (!s.loading) set({ ...s, loading: true });
      timer = timers.set(() => { timer = null; void run(q, gen); }, waitMs);
    },
    cancel() {
      if (disposed) return;
      stopRound();
      roundFor = "";
      if (s.loading) set({ ...s, loading: false });
    },
    dispose() {
      disposed = true;
      stopRound();
      listeners.clear();
    },
  };
}
