// REFINE-A item 3: an address under /plugins/toasty/ that is none of ours (a mistyped or old link) used to show an empty page. The shell frame draws
// this block instead (Frame.tsx loads it with import(), so it costs the start-up nothing): the same quiet "does not exist" block as a missing scene,
// with a button to Home. It sits in the page area beside the side panel (src/ui/nav/sh-notfound.css).
import * as React from "react";
import "../ui/registerAppText";
import { StateBlock } from "../ui/StateBlock";
import { tw } from "../core/stringsWeb";
import { webText } from "../ui/text";
import { useScreenTitle } from "../ui/useScreenTitle";

export default function NotFound(props: { readonly onHome: () => void }): React.ReactElement {
  useScreenTitle(tw("webNotFoundTitle")); // the tab says so too (REFINE-D D): "This page doesn't exist · Toasty Stash"
  return (
    <div className="ts-root ts-notfound" data-testid="route-not-found">
      <StateBlock kind="empty" title={webText("webNotFoundTitle")} body={webText("webNotFoundBody")}
        action={{ text: webText("webNotFoundHome"), onPress: props.onHome }} />
    </div>
  );
}
