// The app's partial-date text (scene_format.dart partialDate, lines 29-37): a full day as "Jun 12, 2024" (yMMMd), a month as
// "Jun 2024" (yMMM), a year as "2024" (y); a text that is not a date is shown as it is. Stash sends "YYYY-MM-DD", and
// older data may carry "YYYY-MM" or "YYYY" (the server's partial dates). The browser's own locale words the month
// (the app uses the device locale). Pure: no React.

/** `raw` (Stash's date text) as the app writes it; `raw` unchanged when it is not a valid date. */
export function reelsPartialDateText(raw: string, locale?: string): string {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(raw.trim());
  if (m === null) return raw;
  const year = Number(m[1]);
  const month = m[2] === undefined ? null : Number(m[2]);
  const day = m[3] === undefined ? null : Number(m[3]);
  if (month !== null && (month < 1 || month > 12)) return raw;
  const at = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
  if (Number.isNaN(at.getTime())) return raw;
  if (day !== null && at.getUTCDate() !== day) return raw; // 2024-02-31 is not a day
  try {
    const opts: Intl.DateTimeFormatOptions = { timeZone: "UTC", year: "numeric" };
    if (month !== null) opts.month = "short";
    if (day !== null) opts.day = "numeric";
    return new Intl.DateTimeFormat(locale, opts).format(at);
  } catch {
    return raw;
  }
}
