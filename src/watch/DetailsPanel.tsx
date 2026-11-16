// W5: the Details panel, for the page area under 1024 px (the stacked form), where the description box is not on the page. App: the "Details"
// pill of the action row opens `showPlayerPanel` titled "Details" (`playerSceneDetails`,player_screen_settings.dart _details, player_panels.dart
// showPlayerPanel): a side panel at the end edge on a wide window, a full page on a phone; the content is PlayerSceneDetails (player_details.dart).
// Here the kit's tall Sheet is that panel (src/ui/Sheet.tsx: a side panel from 600 px, a full page under it; scrim, the X, Escape, Back through
// the page's OverlayHistory, focus in and back to the pill). The content is the description box's open form (Description.tsx, `panel`): the full
// text, Director, Links, Galleries, tags, markers (a click seeks and closes the panel) and the file facts. It draws what the loaded detail holds.
import * as React from "react";
import { Sheet } from "../ui/Sheet";
import type { OverlayHistory } from "../shell/api";
import { text } from "../ui/text";
import { WatchDescription, WatchDescriptionContext } from "./Description";
import type { WatchDescriptionProps } from "./Description";
import { useLeaveAfterClose } from "./leaveAfterClose";

export interface WatchDetailsPanelProps extends Omit<WatchDescriptionProps, "panel"> {
  readonly open: boolean;
  readonly onDismiss: () => void;
  /** R2-3: the close used when a link leaves the page: the same as `onDismiss` but it must NOT resume a video the panel paused. Absent: `onDismiss`. */
  readonly onLeaveDismiss?: () => void;
  readonly overlays?: OverlayHistory;
}

export function WatchDetailsPanel(props: WatchDetailsPanelProps): React.ReactElement | null {
  const { open, onDismiss, onLeaveDismiss, overlays, detail, hrefOf, onOpen, onSeek } = props;
  // The page grew to two columns (or theater) while the panel was open: the box is on the page now, so the panel goes (and the video plays again).
  const inPage = React.useContext(WatchDescriptionContext);
  const shown = open && !inPage;
  React.useEffect(() => { if (open && inPage) onDismiss(); }, [open, inPage, onDismiss]);
  // A tag / gallery / group link leaves the page the way the viewer's linkOut does: the panel closes, its history entry is gone, then the page is pushed
  const leave = useLeaveAfterClose(open, overlays, onLeaveDismiss ?? onDismiss);
  return (
    <Sheet open={shown} tall title={text("playerSceneDetails")} onDismiss={onDismiss} overlays={overlays}>
      <WatchDescription panel detail={detail} hrefOf={hrefOf} onOpen={(k, id) => leave(() => onOpen(k, id))} onSeek={(sec) => { onSeek(sec); onDismiss(); }} />
    </Sheet>
  );
}
