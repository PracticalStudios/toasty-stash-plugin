// GV-01: the gallery page's screen file. The build registers its route (/plugins/toasty/gallery/:galleryId, TOASTY_ROUTES.gallery)
// and builds the screen on first visit like the others. Empty for now: the page's content comes in the later GV pieces.
import * as React from "react";
import { ScreenFrame } from "../shell/ScreenFrame";

export default function Gallery(): React.ReactElement {
  return <ScreenFrame screen="gallery" />;
}

export const routes = ["/plugins/toasty/gallery/:galleryId"];
