// WATCH-02A: the time text of the watch page's controls. App: SceneFormat.duration -> BrowseStrings.duration
// (browse_strings.dart:218-225): seconds rounded, "m:ss" under an hour, "h:mm:ss" from an hour. (Duplicated here on purpose:
// the other screens' formatters live in their own chunks; a later clean-up may share one.)
export function formatClock(seconds: number): string {
  const total = Math.round(Number.isFinite(seconds) && seconds > 0 ? seconds : 0);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number): string => (n < 10 ? "0" + n : String(n));
  return h > 0 ? h + ":" + two(m) + ":" + two(s) : m + ":" + two(s);
}
