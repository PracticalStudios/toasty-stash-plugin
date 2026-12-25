// FD-04 card parts of a Feed scene card: the header row (C-F13) with the performer avatar (C-F14), the title area (C-F15)
// and the more button (C-F16); the footer row (C-F24) with the reactions bar (C-F25) and the Not for me button (C-F26).
// The Like button (C-F27) is the kit's LikeButton. Save (C-F28) is on hold and is not drawn. The parts draw and call back
// only: no reads, no saving. Every text comes from the strings table through text() and resolveText().
import * as React from "react";
import { Avatar } from "../ui/Performer";
import { Pressable, classes } from "../ui/Pressable";
import { LikeButton } from "../ui/LikeButton";
import { IconButton } from "../ui/IconButton";
import { SaveButton } from "../ui/SaveButton";
import { text, resolveText } from "../ui/text";
import type { CardHeaderProps, MehButtonProps, PinnedState, SaveSlot } from "../ui/props";

/** The header's data: the Feed card's header props without the kind (a scene card is always a scene). */
export type SceneHeaderProps = Omit<CardHeaderProps, "kind"> & {
  /** The sorted-by value that ends the line ("Added 2026-11-01", "12 plays"; sortValue.ts), or null/absent. */
  readonly sortValue?: string | null;
};

/** Pinned looks for the stories of the gallery (the prototype's forced states). `longPress` is the header's long-press look. */
export interface CardPins {
  readonly header?: PinnedState;
  readonly title?: PinnedState;
  readonly more?: PinnedState;
  readonly meh?: PinnedState;
  readonly longPress?: boolean;
  /** Gallery only: the Not for me pop look (the class the pop CSS animates) without a press. */
  readonly mehPop?: boolean;
}

function pinClassOf(pin: PinnedState | undefined): string {
  if (pin === "hover") return "is-hover";
  if (pin === "focus") return "is-focus";
  if (pin === "pressed") return "is-pressed";
  return "";
}

/** The meta line's lead and "+N": up to two performer names joined by a comma, then "+N" for the rest; with no
 *  performers, the studio name (app: feed_card_parts.dart, CardLine). Pure. */
export function metaOf(performers: SceneHeaderProps["performers"], studio: string | null): { readonly lead: string; readonly more: number } {
  if (performers.length > 0) {
    return { lead: performers.slice(0, 2).map((p) => p.name).join(", "), more: performers.length > 2 ? performers.length - 2 : 0 };
  }
  return { lead: studio ?? "", more: 0 };
}

/** C-F13 header row with C-F14, C-F15 and C-F16. The title area is the link (href) and calls onOpen on a plain click. */
export function CardHeaderRow(props: { readonly header: SceneHeaderProps; readonly pins?: CardPins }): React.ReactElement {
  const { header, pins = {} } = props;
  const meta = metaOf(header.performers, header.studio);
  const moreText = meta.more > 0 ? resolveText(text("sceneMoreTags", { count: meta.more })) : "";
  const value = header.sortValue !== undefined && header.sortValue !== null && header.sortValue !== "" ? header.sortValue : "";
  const hasMeta = meta.lead !== "" || moreText !== "" || value !== "";
  const cls = classes(
    "ts-feed-card__header",
    pinClassOf(pins.header),
    pins.longPress === true ? "is-long-press" : "",
  );
  return (
    <div className={cls} data-component="C-F13">
      {header.avatar !== null ? <Avatar {...header.avatar} /> : null}
      <Pressable className="ts-feed-card__titles" componentId="C-F15" href={header.href} onPress={header.onOpen} pin={pins.title}>
        <p className="ts-feed-card__title">{header.title}</p>
        {hasMeta ? (
          // The app's CardLine (ui/media/card_line.dart): the lead shrinks with an ellipsis; "+N" and the value never do.
          <p className="ts-feed-card__meta">
            {meta.lead !== "" ? <span className="ts-feed-card__lead">{meta.lead}</span> : null}
            {moreText !== "" ? <React.Fragment>{" "}<span className="ts-feed-card__more-count">{moreText}</span></React.Fragment> : null}
            {value !== "" ? <React.Fragment>{" "}<span className="ts-feed-card__value">{value}</span></React.Fragment> : null}
          </p>
        ) : null}
      </Pressable>
      <IconButton
        className="ts-feed-card__more"
        componentId="C-F16"
        icon="more-vert"
        variant="muted"
        label={text("feedCardMenu", { title: header.title })}
        onPress={header.onMenu}
        pin={pins.more}
      />
    </div>
  );
}

/** C-F26 Not for me: neutral face when off, dissatisfied face (warning color) when on. The pop plays once when the
 *  press turns it on (the CSS skips it under reduced motion). The label switches to the undo label when on. */
export function NotForMeButton(props: MehButtonProps & { readonly forcePop?: boolean }): React.ReactElement {
  const { on, onToggle, pin, forcePop } = props;
  // The pop plays once when the press turns the button on (not when the caller sets it); the class stays until the next press.
  const [turnedOn, setTurnedOn] = React.useState(false);
  const onPress = (): void => {
    setTurnedOn(!on);
    onToggle(!on);
  };
  const label = on ? text("feedUndoMeh") : text("feedMeh");
  const cls = classes("ts-icon-btn ts-meh", (turnedOn && on) || forcePop === true ? "is-popping" : "", pinClassOf(pin));
  return (
      <Pressable className={cls} componentId="C-F26" ariaLabel={label} ariaPressed={on} onPress={onPress}>
        <span className="ts-icon ts-icon--face-neutral ts-meh__off" aria-hidden="true" />
        <span className="ts-icon ts-icon--face-dissatisfied ts-meh__on" aria-hidden="true" />
      </Pressable>
  );
}

/** C-F24 footer row with C-F25 reactions: Not for me (C-F26), then Like (C-F27). Save (C-F28) is on hold: not drawn. */
export function CardFooter(props: {
  readonly liked: boolean;
  readonly meh: boolean;
  readonly onLike: (liked: boolean) => void;
  readonly onMeh: (on: boolean) => void;
  readonly pins?: CardPins;
  /** Video cards only: the Save button between "meh" and Like (a gallery cannot be saved). Absent = not drawn. */
  readonly save?: SaveSlot | null;
}): React.ReactElement {
  const { liked, meh, onLike, onMeh, pins = {}, save } = props;
  return (
    <div className="ts-feed-card__footer" data-component="C-F24">
      <div className="ts-feed-card__reactions" data-component="C-F25">
        <NotForMeButton on={meh} onToggle={onMeh} pin={pins.meh} forcePop={pins.mehPop} />
        {save ? <SaveButton look="plain" saved={save.saved} busy={save.busy} onSave={save.onSave} onSaveTo={save.onSaveTo} /> : null}
        <LikeButton componentId="C-F27" liked={liked} onToggle={onLike} />
      </div>
    </div>
  );
}
