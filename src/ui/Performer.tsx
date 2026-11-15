// UI-07: the performer avatar (C-F14 Feed card; C-R24 and C-H32 use the same props) and the performer line (C-H20: under a
// shelf tile title). Drawing and callbacks only; the data comes in as values. A missing picture draws the first letter of
// the name on the avatar's fill. An avatar with onPress (or href) is a press target named by the performer's name; without
// one it is a plain picture. Styles: src/ui/like/ui-07.css.
import * as React from "react";
import type { AvatarProps, PerformerLineProps } from "./props";
import { Pressable, classes } from "./Pressable";
import { text } from "./text";
import { useCutTitle } from "./cutTitle";

const SIZE_CLASS: Record<NonNullable<AvatarProps["size"]>, string> = { xs: "ts-avatar--xs", sm: "ts-avatar--sm", md: "ts-avatar--md", lg: "ts-avatar--lg" };

/** The first letter of a name, upper case: drawn when there is no picture. */
export function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase();
}

/** C-F14, C-R24, C-H32: a round picture (or the first letter), named by the performer's name. */
export function Avatar(props: AvatarProps): React.ReactElement {
  const { componentId = "C-F14", name, imageUrl, size, square, onPress, onMenu, disabled, href, pin } = props;
  const tap = onPress !== undefined || onMenu !== undefined || href !== undefined;
  const cls = classes("ts-avatar", size ? SIZE_CLASS[size] : "", square ? "ts-avatar--square" : "", tap ? "ts-avatar--tap" : "");
  // An address that fails to load draws the letter, as a missing address does; a new address is tried again.
  const [failed, setFailed] = React.useState<string | null>(null);
  // The failed <img> stays in the tree, hidden, so the same element tries a new address; the letter is drawn beside it.
  const broken = imageUrl ? failed === imageUrl : true;
  const picture = (
    <React.Fragment>
      {imageUrl ? <img src={imageUrl} alt="" style={broken ? { display: "none" } : undefined} onError={() => setFailed(imageUrl)} /> : null}
      {broken ? initialOf(name) : null}
    </React.Fragment>
  );
  if (tap) {
    return (
      <Pressable className={cls} componentId={componentId} labelText={name} onPress={onPress} onMenu={onMenu} disabled={disabled} href={href} pin={pin}>
        {picture}
      </Pressable>
    );
  }
  return <span className={cls} data-component={componentId} role="img" aria-label={name}>{picture}</span>;
}

/** "2024-11-02" becomes "11-02" (the app's performer-line date, MM-DD); anything else gives null (no date shown). */
export function shortDate(date: string | null): string | null {
  if (date === null) return null;
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(date);
  return m ? m[1] + "-" + m[2] : null;
}

/** C-H20: a 20 px round performer picture and name (a press opens the performer, when a callback is given), then a muted
 *  "· MM-DD". The name shrinks with an ellipsis first; the date keeps the room left after the picture and the name. */
export function PerformerLine(props: PerformerLineProps): React.ReactElement | null {
  const { performer, date, onOpenPerformer, href, pin } = props;
  const shown = shortDate(date);
  const nameRef = React.useRef<HTMLSpanElement>(null);
  useCutTitle(nameRef, "x", ".ts-person-line__name");
  if (performer === null && shown === null) return null;
  let name: React.ReactNode = null;
  if (performer !== null) {
    const inside = (
      <React.Fragment>
        <Avatar name={performer.name} imageUrl={performer.imageUrl} size="xs" />
        <span ref={nameRef}>{performer.name}</span>
      </React.Fragment>
    );
    name = onOpenPerformer
      ? (
        <Pressable className="ts-person-line__name" ariaLabel={text("openPerformerSemantic", { name: performer.name })}
          pin={pin} href={href} onPress={() => onOpenPerformer(performer.id)}>
          {inside}
        </Pressable>
      )
      : <span className="ts-person-line__name">{inside}</span>;
  }
  return (
    <p className="ts-person-line" data-component="C-H20">
      {name}
      {shown !== null ? <span className="ts-person-line__date">{"· " + shown}</span> : null}
    </p>
  );
}
