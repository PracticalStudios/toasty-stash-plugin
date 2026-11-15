// HM-08: the one toast host drawn by a screen (shell/api.ts SH3: notices of ours only inside our screens). A screen puts
// <ScreenToast host={screenServices().toasts} /> inside its own `ts-root` element (the toast's styles and focus ring
// need that ancestor). The Feed and Reels assemblies draw the same component with the same host.
import * as React from "react";
import type { ComponentId } from "../ui/props";
import { Toast } from "../ui/Toast";
import { useToastHost } from "../ui/toasts";
import type { ToastHostStore } from "../ui/toasts";

export function ScreenToast(props: { readonly host: ToastHostStore; readonly componentId?: ComponentId }): React.ReactElement | null {
  const s = useToastHost(props.host);
  if (s.current === null) return null;
  return <Toast key={s.serial} componentId={props.componentId} toast={s.current} shown={s.shown} onDismiss={() => props.host.dismiss()} />;
}
