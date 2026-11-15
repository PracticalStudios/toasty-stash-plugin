// HM-05: Home's first-load line (C-H07). It draws the FirstLoadLine the controller computed (FirstLoadLineProps in
// src/ui/props.ts). It starts no reads. A "ready" line stays for 5 s, then collapses: the timer uses the platform's
// scheduler (Platform.scheduler), and onCollapsed tells the caller to pass {state:"hidden", copyDone:true} as `previous`.
// Every visible text comes from the strings tables through text() and webText() (src/ui/text.ts). Styles: src/ui/home/hm-05.css.
import * as React from "react";
import type { Scheduler } from "../core/api";
import { groupCount } from "../core/groupCount";
import { webReasonKey } from "../core/stringsWeb";
import type { FirstLoadLineProps, Text } from "../ui/props";
import { resolveText, text, webText } from "../ui/text";

/** The ready line stays this long before it collapses (decision D195). */
export const READY_HOLD_MS = 5000;

/** Digit grouping of a count (src/core/groupCount.ts, shared with the Feed); re-exported for existing callers. */
export { groupCount };

/** The text of one line state (not "hidden"). Building with no count yet (names pass, or total unknown) shows the plain
 *  "building" text with an empty bar. */
function lineText(line: FirstLoadLineProps): Text {
  switch (line.state) {
    case "queued":
      return webText("webStatusBuildQueued");
    case "building":
      if (line.total !== null && line.pass === "scenes") {
        return text("homeFirstLoadVideos", { done: groupCount(line.done), total: groupCount(line.total), count: line.total });
      }
      if (line.total !== null && line.pass === "galleries") {
        return text("homeFirstLoadGalleries", { done: groupCount(line.done), total: groupCount(line.total), count: line.total });
      }
      return webText("webDataBuildRunning");
    case "notBuilt":
      if (line.reason.kind === "failed") {
        return webText("webDataBuildFailed", { reason: webReasonKey(line.reason.code) ?? "webReasonGeneric" });
      }
      return line.reason.kind === "stopped" ? webText("webStatusBuildStopped") : webText("webStatusBuildEnded");
    case "ready":
      return text("homeFirstLoadReady");
    default:
      return text("homeFirstLoadReady");
  }
}

export interface FirstLoadLineViewProps {
  readonly line: FirstLoadLineProps;
  /** The platform's scheduler. Without one, a ready line never collapses (the component gallery). */
  readonly scheduler?: Scheduler;
  /** Called when the 5 s hold is over. The caller then passes {state:"hidden", copyDone:true} as `previous`. */
  readonly onCollapsed?: () => void;
}

/** C-H07: the first-load line under the header. Building: a label over a 3 px bar. Queued, ready, not built: text only. */
export function FirstLoadLine(props: FirstLoadLineViewProps): React.ReactElement {
  const { line, scheduler } = props;
  const [collapsed, setCollapsed] = React.useState(false);
  const isReady = line.state === "ready";
  const onCollapsed = props.onCollapsed;

  React.useEffect(() => {
    setCollapsed(false);
    if (!isReady || !scheduler) return undefined;
    const handle = scheduler.setTimeout(() => {
      setCollapsed(true);
      if (onCollapsed) onCollapsed();
    }, READY_HOLD_MS);
    return () => scheduler.clearTimeout(handle);
    // onCollapsed is read when the timer fires; the hold restarts only when the ready state starts or ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, scheduler]);

  if (line.state === "hidden" || (isReady && collapsed)) {
    return <div className="ts-home-firstload is-hidden" data-component="C-H07" />;
  }

  if (line.state === "building") {
    const ratio = line.total !== null && line.total > 0 ? Math.min(1, line.done / line.total) : 0;
    return (
      <div className="ts-home-firstload">
        <div className="ts-home-firstload__inner">
          <div className="ts-progress" role="status" data-component="C-H07">
            <span className="ts-progress__label">{resolveText(lineText(line))}</span>
            <span className="ts-progress__bar">
              <i style={{ ["--ts-progress" as string]: String(ratio) } as React.CSSProperties} />
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ts-home-firstload">
      <div className="ts-home-firstload__inner">
        <span className="ts-home-firstload__ready" role="status" aria-live="polite" data-component="C-H07">{resolveText(lineText(line))}</span>
      </div>
    </div>
  );
}
