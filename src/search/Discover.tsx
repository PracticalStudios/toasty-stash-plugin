/**
 * The Search page before anything is typed (the app's search_discover_view.dart, D87.4): recent searches (5 and "Show all"), the "Search in"
 * links (the page's own row, handed in as `linksRow`), your performers (favorites first, then the most played; 12 round pictures) and the
 * top tags (12 chips with their scene counts). No studios (the app has none here). The two reads are made once per page load and kept
 * (the app's searchDiscoverProvider); a read that fails leaves its section out, quietly. The cards and rows are the kit's (Avatar, Chip,
 * Button, IconButton); the layout is src/ui/search/sd-01.css.
 */
import * as React from "react";
import type { StashData } from "../core/api";
import type { PerformerCardFields, TagCardFields } from "../core/contract";
import { stashHref } from "../home/itemOpen";
import { Avatar } from "../ui/Performer";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { IconButton } from "../ui/IconButton";
import { Pressable } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";
import { suggestSession } from "./suggest/session";
import { SUGGEST_EMPTY_SHOWN, pictureOf } from "./suggest/rules";

/** search_discover.dart searchDiscoverPeople / searchDiscoverTags. */
const DISCOVER_COUNT = 12;

interface Person { readonly id: string; readonly name: string; readonly image: string | null }
interface TagChip { readonly id: string; readonly name: string; readonly count: number }
interface DiscoverData { readonly people: ReadonlyArray<Person>; readonly tags: ReadonlyArray<TagChip> }

const cache = new WeakMap<StashData, Promise<DiscoverData>>();

/** Favorites (most played first), then other played performers, each once, 12 at most; the tags with scenes, most scenes first. */
function readDiscover(stash: StashData): Promise<DiscoverData> {
  const found = cache.get(stash);
  if (found !== undefined) return found;
  const gql = stash.gql;
  const performers = async (performerFilter: object): Promise<ReadonlyArray<PerformerCardFields>> => {
    const r = await gql.request("FindPerformersCards", {
      filter: { page: 1, per_page: DISCOVER_COUNT, sort: "play_count", direction: "DESC" }, performer_filter: performerFilter,
    });
    return r.ok ? r.value.findPerformers.performers : [];
  };
  const tags = async (): Promise<ReadonlyArray<TagCardFields>> => {
    const r = await gql.request("FindTagsCards", {
      filter: { page: 1, per_page: DISCOVER_COUNT, sort: "scenes_count", direction: "DESC" },
      tag_filter: { scene_count: { value: 0, modifier: "GREATER_THAN" } },
    });
    return r.ok ? r.value.findTags.tags : [];
  };
  const p = (async (): Promise<DiscoverData> => {
    try {
      const [fav, played, tg] = await Promise.all([
        performers({ filter_favorites: true }), performers({ play_count: { value: 0, modifier: "GREATER_THAN" } }), tags(),
      ]);
      const seen = new Set<string>();
      const people: Person[] = [];
      for (const c of [...fav, ...played]) {
        if (seen.has(c.id) || people.length >= DISCOVER_COUNT) continue;
        seen.add(c.id);
        people.push({ id: String(c.id), name: String(c.name ?? ""), image: pictureOf(stash.mediaUrl(c.image_path ?? null)) });
      }
      return { people, tags: tg.slice(0, DISCOVER_COUNT).map((c) => ({ id: String(c.id), name: String(c.name ?? ""), count: c.scene_count })) };
    } catch {
      return { people: [], tags: [] };
    }
  })();
  cache.set(stash, p);
  return p;
}

export interface DiscoverProps {
  readonly stash: StashData;
  /** The page's "Search in" row. */
  readonly linksRow: React.ReactNode;
  readonly onSearch: (words: string) => void;
  readonly onGo: (href: string) => void;
  readonly onCleared: () => void;
}

export default function Discover(props: DiscoverProps): React.ReactElement {
  const { stash, linksRow, onSearch, onGo, onCleared } = props;
  const session = React.useMemo(() => suggestSession(), []);
  const [history, setHistory] = React.useState<string[]>(() => session.stored.history());
  React.useEffect(() => {
    setHistory(session.stored.history());
    return session.stored.subscribe(() => setHistory(session.stored.history()));
  }, [session]);
  const [all, setAll] = React.useState(false);
  const [data, setData] = React.useState<DiscoverData | null>(null);
  React.useEffect(() => {
    let live = true;
    void readDiscover(stash).then((d) => { if (live) setData(d); });
    return () => { live = false; };
  }, [stash]);
  const shown = all ? history : history.slice(0, SUGGEST_EMPTY_SHOWN);
  const kindWord = resolveText(text("browseKindPerformers"));
  return (
    <div className="ts-sd" data-component="C-SE50">
      {history.length > 0 ? (
        <section className="ts-sd__sec">
          <div className="ts-sd__head">
            <h2 className="ts-sd__title">{resolveText(text("searchRecentTitle"))}</h2>
            <Button variant="text" size="sm" text={text("searchRecentClear")} onPress={() => { session.stored.clearSearches(); onCleared(); }} />
          </div>
          <ul className="ts-sd__recents">
            {shown.map((q) => (
              <li key={q} className="ts-sd__recent">
                <Pressable className="ts-sd__recent-main" labelText={q} onPress={() => onSearch(q)}>
                  <span className="ts-icon ts-icon--clock ts-sd__recent-icon" aria-hidden="true" />
                  <span className="ts-sd__recent-text">{q}</span>
                </Pressable>
                <IconButton icon="close" variant="muted" size="sm" label={text("searchRecentRemove", { query: q })} onPress={() => session.stored.removeSearch(q)} />
              </li>
            ))}
          </ul>
          {history.length > SUGGEST_EMPTY_SHOWN ? (
            <div className="ts-sd__more">
              <Button variant="text" size="sm" text={all ? text("searchRecentShowFewer") : text("searchRecentShowAll", { count: history.length })} onPress={() => setAll(!all)} />
            </div>
          ) : null}
        </section>
      ) : null}
      <section className="ts-sd__sec">{linksRow}</section>
      {data !== null && data.people.length > 0 ? (
        <section className="ts-sd__sec">
          <div className="ts-sd__head">
            <h2 className="ts-sd__title">{resolveText(text("searchYourPerformers"))}</h2>
            <Button variant="text" size="sm" text={text("searchChipAll")} ariaLabel={text("searchAllSemantic", { kind: kindWord })}
              href={new URL("performers", document.baseURI).pathname} onPress={() => onGo(new URL("performers", document.baseURI).pathname)} />
          </div>
          <ul className="ts-sd__people">
            {data.people.map((who) => (
              <li key={who.id} className="ts-sd__person">
                <Pressable className="ts-sd__person-main" labelText={who.name} href={stashHref("performer", who.id)} onPress={() => onGo(stashHref("performer", who.id))}>
                  <Avatar name={who.name} imageUrl={who.image} size="lg" />
                  <span className="ts-sd__person-name">{who.name}</span>
                </Pressable>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {data !== null && data.tags.length > 0 ? (
        <section className="ts-sd__sec">
          <h2 className="ts-sd__title">{resolveText(text("searchTopTags"))}</h2>
          <div className="ts-sd__tags">
            {data.tags.map((t) => (
              <Chip key={t.id} label={t.count > 0 ? t.name + " · " + t.count.toLocaleString() : t.name}
                href={stashHref("tag", t.id)} onPress={() => onGo(stashHref("tag", t.id))} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
