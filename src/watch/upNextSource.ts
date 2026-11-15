// WATCH-04 (G-WATCH-023): Up next's source over the shared For you service (up_next_feed.dart ForYouUpNextSource :44-80): the consumer
// "player", `nextRelated` with the playing scene's performers, studio and tags as `related`, scenes only (a gallery card in the
// page is skipped). The service's own entry points are used as they are: it waits for the saved state (never-show, hidden, learned
// entries) before it ranks, ranks with a plain pick while For you is not personalized yet, and ends a page with an error result
// ("timeout", "offline", ...) when the backend cannot answer; the list shows its "Couldn't load Up next" line with Try again then.
import type { ForYouService } from "../foryou/api";
import { forYouRelatedOfScene } from "../engine/foryou";
import type { SceneCardFields } from "../core/contract";
import type { UpNextSource } from "./upNextFeed";

export function forYouUpNextSource(forYou: ForYouService): UpNextSource {
  return {
    async page(about, opts) {
      const r = await forYou.nextRelated("player", {
        pageSize: opts.count, restart: opts.restart, related: forYouRelatedOfScene(about),
      });
      if (!r.ok) return r;
      const out: SceneCardFields[] = [];
      for (const item of r.value) if (item.scene !== null) out.push(item.scene);
      return { ok: true, value: out };
    },
  };
}
