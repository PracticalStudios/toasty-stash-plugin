/** The waiting line of the For you loading look: once the backend's first ping has timed out (about 5 s) and the saved values are still not read, the
 *  skeleton carries one calm line under the spinner. The error and Retry come only when the backend has failed (BackendDown). */
import * as React from "react";
import { resolveText, webText } from "../ui/text";

/** True while the loading look should carry the line (set by the For you screen). */
export const SlowBackendContext = React.createContext(false);

export function SlowNote(): React.ReactElement | null {
  if (!React.useContext(SlowBackendContext)) return null;
  return <p className="ts-fy-note" role="status">{resolveText(webText("webForYouBackendSlow"))}</p>;
}
