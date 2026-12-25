// The category pane (SETTINGS-SPEC 4.3; the app's settings/widgets/category_list.dart): the sections, each a row with its icon and its name. Real
// links (a new tab works); a plain click goes through the router. In two panes each row is one 40 px line and the shown section is marked; in one pane the
// list is the page, and each row also shows a chevron (the CSS hides it in two panes). The app's search field and "Advanced" switch are not built (nine sections, about 30 rows).
import * as React from "react";
import { Pressable, classes } from "../ui/Pressable";
import { routeHref, routeUrl } from "../shell/routes";
import { ts } from "../core/stringsSettings";
import { SECTIONS } from "./catalog";
import type { SectionId } from "./types";

export function CategoryList(props: { readonly current: SectionId; readonly go: (path: string) => void }): React.ReactElement {
  return (
    <nav className="ts-st-cats" aria-label={ts("stSectionsName")}>
      {SECTIONS.map((d) => {
        const on = d.id === props.current;
        return (
          <Pressable key={d.id} className={classes("ts-st-cat", on ? "is-current" : "")} href={routeUrl("settingsSection", { section: d.id })}
            attrs={{ "aria-current": on ? "page" : undefined }}
            onPress={() => props.go(routeHref("settingsSection", { section: d.id }))}>
            <span className={"ts-icon ts-icon--" + d.icon + " ts-st-cat__icon"} aria-hidden="true" />
            <span className="ts-st-cat__text">
              <span className="ts-st-cat__label">{d.label()}</span>
            </span>
            <span className="ts-st-cat__end"><span className="ts-icon ts-icon--chevron-right" aria-hidden="true" /></span>
          </Pressable>
        );
      })}
    </nav>
  );
}
