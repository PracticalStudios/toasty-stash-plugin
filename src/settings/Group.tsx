// The group of a section (SETTINGS-DESKTOP-DESIGN 3.2): a heading (title-md), an optional one-line note under it, then one bordered flat card that holds the
// rows (Stash's own settings form: 1 px divider border, small radius, no inner padding beyond the rows). Rows are in Rows.tsx.
import * as React from "react";

let ids = 0;
export function Group(props: { readonly title?: string; readonly note?: string; readonly children?: React.ReactNode }): React.ReactElement {
  const id = React.useMemo(() => "ts-st-g" + ++ids, []);
  return (
    <section className="ts-st-group" aria-labelledby={props.title ? id : undefined}>
      {props.title ? <h3 id={id} className="ts-st-group__title">{props.title}</h3> : null}
      {props.note ? <p className="ts-st-group__note">{props.note}</p> : null}
      {props.children ? <div className="ts-st-card">{props.children}</div> : null}
    </section>
  );
}
