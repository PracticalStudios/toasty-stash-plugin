// FD-13: the Feed's whole table of edit appliers in one small file that the controller and actions.ts both import
// (actions.ts imports the controller's types only, but this keeps the direction one-way).
import type { StateEditApplier } from "../core/api";
import { likeApplier, mehApplier } from "../core/likes";
import type { FeedEditKind } from "./api";
import { feedOwnEditKinds } from "./pipeline";

export const feedEditKinds: Readonly<Record<FeedEditKind, StateEditApplier>> = {
  ...feedOwnEditKinds,
  like: likeApplier,
  meh: mehApplier,
};
