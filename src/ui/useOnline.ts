// The connection state as React state, for a card menu that stays open while the connection changes (its network rows grey
// and un-grey without reopening). Same pattern as the Feed's menu (src/feed/index.tsx), shared by the Home and Search menus.
import * as React from "react";
import type { Online } from "../core/api";

export function useOnline(online: Online): boolean {
  const [isOnline, setIsOnline] = React.useState<boolean>(() => online.isOnline());
  React.useEffect(() => {
    setIsOnline(online.isOnline());
    return online.subscribe((on) => setIsOnline(on));
  }, [online]);
  return isOnline;
}
