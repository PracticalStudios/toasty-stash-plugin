// The quiet line (C-H08, C-H41 on Home; C-F08 on the Feed): one muted line of text, with an optional leading icon and an
// optional text button at the end. One component for both screens. Styles: src/ui/states/quiet-line.css (the prototype's
// states.css rules, a screens style). It draws and calls back only.
import * as React from "react";
import type { PinnedState, QuietLineProps } from "./props";
import { Button } from "./Button";
import { resolveText } from "./text";

/** QuietLineProps plus two inputs the type cannot express: `hidden` (the hidden state, display none) and `pin` (gallery
 *  only: forces the hover or keyboard-focus look on the action). The prop type itself is unchanged. */
export interface QuietLineViewProps extends QuietLineProps {
  readonly hidden?: boolean;
  readonly pin?: PinnedState;
}

export function QuietLine(props: QuietLineViewProps): React.ReactElement {
  const classes = ["ts-quiet-line"];
  if (props.hidden) classes.push("is-hidden");
  else if (props.collapsing) classes.push("is-held");
  return (
    <div className={classes.join(" ")} data-component={props.componentId}>
      {props.icon ? <span className={"ts-icon ts-icon--" + props.icon + " ts-quiet-line__icon"} aria-hidden="true" /> : null}
      <span>{resolveText(props.text)}</span>
      {props.action ? (
        <Button className="ts-quiet-line__action" variant="text" size={props.icon ? "sm" : undefined} text={props.action.text}
          pin={props.pin} onPress={props.action.onPress} />
      ) : null}
    </div>
  );
}
