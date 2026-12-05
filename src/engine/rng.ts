export interface Rng {
  next(): number;
  uniform(lo: number, hi: number): number;
  normal(mean: number, sd: number): number;
  int(lo: number, hiInclusive: number): number;
  chance(p: number): boolean;
  fork(label: string): Rng;
  getState(): number[];
}

const GOLDEN = 0x9e3779b9;
const UINT32 = 4294967296;

function splitmix32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + GOLDEN) | 0;
    let mixed = state ^ (state >>> 16);
    mixed = Math.imul(mixed, 0x21f0aaad);
    mixed ^= mixed >>> 15;
    mixed = Math.imul(mixed, 0x735a2d97);
    mixed ^= mixed >>> 15;
    return mixed >>> 0;
  };
}

function fnv1a(label: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < label.length; index += 1) {
    hash ^= label.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mixSeed(state: readonly number[], hash: number): number {
  let seed = hash;
  for (const word of state) {
    seed = Math.imul(seed ^ word, GOLDEN) >>> 0;
  }
  return seed;
}

export function createRng(seed: number | number[]): Rng {
  const words = typeof seed === "number" ? expandSeed(seed) : restoreState(seed);
  return createStream(words);
}

function expandSeed(seed: number): [number, number, number, number] {
  const mix = splitmix32(seed);
  return [mix(), mix(), mix(), mix()];
}

function restoreState(seed: number[]): [number, number, number, number] {
  if (seed.length !== 4) {
    throw new Error("Rng state must contain 4 numbers");
  }
  const a = seed[0];
  const b = seed[1];
  const c = seed[2];
  const d = seed[3];
  if (a === undefined || b === undefined || c === undefined || d === undefined) {
    throw new Error("Rng state must contain 4 numbers");
  }
  return [a | 0, b | 0, c | 0, d | 0];
}

function createStream(words: [number, number, number, number]): Rng {
  let a = words[0] | 0;
  let b = words[1] | 0;
  let c = words[2] | 0;
  let d = words[3] | 0;

  const next = (): number => {
    const sum = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + sum) | 0;
    return (sum >>> 0) / UINT32;
  };

  const rng: Rng = {
    next,
    uniform(lo, hi) {
      return lo + next() * (hi - lo);
    },
    normal(mean, sd) {
      let u = 0;
      let v = 0;
      while (u === 0) {
        u = next();
      }
      while (v === 0) {
        v = next();
      }
      const radius = Math.sqrt(-2 * Math.log(u));
      const z = radius * Math.cos(2 * Math.PI * v);
      return mean + z * sd;
    },
    int(lo, hiInclusive) {
      const span = hiInclusive - lo + 1;
      return lo + Math.floor(next() * span);
    },
    chance(p) {
      return next() < p;
    },
    fork(label) {
      return createRng(mixSeed(rng.getState(), fnv1a(label)));
    },
    getState() {
      return [a, b, c, d];
    },
  };

  return rng;
}
