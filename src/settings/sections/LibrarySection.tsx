// Library copy (SETTINGS-SPEC 4.4): the status (the words of the build indicator), "Update the library copy" (the pull refresh), "Check the library copy"
// (the Feed window's verify call, with its lines), and a row to Stash's Tasks page for the destructive tasks (rebuild, import, replace, delete).
import * as React from "react";
import { Group } from "../Group";
import { ActionLine, NavLine, StatusLine } from "../Rows";
import type { SectionProps } from "../types";
import { resolveText, text, webText } from "../../ui/text";
import { ts } from "../../core/stringsSettings";
import { buildTextsOf } from "../../shell/BuildStatus";
import { firstLoadLineOf } from "../../core/firstLoadLine";
import { feedVerifyRowOf } from "../../feed/controller";
import { webReasonKey } from "../../core/stringsWeb";
import type { FeedVerifyRow } from "../../feed/api";
import type { IndexView } from "../../core/api";

const r = resolveText;

/** The one line a check shows for its state (the Feed window's lines, same words). */
function checkLine(row: FeedVerifyRow): string {
  switch (row.kind) {
    case "queued": return r(webText("webFeedVerifyQueued"));
    case "running": return r(webText("webDataCheckRunning"));
    case "done": return r(webText("webDataCheckDone", { removed: row.removed, added: row.added }));
    case "failed": { const reason = webReasonKey(row.code); return reason ? r(webText("webFeedVerifyFailedReason", { reason })) : r(webText("webFeedVerifyFailed")); }
    case "couldNotCheck": return r(webText("webFeedVerifyEnded"));
    case "stopped": return r(webText("webFeedVerifyStopped"));
    default: return "";
  }
}

export default function LibrarySection(props: SectionProps): React.ReactElement {
  const { s, go } = props;
  const index = s.index;
  const [view, setView] = React.useState<IndexView>(() => index.view());
  React.useEffect(() => {
    const off = index.subscribe(setView);
    try { index.watchVerify(true); } catch { /* the check's line stays idle */ }
    setView(index.view());
    if (index.view().status === null) try { index.observe({ read: true }); } catch { /* the line stays out until a status arrives */ }
    return () => { off(); try { index.watchVerify(false); } catch { /* ignore */ } };
  }, [index]);
  const texts = buildTextsOf(firstLoadLineOf(view, null), view.status, 0);
  const status = texts ? [texts.lead, texts.pct, texts.cnt, texts.keep].filter((x) => x !== "").join(" ")
    : view.status?.complete ? r(webText("webBuildLeadReady")) : view.status !== null ? ts("stLibStatusNotBuilt")
    : view.backend === "unavailable" || view.backend === "old" ? ts("stLibStatusNone") : ""; // not read yet: no line
  // The counts and the time of the last check the status already holds.
  const st = view.status;
  const counts = st !== null && st.complete
    ? [ts(st.scenes === 1 ? "stLibVideo" : "stLibVideos", { count: st.scenes.toLocaleString() }), ts(st.galleries === 1 ? "stLibGallery" : "stLibGalleries", { count: st.galleries.toLocaleString() })].join(" · ") : "";
  const checkedAt = st === null || !st.complete ? null : new Date(st.last_verify_at ?? st.last_updated ?? "");
  const checked = checkedAt !== null && !Number.isNaN(checkedAt.getTime())
    ? ts("stLibChecked", { time: new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(checkedAt) }) : "";
  const statusSub = [counts, checked].filter((x) => x !== "").join(" · ");
  const verify = feedVerifyRowOf(view.verifyRun);
  const checking = verify.kind === "queued" || verify.kind === "running";
  const line = checkLine(verify);
  return (
    <>
      <Group title={ts("stLibStatusTitle")} note={ts("stLibNote")}>
        {status !== "" ? <StatusLine label={status} sub={statusSub !== "" ? statusSub : undefined} /> : null}
      </Group>
      <Group title={ts("stLibActionsTitle")}>
        <ActionLine label={ts("stLibUpdate")} sub={view.running ? ts("stLibUpdating") : ts("stLibUpdateSub")} onPress={() => { if (!view.running) index.refresh("pull"); }} />
        <ActionLine label={r(webText("webFeedVerifyAction"))} sub={line || undefined} onPress={() => { if (!checking) void index.verify({ force: true }); }} />
        <NavLine label={ts("stLibMore")} sub={ts("stLibMoreSub")} onPress={() => go("/settings?tab=tasks")} />
      </Group>
    </>
  );
}

