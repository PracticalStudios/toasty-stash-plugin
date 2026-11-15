// SH-04 C-N10: Stash's own Settings gear at the end of the strip. It is Stash's own entry (label, icon and target read from
// Stash by SH-02's readStashNav, never ours) and it spins while Stash has jobs, read from Stash's own job queue the way Stash's
// own bar does (its Settings button: the `jobQueue` query with fetchPolicy "no-cache", then the `jobsSubscribe`
// subscription: Add appends the job, Remove drops it, Update replaces it; the gear spins while the list is not empty).
// The other utility entries (Statistics, Help, Donate, Log out) are rows of the side list (SH-02), not of the strip.
import * as React from "react";
import { Pressable, classes } from "../ui/Pressable";
import { resolveText, webText } from "../ui/text";
import type { StashNavItem, UtilityItemsProps } from "./api";

/** The gear's entry in Stash's list of entries (Stash's own key "settings"). */
export function settingsItemOf(utility: UtilityItemsProps): StashNavItem | null {
  return utility.items.find((i) => i.id === "settings") ?? null;
}

interface JobEvent {
  readonly type?: string;
  readonly job?: { readonly id?: unknown };
}

/**
 * True while Stash's job queue is not empty. Same two reads as Stash's own Settings button (measured in the bundle of Stash
 * 0.31.1, 2026-11-13). A hook: call it from one component of ours. If Stash gives no such query (another version), it is
 * false and one log line says so; the gear then simply does not spin.
 */
export function useStashJobsRunning(): boolean {
  const gql = (typeof PluginApi !== "undefined" ? PluginApi.GQL : undefined) as
    | { useJobQueueQuery?: (o: unknown) => { data?: { jobQueue?: ReadonlyArray<{ id?: unknown }> | null } }; useJobsSubscribeSubscription?: () => { data?: { jobsSubscribe?: JobEvent & { job: { id?: unknown } } } } }
    | undefined;
  const queue = gql?.useJobQueueQuery ? gql.useJobQueueQuery({ fetchPolicy: "no-cache" }) : undefined;
  const sub = gql?.useJobsSubscribeSubscription ? gql.useJobsSubscribeSubscription() : undefined;
  const [ids, setIds] = React.useState<ReadonlyArray<unknown>>([]);
  React.useEffect(() => {
    if (!gql?.useJobQueueQuery || !gql?.useJobsSubscribeSubscription) console.warn("[toasty] Stash's job queue is not available here; the gear does not spin");
  }, []);
  React.useEffect(() => {
    setIds((queue?.data?.jobQueue ?? []).map((j) => j.id));
  }, [queue?.data]);
  React.useEffect(() => {
    const e = sub?.data?.jobsSubscribe;
    if (!e || !e.job) return;
    const id = e.job.id;
    // The values of Stash's JobStatusUpdateType enum (schema constants, not wording).
    if (e.type === "ADD") setIds((l) => (l.includes(id) ? l : l.concat([id])));
    else if (e.type === "REMOVE") setIds((l) => l.filter((x) => x !== id));
  }, [sub?.data]);
  return ids.length > 0;
}

export interface GearProps {
  readonly item: StashNavItem;
  /** Stash's job queue is not empty: the gear spins (class is-busy, aria-busy). */
  readonly jobsRunning: boolean;
  /** Takes a link of Stash's own page to the router (a plain click); a new tab still works through the real link. */
  readonly navigate: (href: string) => void;
  readonly pin?: "hover" | "focus" | "pressed";
}

/** The gear: an icon button (48 px target, 24 px glyph as C-Y46) with Stash's label as its name and tooltip. */
export function Gear(props: GearProps): React.ReactElement {
  const { item, jobsRunning, navigate, pin } = props;
  const href = "href" in item.target ? item.target.href : undefined;
  const press = (): void => {
    if ("href" in item.target) navigate(item.target.href);
    else item.target.onPress();
  };
  return (
    <Pressable className={classes("ts-icon-btn", "ts-tooltip-host", jobsRunning ? "is-busy" : "")} componentId="C-N10" href={href} onPress={press} labelText={jobsRunning ? resolveText(webText("webNavTasksRunning", { name: item.label })) : item.label} ariaBusy={jobsRunning} pin={pin}>
      {item.icon.render()}
      <span className="ts-tooltip ts-tooltip--below-end" role="tooltip" data-component="C-W02">{item.label}</span>
    </Pressable>
  );
}
