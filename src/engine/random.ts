/**
 * Dart's seeded random generator, reproduced bit for bit.
 *
 * Source: Dart SDK 3.13.4, files
 *   lib/_internal/vm/lib/math_patch.dart   (class _Random, factory Random(seed), _Random._setupSeed)
 *   lib/collection/list.dart               (ListMixin.shuffle)
 * The SDK is at tooling/flutter/bin/cache/dart-sdk/ in the StashTV project.
 *
 * Algorithm: multiply-with-carry on a 64-bit state (A = 0xffffda61). The seed is mixed with Thomas Wang's 64-bit hash
 * (_setupSeed), then the state is advanced four times. Dart ints are signed 64-bit and wrap; here the state is a
 * BigInt kept in 0..2^64-1, which gives the same low 32 bits and the same logical shift (>>>) results.
 * No Math.random anywhere.
 */

const M64 = (1n << 64n) - 1n;
const M32 = 0xffffffffn;
const POW2_32 = 4294967296;
const POW2_53_D = 9007199254740992;
const POW2_27_D = 134217728;

/** Thomas Wang 64-bit mix (_Random._setupSeed). */
function setupSeed(seed: bigint): bigint {
  let n = BigInt.asUintN(64, seed);
  n = (~n + (n << 21n)) & M64;
  n = n ^ (n >> 24n);
  n = (n * 265n) & M64;
  n = n ^ (n >> 14n);
  n = (n * 21n) & M64;
  n = n ^ (n >> 28n);
  n = (n + (n << 31n)) & M64;
  if (n === 0n) n = 0x5a17n;
  return n;
}

export class DartRandom {
  private state: bigint;

  /** seed: a whole number (negative and above 32 bits are fine) or a bigint (wrapped to signed 64 bits like Dart). */
  constructor(seed: number | bigint) {
    let s: bigint;
    if (typeof seed === "bigint") {
      s = seed;
    } else {
      if (!Number.isFinite(seed) || Math.trunc(seed) !== seed) {
        throw new RangeError("DartRandom seed must be a whole number");
      }
      s = BigInt(seed);
    }
    this.state = setupSeed(s);
    for (let i = 0; i < 4; i++) this.nextState();
  }

  private nextState(): void {
    const lo = this.state & M32;
    const hi = this.state >> 32n;
    this.state = (0xffffda61n * lo + hi) & M64;
  }

  /** Uniform integer in 0 .. max-1; max in 1 .. 2^32 (Dart throws RangeError otherwise). */
  nextInt(max: number): number {
    if (!(max >= 1) || max > POW2_32 || Math.trunc(max) !== max) {
      throw new RangeError("max must be a whole number from 1 to 2^32");
    }
    const isPow2 = max <= 0x40000000 ? (max & (max - 1)) === 0 : max === POW2_32;
    if (isPow2) {
      this.nextState();
      return Number(this.state & M32 & BigInt(max - 1));
    }
    const mx = BigInt(max);
    const lim = BigInt(POW2_32);
    let rnd: bigint;
    let res: bigint;
    do {
      this.nextState();
      rnd = this.state & M32;
      res = rnd % mx;
    } while (rnd - res + mx > lim);
    return Number(res);
  }

  /** ((nextInt(2^26) * 2^27) + nextInt(2^27)) / 2^53; exact in 64-bit doubles. */
  nextDouble(): number {
    return (this.nextInt(1 << 26) * POW2_27_D + this.nextInt(1 << 27)) / POW2_53_D;
  }

  nextBool(): boolean {
    return this.nextInt(2) === 0;
  }
}

/** The same result as Dart's `list.shuffle(random)` (ListMixin.shuffle): swaps from the end with nextInt(length). */
export function dartShuffle<T>(list: T[], random: DartRandom): void {
  let length = list.length;
  while (length > 1) {
    const pos = random.nextInt(length);
    length -= 1;
    const tmp = list[length];
    list[length] = list[pos];
    list[pos] = tmp;
  }
}
