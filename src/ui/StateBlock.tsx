/**
 * UI-06: the state block (C-H25 empty, C-H26 error and offline, C-F57 error, C-F59 offline, C-F60 empty,
 * C-RF32 empty, error, offline, failed). Icon, title, body and one action, centered; compact, quiet and on-media looks.
 * Styles: src/ui/states/ui-06.css (copied from the prototype's components/states.css). The action is the Button of UI-01.
 * `error` (the ToastyError of the failure, for "copy details" and logs) draws nothing: no row of UI-COMPONENTS.md asks for
 * copy details or any error text on a block, and the main text is never taken from it.
 */
import * as React from "react";
import type { StateBlockProps } from "./props";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { resolveText } from "./text";

/** Icon used when the caller gives none: an error mark for errors, a cloud-off mark for offline, none for empty. */
function defaultIcon(kind: StateBlockProps["kind"]): string | null {
  if (kind === "error" || kind === "crash") return "error";
  if (kind === "offline") return "cloud-off";
  return null;
}

export function StateBlock(props: StateBlockProps): React.ReactElement {
  const look = props.look ?? "full";
  const quiet = look === "quiet";
  const compact = look === "compact";
  const lookClass =
    look === "compact" ? " ts-state--compact" :
    look === "quiet" ? " ts-state--quiet" :
    look === "onMedia" ? " ts-state--on-media" : "";
  const iconName = props.icon ?? defaultIcon(props.kind);
  const role = props.kind === "error" || props.kind === "crash" ? "alert" : "status";
  const title = !quiet && props.title ? resolveText(props.title) : null;
  const body = !quiet && props.body ? resolveText(props.body) : null;
  const action = props.action ?? null;
  const TitleTag = compact ? "p" : "h3";

  return (
    <div className={`ts-state${lookClass}`} data-component={props.componentId} role={role}
      aria-label={props.label ? resolveText(props.label) : undefined}>
      {iconName ? <span className={`ts-icon ts-icon--${iconName} ts-state__icon`} aria-hidden="true" /> : null}
      {title !== null ? <TitleTag className="ts-state__title">{title}</TitleTag> : null}
      {body !== null ? <p className="ts-state__body">{body}</p> : null}
      {action ? (quiet ? (
        // the quiet placeholder: no words, the refresh icon button (named by the action's text) for a mouse
        <IconButton className="ts-state__action" icon="refresh" label={action.text} pin={props.actionPin} onPress={action.onPress} />
      ) : (
        <Button
          className="ts-state__action"
          variant={action.variant ?? "outline"}
          size={compact ? "sm" : undefined}
          icon={compact ? undefined : action.icon ?? undefined}
          text={action.text}
          pin={props.actionPin}
          onPress={action.onPress}
        />
      )) : null}
    </div>
  );
}
