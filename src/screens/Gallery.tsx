// GV-01: the gallery page's screen file. The build registers its route (/plugins/toasty/gallery/:galleryId, TOASTY_ROUTES.gallery)
// and builds the screen on first visit like the others. Empty for now: the page's content comes in the later GV pieces.
// It sets the tab title (REFINE-A 2).
import * as React from "react";
import { ScreenFrame } from "../shell/ScreenFrame";
import { tw } from "../core/stringsWeb";
import { useScreenTitle } from "../ui/useScreenTitle";

export default function Gallery(): React.ReactElement {
  useScreenTitle(tw("webViewerViewGrid"));
  return <ScreenFrame screen="gallery" />;
}

export const routes = ["/plugins/toasty/gallery/:galleryId"];
