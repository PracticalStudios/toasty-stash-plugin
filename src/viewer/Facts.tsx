// IV-10 Facts.tsx (C-IV09): label-over-value facts, as the app's `_Fact` (image_overlay_parts.dart:533-610): a muted small label over
// a 600-weight value; a value with `onPress` is an accent link (a 48 px target). Used for the Details section (Studio, Code,
// Photographer, Position) and for the rows inside File info. The values come as strings (the caller formats them).
import * as React from "react";
import { Pressable, classes } from "../ui/Pressable";

export interface Fact {
  readonly label: string;
  readonly value: string;
  /** A link value: pressed, it calls this (the studio, the photographer when its address is known). */
  readonly onPress?: () => void;
  /** The value is numbers in a sentence ("2 of 12"): kept in left-to-right order inside right-to-left text (a bdi dir="ltr"). */
  readonly ltr?: boolean;
}

export function Facts(props: { readonly facts: ReadonlyArray<Fact>; readonly id?: string }): React.ReactElement | null {
  if (props.facts.length === 0) return null;
  return (
    <dl className="ts-ivo__facts" data-ivo-facts={props.id}>
      {props.facts.map((f) => (
        <div key={f.label} className={classes("ts-ivo__fact", f.onPress ? "is-link" : "")}>
          <dt>{f.label}</dt>
          <dd>{f.onPress ? <Pressable labelText={f.label + ": " + f.value} onPress={f.onPress}>{f.value}</Pressable> : f.ltr ? <bdi dir="ltr">{f.value}</bdi> : f.value}</dd>
        </div>
      ))}
    </dl>
  );
}
