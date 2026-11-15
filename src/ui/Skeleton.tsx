/**
 * UI-06: skeleton placeholders (C-H24 home list loading, C-F55 feed first load, C-RF29 saved list loading).
 * Breathing grey boxes in the shape of the final content; no words are shown (D189, D212). Styles: src/ui/states/ui-06.css.
 * The shapes are the prototype's primitives. The composite layouts of the rows (the feed's card skeleton, the saved
 * list's rows) belong to their own pieces and wrap these primitives.
 */
import * as React from "react";
import type { SkeletonProps } from "./props";

const SHAPE_CLASS: Record<SkeletonProps["shape"], string> = {
  text: "ts-skeleton--text",
  chip: "ts-skeleton--chip",
  circle: "ts-skeleton--circle",
  media: "ts-skeleton--media",
  block: "",
  card: "ts-skeleton--media",
};

export function Skeleton(props: SkeletonProps): React.ReactElement {
  const count = Math.max(1, Math.floor(props.count ?? 1));
  const classes = ["ts-skeleton", SHAPE_CLASS[props.shape]];
  if (props.still) classes.push("ts-skeleton--still");
  const className = classes.filter(Boolean).join(" ");
  const circleSize = props.size !== undefined ? (typeof props.size === "number" ? props.size + "px" : props.size) : "var(--ts-avatar)";
  const circleStyle: React.CSSProperties | undefined = props.shape === "circle" ? { width: circleSize, height: circleSize } : undefined;
  const items: React.ReactElement[] = [];
  for (let i = 0; i < count; i++) {
    items.push(<span key={i} className={className} style={circleStyle} aria-hidden="true" />);
  }
  return <div data-component={props.componentId ?? undefined}>{items}</div>;
}
