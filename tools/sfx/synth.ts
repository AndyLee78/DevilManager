/**
 * 효과음 합성의 기본 부품(6단계 T87). FM과 걸러 낸 잡음만으로 소리를 쌓는다.
 * 같은 레시피는 늘 같은 소리를 낸다(무작위는 고정 시드).
 */

export const RATE = 48_000;
const TAU = Math.PI * 2;

/** 고정 시드 난수(mulberry32). 0..1. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface FmOptions {
  /** 시작 높이(Hz). */
  f: number;
  /** 미끄러져 닿는 높이. 없으면 그대로. */
  to?: number;
  /** 미끄러지는 빠르기(초). */
  glide?: number;
  /** 변조파의 비율. 정수가 아니면 쇳소리가 난다. */
  ratio?: number;
  /** 변조 깊이. 클수록 밝고 거칠다. */
  index?: number;
  /** 변조가 잦아드는 시간(초). */
  bright?: number;
  /** 소리가 잦아드는 시간(초). */
  decay: number;
  attack?: number;
  /** 잦아들기 전에 버티는 시간(초). */
  hold?: number;
  /** 변조파의 되먹임. 브라스처럼 거친 결. */
  feedback?: number;
  /** 떨림의 깊이(비율)와 빠르기(Hz). */
  vibrato?: [number, number];
  gain?: number;
}

export type NoiseKind = "low" | "band" | "high";

export interface NoiseOptions {
  kind: NoiseKind;
  f: number;
  to?: number;
  glide?: number;
  /** 0에 가까울수록 좁게 울린다. */
  damp?: number;
  decay: number;
  attack?: number;
  hold?: number;
  gain?: number;
}

function envelope(t: number, attack: number, hold: number, decay: number): number {
  if (t < attack) return t / attack;
  const after = t - attack - hold;
  return after <= 0 ? 1 : Math.exp(-after / decay);
}

/** 양끝이 자유로운 막대의 배음 비율. 칼날이 이렇게 울린다. */
const BAR = [1, 2.756, 5.404, 8.933, 13.344, 18.638];

/** 소리 하나를 쌓는 종이. */
export class Sound {
  readonly data: Float64Array;
  readonly random: () => number;

  constructor(seconds: number, seed: number) {
    this.data = new Float64Array(Math.ceil(seconds * RATE));
    this.random = seeded(seed);
  }

  /** 두 연산자 FM 한 음. */
  fm(at: number, o: FmOptions): this {
    const { f, to = f, glide = 0.05, ratio = 1, index = 0, bright = o.decay, gain = 1 } = o;
    const { decay, attack = 0.001, hold = 0, feedback = 0, vibrato = [0, 0] } = o;
    const start = Math.round(at * RATE);
    let phase = 0;
    let mod = 0;
    let back = 0;
    for (let i = start; i < this.data.length; i++) {
      const t = (i - start) / RATE;
      const env = envelope(t, attack, hold, decay);
      if (t > attack + hold && env < 1e-4) break;
      const wobble = 1 + vibrato[0] * Math.sin(TAU * vibrato[1] * t);
      const hz = (to + (f - to) * Math.exp(-t / glide)) * wobble;
      phase += (TAU * hz) / RATE;
      mod += (TAU * hz * ratio) / RATE;
      back = Math.sin(mod + feedback * back);
      const depth = index * envelope(t, attack, hold, bright);
      this.data[i]! += gain * env * Math.sin(phase + depth * back);
    }
    return this;
  }

  /** 걸러 낸 잡음 한 번(상태 변수 필터). */
  noise(at: number, o: NoiseOptions): this {
    const { kind, f, to = f, glide = 0.05, damp = 0.7, decay, attack = 0.001, hold = 0 } = o;
    const gain = o.gain ?? 1;
    const start = Math.round(at * RATE);
    let low = 0;
    let band = 0;
    for (let i = start; i < this.data.length; i++) {
      const t = (i - start) / RATE;
      const env = envelope(t, attack, hold, decay);
      if (t > attack + hold && env < 1e-4) break;
      const hz = Math.min(9000, to + (f - to) * Math.exp(-t / glide));
      const k = 2 * Math.sin((Math.PI * hz) / RATE);
      const x = this.random() * 2 - 1;
      low += k * band;
      const high = x - low - damp * band;
      band += k * high;
      const y = kind === "low" ? low : kind === "band" ? band * damp : high;
      this.data[i]! += gain * env * y;
    }
    return this;
  }

  /** 북과 둔탁한 충격: 높이가 떨어지는 낮은 음. */
  thump(at: number, f: number, to: number, decay: number, gain = 1): this {
    return this.fm(at, {
      f,
      to,
      glide: decay * 0.35,
      ratio: 1.5,
      index: 1.2,
      bright: 0.02,
      decay,
      gain,
    });
  }

  /** 쇠붙이: 정수가 아닌 비율의 음을 겹친다. */
  clang(at: number, f: number, decay: number, gain = 1): this {
    this.fm(at, { f, ratio: 1.414, index: 3.2, bright: decay * 0.4, decay, gain: gain * 0.6 });
    this.fm(at, {
      f: f * 2.76,
      ratio: 1.73,
      index: 1.6,
      bright: decay * 0.2,
      decay: decay * 0.6,
      gain: gain * 0.35,
    });
    this.fm(at, { f: f * 5.4, ratio: 0.71, index: 0.8, decay: decay * 0.3, gain: gain * 0.2 });
    return this;
  }

  /**
   * 부딪힌 칼날. 양끝이 자유로운 쇠막대의 배음을 사인으로 쌓는다. 배음마다 조금 어긋난 짝이 있어 떨린다.
   * bright가 클수록 높은 배음이 많다(0..1).
   */
  blade(at: number, f: number, decay: number, gain = 1, bright = 0.6): this {
    const start = Math.round(at * RATE);
    BAR.forEach((ratio, n) => {
      const base = f * ratio;
      if (base > 15_000) return;
      const fall = decay / (1 + n * 0.55);
      const amp = (gain * bright ** n) / (n === 0 ? 1.6 : 1);
      for (const off of [1, 1.0035 + this.random() * 0.004]) {
        const w = (TAU * base * off) / RATE;
        const turn = this.random() * TAU;
        for (let i = start; i < this.data.length; i++) {
          const t = (i - start) / RATE;
          const env = Math.min(1, t / 0.0006) * Math.exp(-t / fall);
          if (t > 0.001 && env < 1e-4) break;
          this.data[i]! += 0.5 * amp * env * Math.sin(w * (i - start) + turn);
        }
      }
    });
    return this;
  }

  /**
   * 칼날을 긁는 소리. 거친 잡음으로 쇠막대의 배음을 울린다. 높이가 f에서 to로 옮겨 간다.
   * grain은 1초에 걸리는 횟수.
   */
  rub(at: number, f: number, to: number, seconds: number, gain = 1, grain = 70): this {
    const start = Math.round(at * RATE);
    const n = Math.round(seconds * RATE);
    const tail = Math.round(0.08 * RATE);
    const states = BAR.map(() => [0, 0] as [number, number]);
    let catchAt = 0;
    let push = 1;
    for (let i = 0; i < n + tail && start + i < this.data.length; i++) {
      const u = Math.min(1, i / n);
      if (i >= catchAt) {
        push = 0.35 + this.random() * 0.65;
        catchAt = i + (RATE / grain) * (0.5 + this.random());
      }
      const press = i < n ? Math.sin(Math.PI * u ** 0.7) * push : 0;
      const x = (this.random() * 2 - 1) * press;
      let y = 0.12 * x;
      BAR.forEach((ratio, k) => {
        const hz = f * (to / f) ** u * ratio;
        if (hz > 15_000) return;
        const r = Math.exp((-Math.PI * hz * 0.02) / RATE);
        const s = states[k]!;
        const v = (1 - r) * x * 6 + 2 * r * Math.cos((TAU * hz) / RATE) * s[0] - r * r * s[1];
        s[1] = s[0];
        s[0] = v;
        y += v * 0.7 ** k;
      });
      this.data[start + i]! += gain * y;
    }
    return this;
  }

  /** FM 벨. */
  bell(at: number, f: number, decay: number, gain = 1): this {
    this.fm(at, { f, ratio: 3.5, index: 1.8, bright: decay * 0.35, decay, gain: gain * 0.7 });
    this.fm(at, { f: f * 2, ratio: 1, index: 0.4, decay: decay * 0.5, gain: gain * 0.2 });
    return this;
  }

  /** FM 브라스. */
  brass(at: number, f: number, hold: number, gain = 1): this {
    const base = {
      ratio: 1,
      index: 2.4,
      feedback: 0.5,
      attack: 0.03,
      hold,
      decay: 0.09,
      bright: 0.07,
    };
    this.fm(at, { ...base, f, gain: gain * 0.6 });
    this.fm(at, { ...base, f: f * 1.004, gain: gain * 0.4 });
    return this;
  }

  /** 짧은 방 울림. mix는 울림의 크기. */
  room(mix: number, seconds = 0.12): this {
    const taps = [0.0113, 0.0171, 0.0237, 0.0311].map((t) => Math.round(t * RATE));
    const wet = new Float64Array(this.data.length);
    for (const d of taps) {
      const g = Math.exp((-3 * d) / RATE / seconds);
      const line = new Float64Array(this.data.length);
      let dull = 0;
      for (let i = d; i < line.length; i++) {
        const x = this.data[i - d]! + line[i - d]! * g;
        dull += 0.45 * (x - dull);
        line[i] = dull;
        wet[i]! += dull / taps.length;
      }
    }
    for (let i = 0; i < wet.length; i++) this.data[i]! += mix * wet[i]!;
    return this;
  }
}

export interface Level {
  /** 저음을 덜어 낸, 가장 큰 50ms의 RMS(dBFS). 들리는 크기를 맞춘다. */
  loud: number;
  /** 넘지 않을 최대값(dBFS). */
  peak: number;
}

export const toDb = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));
export const fromDb = (db: number) => 10 ** (db / 20);

/** 귀는 저음에 둔하다. 이 아래를 덜 세어야 북과 벨의 크기가 비슷하게 들린다(Hz). */
const EAR_LOW = 120;

function loudest(raw: ArrayLike<number>): number {
  const pole = Math.exp((-TAU * EAR_LOW) / RATE);
  const data = new Float64Array(raw.length);
  for (let i = 1; i < raw.length; i++) data[i] = pole * (data[i - 1]! + raw[i]! - raw[i - 1]!);
  const size = Math.round(0.05 * RATE);
  let sum = 0;
  let best = 0;
  for (let i = 0; i < data.length; i++) {
    sum += data[i]! ** 2;
    if (i >= size) sum -= data[i - size]! ** 2;
    best = Math.max(best, sum);
  }
  return Math.sqrt(Math.max(0, best) / size);
}

/** 앞 무음을 자르고, 크기를 맞추고, 꼬리를 정리한다. */
export function finish(sound: Sound, level: Level): Float32Array {
  // 귀에 들리지 않는 낮은 울림과 치우침을 없앤다.
  const x = new Float64Array(sound.data.length);
  const pole = Math.exp((-TAU * 35) / RATE);
  let prev = 0;
  let out = 0;
  for (let i = 0; i < x.length; i++) {
    out = pole * (out + sound.data[i]! - prev);
    prev = sound.data[i]!;
    x[i] = out;
  }
  const top = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const first = Math.max(0, x.findIndex((v) => Math.abs(v) > top * 0.01) - 24);
  let last = x.length - 1;
  while (last > first && Math.abs(x[last]!) < top * 0.002) last--;
  const body = x.slice(first, last + 1);
  const gain = fromDb(level.loud) / loudest(body);
  const cap = fromDb(level.peak);
  const fade = Math.min(body.length, Math.round(0.012 * RATE));
  return Float32Array.from(body, (v, i) => {
    // 봉우리는 부드럽게 눌러 cap을 넘지 않는다.
    const y = cap * Math.tanh((v * gain) / cap);
    const left = body.length - 1 - i;
    return left < fade ? y * (left / fade) : y;
  });
}

export interface Measure {
  seconds: number;
  /** 첫 소리까지의 시간(초). */
  lead: number;
  peak: number;
  loud: number;
}

/** 소리 지침 5.1절의 규격을 재는 자. 파일에서 읽은 소리에도 쓴다. */
export function measure(data: ArrayLike<number>): Measure {
  let top = 0;
  for (let i = 0; i < data.length; i++) top = Math.max(top, Math.abs(data[i]!));
  let first = 0;
  while (first < data.length && Math.abs(data[first]!) < top * 0.05) first++;
  return {
    seconds: data.length / RATE,
    lead: first / RATE,
    peak: toDb(top),
    loud: toDb(loudest(data)),
  };
}

/** 16비트 모노 WAV. */
export function wav(data: Float32Array): Buffer {
  const b = Buffer.alloc(44 + data.length * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + data.length * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(data.length * 2, 40);
  data.forEach((v, i) => b.writeInt16LE(Math.round(v * 32767), 44 + i * 2));
  return b;
}
