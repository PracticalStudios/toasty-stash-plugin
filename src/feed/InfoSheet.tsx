// FD-09: the Feed's info sheet (C-F39) and its value rows (C-F40). The sheet only draws: the caller passes the title,
// the state ("loading", "error", "content") and the rows (values already formatted by infoFormat.ts). It starts no reads.
// The link chips (C-F38) are the kit's LinkChips; the caller's hrefOf and onOpen decide where they go.
import * as React from "react";
import type { InfoSheetProps } from "../ui/props";
import type { OverlayHistory } from "../shell/api";
import { Sheet } from "../ui/Sheet";
import type { SheetExtras } from "../ui/Sheet";
import { LinkChips } from "../ui/Chip";
import { Spinner } from "../ui/Spinner";
import { StateBlock } from "../ui/StateBlock";
import { resolveText, text } from "../ui/text";

export interface InfoRowsProps {
  readonly rows: InfoSheetProps["rows"];
}

/** C-F40: label and value rows. A null value draws the placeholder ("None") in the muted look. */
export function InfoRows(props: InfoRowsProps): React.ReactElement {
  return (
    <dl className="ts-fs-info__table" data-component="C-F40">
      {props.rows.map((row, i) => (
        <div className="ts-fs-info__row" key={i}>
          <dt className="ts-fs-info__label">{resolveText(row.label)}</dt>
          {row.value === null ? (
            <dd className="ts-fs-info__value ts-fs-info__value--missing">{resolveText(text("sceneNone"))}</dd>
          ) : (
            <dd className="ts-fs-info__value">{row.value}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/** Local prop (not in InfoSheetProps): the page's one OverlayHistory, so the browser's Back closes the sheet (as SortSheet). */
export interface InfoSheetExtras extends SheetExtras {
  readonly overlays?: OverlayHistory;
}

/** C-F39: the info sheet. The kit's Sheet draws the frame; the sheet's content is the chips, then the state. */
export function InfoSheet(props: InfoSheetProps & InfoSheetExtras): React.ReactElement | null {
  const { open, title, state, chips, rows, onDismiss, staticView, closePin, overlays } = props;
  return (
    <Sheet componentId="C-F39" open={open} title={title} tall onDismiss={onDismiss} staticView={staticView} closePin={closePin} overlays={overlays}>
      <div className="ts-fs-info">
        {chips !== null ? (
          <div className="ts-fs-info__chips">
            <LinkChips {...chips} />
          </div>
        ) : null}
        {state === "loading" ? (
          <div className="ts-fs-info__wait">
            <Spinner label={text("feedInfoLoading")} showLabel />
          </div>
        ) : state === "error" ? (
          <div className="ts-fs-info__wait">
            <StateBlock kind="error" title={text("feedInfoFailed")} />
          </div>
        ) : (
          <InfoRows rows={rows} />
        )}
      </div>
    </Sheet>
  );
}
