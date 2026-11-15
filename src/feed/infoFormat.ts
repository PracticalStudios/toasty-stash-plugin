// FD-09 (C-F40): value formats of the Feed's info sheet. Ported from the app's
// lib/features/feed/domain/feed_info_format.dart (formatBytes, formatBitrate, formatDimensions, formatFps,
// formatDurationLong) and lib/features/feed/ui/feed_info_sheet.dart (_modTime).
// Pure: no React, no typed words. Sizes and resolution take their words from the web texts (webSizeBytes ... webSizeTB,
// webResolutionValue) through src/ui/text.ts; the caller passes the two app words (Mbps, fps) in through InfoWording
// (built with text()). A missing value is null; the sheet draws the placeholder for it.
import { resolveText, webText } from "../ui/text";

export interface InfoWording {
  /** "{mbps} Mbps": text sceneFileBitRateValue. */
  readonly mbps: (value: string) => string;
  /** "{fps} fps": text sceneFileFrameRateValue. */
  readonly fps: (value: string) => string;
}

/**
 * A number, or a numeric string the way the app reads one (Dart's double.tryParse after trim): decimal with an optional sign,
 * fraction ("5.", ".5") and exponent, a hexadecimal integer ("0x1F"), and the words Infinity and NaN, which parse but are not
 * finite. The app's `_num` (feed_info_format.dart) shows nothing for a non-finite number; so does this: null.
 */
export function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const t = value.trim();
    const hex = /^([+-]?)0[xX]([0-9a-fA-F]+)$/.exec(t);
    if (hex) {
      const h = Number.parseInt(hex[2], 16);
      return Number.isFinite(h) ? (hex[1] === "-" ? -h : h) : null;
    }
    if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function pad2(v: number): string {
  return v < 10 ? "0" + String(v) : String(v);
}

const SIZE_KEYS: ReadonlyArray<(p: { value: string }) => ReturnType<typeof webText>> = [
  (p) => webText("webSizeKB", p),
  (p) => webText("webSizeMB", p),
  (p) => webText("webSizeGB", p),
  (p) => webText("webSizeTB", p),
];

/** 1024-based size. Bytes: no decimals. KB and up: 2 decimals below 10, 1 below 100, none from 100. */
export function formatBytes(value: unknown, _w?: InfoWording): string | null {
  const n = toNumber(value);
  if (n === null || n <= 0) return null;
  let v = n;
  let u = 0;
  while (v >= 1024 && u < 4) {
    v /= 1024;
    u++;
  }
  if (u === 0) return resolveText(webText("webSizeBytes", { value: String(Math.round(v)) }));
  const decimals = v < 10 ? 2 : v < 100 ? 1 : 0;
  return resolveText(SIZE_KEYS[u - 1]({ value: v.toFixed(decimals) }));
}

/** Bits per second, shown as megabits per second with 2 decimals (1 Mb = 1,000,000 bits, as the app divides). */
export function formatBitrate(value: unknown, w: InfoWording): string | null {
  const n = toNumber(value);
  if (n === null || n <= 0) return null;
  return w.mbps((n / 1000000).toFixed(2));
}

/** Width and height in pixels, each rounded to a whole number. Either one missing or not above 0: null. */
export function formatDimensions(width: unknown, height: unknown, _w?: InfoWording): string | null {
  const wd = toNumber(width);
  const ht = toNumber(height);
  if (wd === null || ht === null || wd <= 0 || ht <= 0) return null;
  return resolveText(webText("webResolutionValue", { width: String(Math.round(wd)), height: String(Math.round(ht)) }));
}

/** Frames per second: rounded to 2 decimals, the trailing zero of a 1-decimal result removed (29.10 shows 29.1), then the unit. */
export function formatFps(value: unknown, w: InfoWording): string | null {
  const n = toNumber(value);
  if (n === null || n <= 0) return null;
  const r = Math.round(n * 100) / 100;
  const s = Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, "");
  return w.fps(s);
}

/** Seconds as H:MM:SS, or M:SS under an hour. The fraction of a second is dropped (floor). */
export function formatDurationLong(seconds: unknown): string | null {
  const n = toNumber(seconds);
  if (n === null || n <= 0) return null;
  const t = Math.floor(n);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

/**
 * Local date and time, as the app writes it: a numeric date, a space, then h:mm:ss with AM or PM.
 * The app uses the device locale (DateFormat.yMd(locale).add_jms()); here the browser's locale is used through Intl
 * (pass undefined for the browser's own). Intl's narrow no-break space before AM/PM is written as a plain space.
 * A missing or invalid date: null.
 */
export function formatModified(date: Date | null | undefined, locale?: string): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  const day = new Intl.DateTimeFormat(locale, { year: "numeric", month: "numeric", day: "numeric" }).format(date);
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", second: "2-digit" }).format(date);
  return `${day} ${time}`.replace(/[  ]/g, " ");
}
