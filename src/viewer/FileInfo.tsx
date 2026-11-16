// IV-10 FileInfo.tsx (C-IV09): the expandable File info line ("File info · JPEG · 3.2 MB") that opens to every file fact
// (image_overlay_identity.dart:182-277). Opens in 340 ms, closes in 200 ms (iv-10.css), a chevron turning half a turn. It is closed on
// each new photo: the parent keys it with the image id, so the state starts over. Closed, the facts are hidden from the keyboard and
// from speech (visibility), so Tab never lands on them.
import * as React from "react";
import { Icon } from "../ui/Icon";
import { classes } from "../ui/Pressable";
import { Facts } from "./Facts";
import type { Fact } from "./Facts";

let fileInfoIds = 0;

export function FileInfo(props: { readonly summary: string; readonly rows: ReadonlyArray<Fact> }): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  const bodyId = React.useRef("ivo-fi-" + String(++fileInfoIds)).current;
  return (
    <div className={classes("ts-ivo__fileinfo", open ? "is-open" : "")} data-ivo-fileinfo="">
      <button type="button" className="ts-ivo__fi-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((v) => !v)}>
        <span>{props.summary}</span>
        <Icon name="expand-more" size="sm" />
      </button>
      <div className="ts-ivo__fi-body" id={bodyId}>
        <div><Facts facts={props.rows} id="file" /></div>
      </div>
    </div>
  );
}
