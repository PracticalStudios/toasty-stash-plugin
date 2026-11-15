/**
 * The one math module of the engine, and a one-to-one port of feed_math.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_math.dart, read-only reference).
 *
 * What is exact across engines (browsers and Dart give the same 64-bit result):
 *   pow4, pow8 (repeated multiplication), and everything built only from + - * / comparisons, floor, min and max:
 *   jsRound, jsRoundInt, clampNum, safeDivide, daysSince (apart from the date parse), formatTime, jsSliceFromEnd,
 *   shuffleInPlace (given an exact generator), isoFromMs.
 * What is only equal to Dart within a relative 1e-12 (measured by the spike: engines round exp, log and pow
 * differently in the last bits): exp, log, and pow with a non-integer exponent, and so exponentialDecay (it calls pow).
 * Every engine file must call exp, log and pow from this module, never Math.exp, Math.log or Math.pow directly.
 *
 * Differences from Dart that cannot be one to one:
 *   - parseJsDateMs accepts only the forms the server sends (and Dart also reads): date, date with time, optional
 *     fraction, Z or +hh:mm / +hhmm; anything else is null. Dart-only forms are not read.
 *   - jsJsonEncode cannot tell a Dart int from a whole double; every whole number beyond 2^53 prints as a double.
 *   - isoFromMs is exact only for years 0..9999.
 *   - A whole double below 2^53 does not remember, once decoded, whether the text said 1 or 1.0. jsJsonEncode prints
 *     both as 1 (so does Dart's); Dart's '$x' would print 1.0 (see dartString in models.ts).
 */

export function exp(x: number): number {
  return Math.exp(x);
}

export function log(x: number): number {
  return Math.log(x);
}

/** Dart's pow edge cases differ from JavaScript's in a few places; those are handled here. */
export function pow(x: number, y: number): number {
  if (y === 0) return 1;
  if (x === 1) return 1;
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (x === -1 && (y === Infinity || y === -Infinity)) return 1;
  return Math.pow(x, y);
}

/** x^4 by repeated multiplication: the same 64-bit result in every browser. */
export function pow4(x: number): number {
  const x2 = x * x;
  return x2 * x2;
}

/** x^8 by repeated multiplication: the same 64-bit result in every browser. */
export function pow8(x: number): number {
  const x2 = x * x;
  const x4 = x2 * x2;
  return x4 * x4;
}

const MS_PER_DAY = 86400000; // FeedConstants.msPerDay

/** JavaScript Math.round: floor(x + 0.5). */
export function jsRound(x: number): number {
  return Math.floor(x + 0.5);
}

/**
 * jsRound as an int. Dart's `(x + 0.5).floor()` (feed_math.dart line 15) throws an UnsupportedError for NaN and for
 * plus or minus Infinity; the engine has no error class for it (feedback.ts:383 does the same with a plain Error and
 * Dart's message), so this throws a plain Error with Dart's message.
 */
export function jsRoundInt(x: number): number {
  const v = x + 0.5;
  if (!Number.isFinite(v)) throw new Error(`Unsupported operation: ${v}.floor()`);
  return Math.floor(v);
}

// Dart's white space set for int.parse / int.tryParse (a list measured against Dart 3.13.4).
const DART_INT_WHITESPACE = new Set<number>([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
]);
function isDartIntWhitespace(c: number): boolean {
  return DART_INT_WHITESPACE.has(c) || (c >= 0x2000 && c <= 0x200a);
}

/**
 * Dart `int.tryParse(source)` with no radix: leading and trailing white space (Dart's set) allowed, an optional sign,
 * then decimal digits or `0x` / `0X` hex digits; null for anything else.
 *
 * Rule INT-LIMIT: differs from Dart only for values beyond 2^53 - 1; Dart's behavior at its own limit, applied at the
 * port's. Dart has 64-bit integers and returns null when the text is beyond its range; the port has exact integers
 * up to 2^53 - 1 and returns null for a text whose exact value is outside plus or minus (2^53 - 1) (never a rounded
 * number, never a wrapped one). The decision is made from the digits (BigInt), not from the parsed double.
 */
export function dartIntTryParse(source: string): number | null {
  let start = 0;
  let end = source.length;
  while (start < end && isDartIntWhitespace(source.charCodeAt(start))) start++;
  while (end > start && isDartIntWhitespace(source.charCodeAt(end - 1))) end--;
  const m = /^([+-]?)(?:0[xX]([0-9a-fA-F]+)|([0-9]+))$/.exec(source.slice(start, end));
  if (m === null) return null;
  const magnitude = m[2] !== undefined ? BigInt("0x" + m[2]) : BigInt(m[3]);
  if (magnitude > 9007199254740991n) return null;
  const n = Number(magnitude);
  return m[1] === "-" ? (n === 0 ? 0 : -n) : n;
}

/** Constrain n to the inclusive min..max range. */
export function clampNum(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** Division that returns 0 when the divisor is 0 or not finite, or when the result is not finite. */
export function safeDivide(a: number, b: number): number {
  if (b === 0 || !Number.isFinite(b)) return 0;
  const result = a / b;
  return Number.isFinite(result) ? result : 0;
}

/** 0.5^(days / halfLife); a half-life of 0 or less gives 0. */
export function exponentialDecay(days: number, halfLifeDays: number): number {
  if (halfLifeDays <= 0) return 0;
  return pow(0.5, days / halfLifeDays);
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/**
 * Parse a date string the way JavaScript's Date.parse does for the formats the server sends, returning epoch
 * milliseconds or null when unparseable. A date without a time (2024-01-10) is read as UTC.
 */
export function parseJsDateMs(s: string | null | undefined): number | null {
  if (s == null || s.length === 0) return null;
  let text: string;
  if (DATE_ONLY.test(s)) {
    text = `${s}T00:00:00Z`;
  } else {
    const m = DATE_TIME.exec(s);
    if (!m) return null;
    let zone = m[3] ?? "";
    if (/^[+-]\d{2}$/.test(zone)) zone += ":00";
    else if (/^[+-]\d{4}$/.test(zone)) zone = `${zone.slice(0, 3)}:${zone.slice(3)}`;
    else zone = zone.toUpperCase();
    let time = m[2];
    if (time.length === 5) time += ":00";
    text = `${m[1]}T${time}${zone}`;
  }
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

/** Days from s to nowMs; unparseable -> null; a future date -> 0. */
export function daysSince(s: string | null | undefined, nowMs: number): number | null {
  const t = parseJsDateMs(s);
  if (t === null) return null;
  const result = (nowMs - t) / MS_PER_DAY;
  if (!Number.isFinite(result)) return null;
  return Math.max(0, result);
}

/** Seconds as M:SS; negative or not finite -> 0:00. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** In-place Fisher-Yates shuffle driven by rng (any object with nextDouble, such as DartRandom). */
export function shuffleInPlace<T>(list: T[], rng: { nextDouble(): number }): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng.nextDouble() * (i + 1));
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

/** Epoch milliseconds as the ISO string JavaScript's toISOString produces. */
export function isoFromMs(ms: number): string {
  return new Date(ms).toISOString();
}

/**
 * Keep the last max entries, matching JavaScript list.slice(-max): a positive max keeps the tail, 0 keeps
 * everything, a negative value drops the first -max entries.
 */
export function jsSliceFromEnd<T>(list: T[], max: number): T[] {
  if (max > 0) {
    return list.length <= max ? list.slice() : list.slice(list.length - max);
  }
  if (max === 0) return list.slice();
  const drop = -max;
  return drop >= list.length ? [] : list.slice(drop);
}

/**
 * Hidden key order of a plain object made by orderedRecord: a non-enumerable symbol property holding the keys in the
 * order Dart's map holds them. toEqual, JSON.stringify and Object.keys ignore it; jsJsonEncode and recordEntries use it.
 */
const KEY_ORDER = Symbol.for("toasty.keyOrder");

const INTEGER_LIKE = /^(?:0|[1-9]\d*)$/;

/**
 * A plain object holding entries in the given order. A plain object lists integer-like keys ("12") first, ascending;
 * when that would change the order, the intended order is kept in a hidden property that jsJsonEncode and
 * recordEntries honor. Otherwise it is an ordinary object.
 */
export function orderedRecord<V>(entries: Iterable<[string, V]>): Record<string, V> {
  const out: Record<string, V> = {};
  const keys: string[] = [];
  let sawIntegerLike = false;
  for (const [k, val] of entries) {
    if (!(k in out) || !Object.prototype.hasOwnProperty.call(out, k)) keys.push(k);
    out[k] = val;
    if (INTEGER_LIKE.test(k)) sawIntegerLike = true;
  }
  if (sawIntegerLike) {
    const plain = Object.keys(out);
    if (plain.length !== keys.length || plain.some((k, i) => k !== keys[i])) {
      Object.defineProperty(out, KEY_ORDER, { value: keys, enumerable: false });
    }
  }
  return out;
}

/** The entries of a plain object in its intended order (the hidden order of orderedRecord when it has one). */
export function recordEntries(o: Record<string, unknown>): [string, unknown][] {
  const order = (o as { [KEY_ORDER]?: string[] })[KEY_ORDER];
  if (order === undefined) return Object.entries(o);
  const seen = new Set<string>();
  const out: [string, unknown][] = [];
  for (const k of order) {
    if (Object.prototype.hasOwnProperty.call(o, k)) {
      out.push([k, o[k]]);
      seen.add(k);
    }
  }
  for (const [k, val] of Object.entries(o)) if (!seen.has(k)) out.push([k, val]);
  return out;
}

function jsNormalize(v: unknown): unknown {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (Array.isArray(v)) return v.map(jsNormalize);
  if (v instanceof Map) {
    const o = new Map<string, unknown>();
    for (const [k, val] of v) o.set(String(k), jsNormalize(val));
    return o;
  }
  if (v !== null && typeof v === "object") {
    if ((v as { [KEY_ORDER]?: string[] })[KEY_ORDER] !== undefined) {
      const m = new Map<string, unknown>();
      for (const [k, val] of recordEntries(v as Record<string, unknown>)) m.set(k, jsNormalize(val));
      return m;
    }
    const o: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) o[k] = jsNormalize(val);
    return o;
  }
  if (v === undefined) return null;
  return v;
}

function encodeJson(v: unknown): string {
  if (typeof v === "number") {
    const t = JSON.stringify(v);
    // Dart prints a double beyond 2^53 with a fraction (123456789012345680000.0).
    if (Number.isInteger(v) && Math.abs(v) >= 9007199254740992 && !/[e.]/i.test(t)) return `${t}.0`;
    return t;
  }
  if (typeof v === "bigint") return v.toString(); // a Dart int beyond 2^53 (from dartJsonDecode): its digits
  if (Array.isArray(v)) return `[${v.map(encodeJson).join(",")}]`;
  if (v instanceof Map) {
    return `{${[...v.entries()].map(([k, val]) => `${JSON.stringify(k)}:${encodeJson(val)}`).join(",")}}`;
  }
  if (v !== null && typeof v === "object") {
    return `{${Object.entries(v as Record<string, unknown>)
      .map(([k, val]) => `${JSON.stringify(k)}:${encodeJson(val)}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/**
 * JSON.stringify for JSON-like values as the Dart port prints them: whole numbers below 2^53 print without a
 * fraction (50 not 50.0), NaN and Infinity print as null, larger whole numbers keep ".0" as Dart doubles do.
 * Objects may be plain objects (JavaScript key order: integer-like keys first, ascending) or Maps (insertion order,
 * as Dart maps); a BigInt (an int from dartJsonDecode beyond 2^53) prints its digits.
 */
export function jsJsonEncode(value: unknown): string {
  return encodeJson(jsNormalize(value));
}

/** Dart FormatException. */
export class FormatException extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormatException";
  }
}

const INT64_MIN = -(1n << 63n);
const INT64_MAX = (1n << 63n) - 1n;
const NUM_RE = /-?(?:0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
const STR_RE = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;

/**
 * Dart jsonDecode that keeps what a plain JSON.parse loses:
 *  - objects become Map<string, unknown> in the order of the text (a repeated key keeps its first position and takes
 *    the last value, as a Dart map does); arrays stay arrays;
 *  - a number written as an integer (no fraction, no exponent) is a Dart int: a JavaScript number when it is a safe
 *    integer ("-0" gives +0), a BigInt when it is beyond 2^53 but inside the 64-bit range, and a number (Dart turns
 *    it into a double) beyond that; a number with a fraction or exponent is a Dart double: a JavaScript number ("-0.0"
 *    gives -0). Whether a WHOLE double such as 1.0 was written as 1 or 1.0 is not kept (see dartString).
 * Throws FormatException on malformed text, as Dart does.
 */
export function dartJsonDecode(text: string): unknown {
  let i = 0;
  const fail = (what: string): never => {
    throw new FormatException(`${what} at offset ${i}`);
  };
  const ws = (): void => {
    while (i < text.length) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13) i++;
      else break;
    }
  };
  const str = (): string => {
    STR_RE.lastIndex = i;
    const m = STR_RE.exec(text);
    if (!m) return fail("Invalid string");
    i += m[0].length;
    return JSON.parse(m[0]) as string;
  };
  const value = (): unknown => {
    ws();
    if (i >= text.length) return fail("Unexpected end of input");
    const c = text[i];
    if (c === "{") {
      i++;
      const out = new Map<string, unknown>();
      ws();
      if (text[i] === "}") {
        i++;
        return out;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') return fail("Expected a key");
        const k = str();
        ws();
        if (text[i] !== ":") return fail("Expected ':'");
        i++;
        out.set(k, value());
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "}") {
          i++;
          return out;
        }
        return fail("Expected ',' or '}'");
      }
    }
    if (c === "[") {
      i++;
      const out: unknown[] = [];
      ws();
      if (text[i] === "]") {
        i++;
        return out;
      }
      for (;;) {
        out.push(value());
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "]") {
          i++;
          return out;
        }
        return fail("Expected ',' or ']'");
      }
    }
    if (c === '"') return str();
    if (text.startsWith("true", i)) {
      i += 4;
      return true;
    }
    if (text.startsWith("false", i)) {
      i += 5;
      return false;
    }
    if (text.startsWith("null", i)) {
      i += 4;
      return null;
    }
    NUM_RE.lastIndex = i;
    const m = NUM_RE.exec(text);
    if (!m) return fail("Unexpected character");
    i += m[0].length;
    const isDouble = m[1] !== undefined || m[2] !== undefined;
    if (isDouble) return Number(m[0]);
    const n = Number(m[0]);
    if (Number.isSafeInteger(n)) return n === 0 ? 0 : n;
    const big = BigInt(m[0]);
    return big >= INT64_MIN && big <= INT64_MAX ? big : n;
  };
  const result = value();
  ws();
  if (i < text.length) fail("Unexpected character after the value");
  return result;
}

/** Read a JSON number as a double (null when absent or not a number). */
export function jsonDouble(v: unknown): number | null {
  if (typeof v === "bigint") return Number(v);
  return typeof v === "number" ? v : null;
}

/** Read a JSON number as an int (null when absent or not a finite number). */
export function jsonInt(v: unknown): number | null {
  if (typeof v === "bigint") return clampInt53(v);
  return typeof v === "number" && Number.isFinite(v) ? clampInt53(Math.trunc(v)) : null;
}

/**
 * Rule INT-LIMIT: differs from Dart only for values beyond 2^53 - 1; Dart's behavior at its own limit, applied at the
 * port's. Dart's `toInt()` clamps to its 64-bit range (12345678901234567890 becomes 9223372036854775807) and keeps
 * every int exactly; the port clamps to plus or minus (2^53 - 1), exactly decided from the digits for a BigInt, and
 * always returns a whole number, so it is written without a fraction. Values up to 2^53 - 1 are untouched.
 */
export function clampInt53(v: number | bigint): number {
  if (typeof v === "bigint") {
    if (v > 9007199254740991n) return Number.MAX_SAFE_INTEGER;
    if (v < -9007199254740991n) return -Number.MAX_SAFE_INTEGER;
    return Number(v);
  }
  if (v > Number.MAX_SAFE_INTEGER) return Number.MAX_SAFE_INTEGER;
  if (v < -Number.MAX_SAFE_INTEGER) return -Number.MAX_SAFE_INTEGER;
  return v;
}
