// UI-02: chips. Components C-H10 (section chip, icon-only chips), C-F38 (link chips), C-Y32 (never-show entry chip),
// C-Y35 (search filter chip) and C-RF10 (filter chip). Drawing: prototype/components/chips.css, copied to
// src/ui/chips/ui-02.css. Types: src/ui/props.ts (ChipProps, LinkChipsProps).
// Every pressable part is the Pressable of UI-01 (press, Enter and Space, modified clicks on links, the menu gesture and
// the focus ring). The focus ring needs an ancestor with the class `ts-root` (see Pressable.tsx).
import * as React from "react";
import type { ChipProps, IconName, LinkChipsProps, PinnedState, Text } from "./props";
import { Pressable, classes } from "./Pressable";
import { resolveText, text as appText } from "./text";
import { useCutTitle } from "./cutTitle";

/** Extra, optional input of this component (not in ChipProps; gallery only). */
export interface ChipExtras {
  /** Forces a look on the cross (gallery only: the prototype's hover and focus pictures of C-Y32). */
  readonly removePin?: PinnedState;
  /** Home's chip bar: the chip's id, found by the bar's hold (src/home/chipHold.ts). */
  readonly holdId?: string;
}

/** A label that is UI copy (Text) or a server name (string): the string to show. */
function labelOf(value: Text | string): string {
  return typeof value === "string" ? value : resolveText(value);
}

function Icon(props: { readonly name: IconName; readonly className?: string }): React.ReactElement {
  return <span className={classes("ts-icon", "ts-icon--" + props.name, props.className)} aria-hidden="true" />;
}

/** One chip (C-H10, C-Y32, C-Y35, C-RF10). Pressable unless variant is "static". */
export function Chip(props: ChipProps & ChipExtras): React.ReactElement {
  const {
    label, icon, mark, markKind, removePin, variant = "plain", size = "md", iconOnly = false, selected, joining = false, lastAdded = false,
    excluded = false, disabled = false, onPress, onMenu, onRemove, removeLabel, href, ariaLabel, pin, componentId, holdId,
  } = props;
  const name = labelOf(label);
  // An excluded filter chip says so, in the words of the app: "Not {name}" (seen and spoken).
  const shown = excluded ? resolveText(appText("reelsFilterChipNot", { name })) : name;
  const spoken = ariaLabel !== undefined ? resolveText(ariaLabel) : undefined;
  const isStatic = variant === "static";
  // A cut label gets the full text as a title while it is cut (cutTitle.ts). The title sits on the chip, not on the label: the chip's
  // ::after (the touch target) covers the label, so the pointer never reaches the label. A cross keeps its own title (the nearest wins).
  const labelRef = React.useRef<HTMLSpanElement>(null);
  useCutTitle(labelRef, "x", ".ts-chip", !iconOnly);

  const cls = classes(
    "ts-chip",
    variant === "outline" && "ts-chip--outline",
    variant === "lit" && "ts-chip--lit",
    variant === "dashed" && "ts-chip--dashed",
    isStatic && "ts-chip--static",
    size === "sm" && "ts-chip--sm",
    iconOnly && "ts-chip--icon-only",
    selected === true && "is-selected",
    joining && "is-joining",
    lastAdded && "is-last-added",
    disabled && "is-disabled",
  );

  const markNode =
    mark === undefined ? null
      : "letter" in mark
        ? (markKind !== undefined
          ? <span className={classes("ts-fys-mark", "ts-fys-mark--" + markKind)} aria-hidden="true">{mark.letter}</span>
          : <span className="ts-chip__mark" aria-hidden="true">{mark.letter}</span>)
        : <Icon name={mark.icon} className="ts-chip__icon" />;
  const iconNode = icon !== undefined && mark === undefined ? <Icon name={icon} className="ts-chip__icon" /> : null;
  const labelNode = iconOnly ? null : <span className="ts-chip__label" ref={labelRef}>{shown}</span>;

  const removeText = removeLabel !== undefined ? resolveText(removeLabel)
    : isStatic ? resolveText(appText("forYouNeverRemove", { name: shown })) : resolveText(appText("browseChipRemove", { label: shown }));
  const removeNode = onRemove === undefined ? null : (
    <Pressable
      className={classes("ts-chip__remove", isStatic && "ts-chip__remove--wide")}
      labelText={removeText}
      disabled={disabled}
      pin={removePin}
      onPress={() => onRemove()}
    >
      <Icon name="close" className={isStatic ? "ts-icon--xs" : undefined} />
    </Pressable>
  );
  const content = <>{markNode}{iconNode}{labelNode}{removeNode}</>;
  const attrs = { "data-excluded": excluded ? "true" : undefined, "data-hold-chip": holdId };

  if (isStatic) {
    return <span className={cls} data-component={componentId} {...attrs} aria-label={spoken}>{content}</span>;
  }

  // An icon-only chip is named by its label. A filter chip holds its own cross, so it is a span with role button, not a
  // button (a button cannot hold a button).
  return (
    <Pressable
      className={cls}
      componentId={componentId}
      labelText={spoken ?? (iconOnly ? shown : undefined)}
      ariaPressed={selected === undefined ? undefined : selected}
      attrs={attrs}
      as={onRemove !== undefined ? "span" : undefined}
      onPress={onPress}
      onMenu={onMenu}
      disabled={disabled}
      href={href}
      pin={pin}
    >
      {content}
    </Pressable>
  );
}

/** C-F38: link chips of the Info sheet (studio, performers, tags), one scrolling row. A link goes to the page's address. */
export function LinkChips(props: LinkChipsProps): React.ReactElement {
  const { studio, performers, tags, hrefOf, onOpen } = props;
  const items: Array<{ key: string; kind: "studio" | "performer" | "tag"; id: string; name: string; icon: IconName }> = [];
  if (studio !== null) items.push({ key: "studio-" + studio.id, kind: "studio", id: studio.id, name: studio.name, icon: "studio" });
  for (const p of performers) items.push({ key: "performer-" + p.id, kind: "performer", id: p.id, name: p.name, icon: "person" });
  for (const g of tags) items.push({ key: "tag-" + g.id, kind: "tag", id: g.id, name: g.name, icon: "tag" });
  return (
    <div className="ts-chip-row">
      {items.map((item) => (
        <Chip key={item.key} componentId="C-F38" variant="outline" icon={item.icon} label={item.name !== "" ? item.name : item.id} href={hrefOf(item.kind, item.id)}
          onPress={onOpen ? () => onOpen(item.kind, item.id) : undefined} />
      ))}
    </div>
  );
}
