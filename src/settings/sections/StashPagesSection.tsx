// Stash pages (SETTINGS-SPEC 4.4, 4.8): the two switches of Stash's Settings > Plugins block, the same plugin-config keys (read-modify-write of the whole
// map, pluginConfig.ts), so this screen and Stash's block never disagree. The shell reads them through Stash's own configuration query.
import * as React from "react";
import { Group } from "../Group";
import { StatusLine, SwitchLine } from "../Rows";
import { createPluginConfig, pluginSwitchOf } from "../pluginConfig";
import type { PluginSwitchKey } from "../pluginConfig";
import type { SectionProps } from "../types";
import { resolveText, webText } from "../../ui/text";
import { ts } from "../../core/stringsSettings";
import type { JsonMap } from "../../core/contract";

export default function StashPagesSection(props: SectionProps): React.ReactElement {
  const cfg = React.useMemo(() => createPluginConfig(props.s.stash), [props.s.stash]);
  const [map, setMap] = React.useState<JsonMap | null>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    void cfg.read().then((res) => { if (live && res.ok) setMap(res.value); });
    return () => { live = false; };
  }, [cfg]);
  const set = (key: PluginSwitchKey, on: boolean): void => {
    setFailed(false);
    setMap((m) => ({ ...(m ?? {}), [key]: on }));
    void cfg.setSwitch(key, on).then((res) => {
      if (res.ok) setMap(res.value);
      else { setFailed(true); void cfg.read().then((x) => { if (x.ok) setMap(x.value); }); }
    });
  };
  const r = resolveText;
  return (
    <Group title={ts("stStashPagesTitle")} note={ts("stStashPagesNote")}>
      <SwitchLine label={r(webText("webPluginKeepTopBarName"))} sub={r(webText("webPluginKeepTopBarDesc"))}
        on={pluginSwitchOf(map, "keepStashTopBar")} onChange={(on) => set("keepStashTopBar", on)} />
      <SwitchLine label={r(webText("webPluginKeepLookName"))} sub={r(webText("webPluginKeepLookDesc"))}
        on={pluginSwitchOf(map, "leaveStashPagesUnthemed")} onChange={(on) => set("leaveStashPagesUnthemed", on)} />
      {failed ? <StatusLine alert label={ts("stStashPagesFailed")} /> : null}
    </Group>
  );
}
