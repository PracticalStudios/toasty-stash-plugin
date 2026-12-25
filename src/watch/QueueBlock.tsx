// SO-22 (piece 4): the Queue block of Up next. The next scenes of the Stash list the scene was opened from (Stash's own queue, read by
// src/sceneopen/queue.ts), drawn under Stash's own heading "Queue" (its translation `queue`, F14) BEFORE the heading "Up next" and the suggestions.
// Same card and same heading style as the Up next cards (UpNextList.tsx CardSlots: RowCard C-H21; watch.css .ts-watch-upnext__title); the page's
// column classes are reused, so the block lines up with the list. Cards are the plugin's own card query by id (StashData.scenesByIds, a read; ids
// already known are not asked again). Nothing is drawn until the first card is here (no empty heading); a failed read draws nothing.
import * as React from "react";
import { useHistory } from "react-router-dom";
import type { SceneCardFields } from "../core/contract";
import type { BrowseItem } from "../home/api";
import { RowCard } from "../home/RowCard";
import { stashHref } from "../home/itemOpen";
import { stashMessages } from "../shell/nav";
import type { StashIntl } from "../shell/nav";
import { routerPathOf } from "./address";
import { watchServices } from "./services";
import { cardPrefs } from "../core/cardPrefs";

/** Cards read so far (by id), kept across scene moves so a card that moves up the block is not asked for again. Bounded. */
const cards = new Map<string, SceneCardFields>();
const CARDS_MAX = 120;
/** Ids asked for and not answered yet (never asked twice at once). */
const asking = new Set<string>();

/** The card of a queue scene when it has been read. */
export function queueCardOf(id: string): SceneCardFields | null {
  return cards.get(id) ?? null;
}

/** Tests only. */
export function resetQueueCardsForTests(): void {
  cards.clear();
  asking.clear();
}

function remember(items: ReadonlyArray<SceneCardFields>): void {
  for (const c of items) cards.set(c.id, c);
  while (cards.size > CARDS_MAX) {
    const first = cards.keys().next();
    if (first.done === true) break;
    cards.delete(first.value);
  }
}

/** Stash's word for the queue; "Queue" when Stash has no such message. */
export function queueHeadingOf(intl: StashIntl | null | undefined): string {
  return stashMessages(intl)("queue") ?? "Queue";
}

export interface QueueBlockProps {
  /** The scene that plays (for the data attribute and the cards' reset). */
  readonly sceneId: string;
  /** The queue scenes to show, in list order (at most QUEUE_SHOWN). */
  readonly ids: ReadonlyArray<string>;
  /** The real link of a card (new tab): the current queue address with that scene and its page. */
  readonly hrefOf: (id: string) => string;
  /** A plain click: the scene plays, still inside the queue. */
  readonly onPick: (id: string) => void;
}

const itemOf = (c: SceneCardFields): BrowseItem => ({ kind: "scene", id: c.id, card: c });

export function QueueBlock(props: QueueBlockProps): React.ReactElement | null {
  const { sceneId, ids, hrefOf, onPick } = props;
  const router = useHistory();
  const intl = PluginApi.libraries.Intl.useIntl() as unknown as StashIntl;
  const [, bump] = React.useState(0);
  const key = ids.join(",");
  React.useEffect(() => {
    const need = ids.filter((id) => !cards.has(id) && !asking.has(id));
    if (need.length === 0) return undefined;
    let alive = true;
    for (const id of need) asking.add(id);
    void watchServices().services.stash.scenesByIds(need).then((r) => {
      for (const id of need) asking.delete(id);
      if (r.ok) remember(r.value.items);
      if (alive) bump((n) => n + 1);
    }, () => { for (const id of need) asking.delete(id); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = ids.map((id) => cards.get(id)).filter((c): c is SceneCardFields => c !== undefined);
  if (shown.length === 0) return null;
  return (
    <section className="ts-queue-block" aria-labelledby="ts-watch-queue-title" data-testid="watch-queue" data-scene={sceneId}>
      <h2 id="ts-watch-queue-title" className="ts-watch-upnext__title">{queueHeadingOf(intl)}</h2>
      <div className="ts-upnext__list" data-testid="watch-queue-list">
        {shown.map((c) => (
          <div key={c.id} className="ts-upnext__slot" data-testid="watch-queue-card" data-scene-id={c.id}>
            <RowCard componentId="C-H21" item={itemOf(c)} variant="scene" showPerformer={true} organizedBadge={cardPrefs().showOrganizedBadge} previewEnabled={true}
              href={hrefOf(c.id)} onPress={() => onPick(c.id)}
              onOpenPerformer={(pid) => router.push(routerPathOf(stashHref("performer", pid)))} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** UpNext.tsx lifts the block above its own heading: it finds it by this. */
export function isQueueBlock(node: React.ReactNode): boolean {
  return React.isValidElement(node) && node.type === QueueBlock;
}
