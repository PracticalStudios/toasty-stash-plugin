// Search (SETTINGS-SPEC 4.4): Remember searches (the search field stops saving earlier searches and opened videos while it is off) and Clear search history.
// The app clears at once and says so in a toast (search_discover_view.dart), with no confirm step: the same here.
import * as React from "react";
import { Group } from "../Group";
import { ActionLine, SwitchLine } from "../Rows";
import { PREFS } from "../prefs";
import { usePref } from "../usePref";
import type { SectionProps } from "../types";
// The two keys of search/suggest/rules.ts. Not imported at run time: rules.ts pulls modules the start-up bundle shares into this section's chunk (extra
// start-up chunks); the types below fail the build if either name ever differs.
const SEARCH_HISTORY_KEY: typeof import("../../search/suggest/rules").SEARCH_HISTORY_KEY = "search_history";
const SEARCH_RECENT_KEY: typeof import("../../search/suggest/rules").SEARCH_RECENT_KEY = "search_recent";
import { resolveText, text } from "../../ui/text";
import { ts } from "../../core/stringsSettings";

export default function SearchSection(props: SectionProps): React.ReactElement {
  const { prefs, s } = props;
  const [on, setOn] = usePref(prefs, PREFS.searchHistory);
  const [, tick] = React.useState(0);
  React.useEffect(() => prefs.subscribe(() => tick((n) => n + 1)), [prefs]);
  // The app disables the button when there is nothing to clear (app_section_view.dart): either of the two lists holding anything.
  let empty = true;
  try {
    const doc = s.store.prefs("home_prefs") as unknown as Readonly<Record<string, unknown>>;
    empty = ![SEARCH_HISTORY_KEY, SEARCH_RECENT_KEY].some((k) => Array.isArray(doc[k]) && (doc[k] as unknown[]).length > 0);
  } catch { /* unreadable: nothing to clear */ }
  const clear = (): void => {
    // `null` removes a key (= the default, an empty list); the search field's own lists are these two keys of home_prefs.
    try {
      s.store.edit({ target: "prefs", doc: "home_prefs", id: s.store.newEditId(), at: s.platform.clock.nowMs(), set: { [SEARCH_HISTORY_KEY]: null, [SEARCH_RECENT_KEY]: null } }, { immediate: true });
    } catch { /* nothing to clear */ }
    s.toasts.show({ text: text("searchHistoryCleared") });
  };
  return (
    <Group title={ts("stSearchTitle")}>
      <SwitchLine label={resolveText(text("setAppSearchHistoryLabel"))} sub={ts("stSearchRememberSub")} on={on} onChange={setOn} />
      <ActionLine label={ts("stSearchClear")} sub={ts("stSearchClearSub")} disabled={empty} onPress={clear} />
    </Group>
  );
}
