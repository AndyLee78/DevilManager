import { parseHex } from "@render/art/raster";

/** 결투 장면이 쓰는 그리기 도구. 화면 크기는 전투 캔버스(640×360)의 두 배다. */
export const W = 1280;
export const H = 720;
export type Ctx = CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (g === null) throw new Error("2d context unavailable");
  g.imageSmoothingEnabled = false;
  return [canvas, g];
}

export const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => {
  const u = clamp(t);
  return u * u * (3 - 2 * u);
};
/** 번호마다 늘 같은 0..1 값. 꾸밈의 자리에만 쓴다. */
export const noise = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
export const rgba = (hex: string, a: number): string => {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r},${g},${b},${a})`;
};

export function polygon(g: Ctx, points: readonly (readonly [number, number])[]): void {
  g.beginPath();
  points.forEach(([x, y], i) => {
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  });
  g.closePath();
}

/** 반씩 줄였다 늘려 흐리게 한다. ctx.filter가 없는 브라우저에서도 된다. */
export function blur(src: HTMLCanvasElement, steps: number): HTMLCanvasElement {
  const chain = [src];
  const step = (from: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement => {
    const [canvas, g] = makeCanvas(Math.max(1, w), Math.max(1, h));
    g.imageSmoothingEnabled = true;
    g.drawImage(from, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
  for (let i = 0; i < steps; i++)
    chain.push(step(chain[i]!, chain[i]!.width >> 1, chain[i]!.height >> 1));
  let out = chain[steps]!;
  for (let i = steps - 1; i >= 0; i--) out = step(out, chain[i]!.width, chain[i]!.height);
  return out;
}

const glowSprites = new Map<string, HTMLCanvasElement>();

/** 둥근 빛. 색마다 한 번만 만들어 두고 크기를 바꿔 얹는다. */
export function glow(
  g: Ctx,
  x: number,
  y: number,
  r: number,
  color: string,
  alpha: number,
  squash = 1,
): void {
  if (alpha <= 0.004 || r <= 0) return;
  let sprite = glowSprites.get(color);
  if (sprite === undefined) {
    const [canvas, q] = makeCanvas(128, 128);
    const fill = q.createRadialGradient(64, 64, 0, 64, 64, 64);
    fill.addColorStop(0, rgba(color, 1));
    fill.addColorStop(0.25, rgba(color, 0.5));
    fill.addColorStop(0.55, rgba(color, 0.14));
    fill.addColorStop(1, rgba(color, 0));
    q.fillStyle = fill;
    q.fillRect(0, 0, 128, 128);
    sprite = canvas;
    glowSprites.set(color, sprite);
  }
  g.save();
  g.globalCompositeOperation = "lighter";
  g.globalAlpha = Math.min(1, alpha);
  g.imageSmoothingEnabled = true;
  g.drawImage(sprite, x - r, y - r * squash, r * 2, r * 2 * squash);
  g.restore();
}

/** 초승달 모양의 칼자국. */
export function crescent(
  g: Ctx,
  at: { x: number; y: number; r: number; angle: number; span: number; width: number },
  color: string,
  alpha: number,
): void {
  if (alpha <= 0) return;
  const n = 18;
  const points: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = -at.span / 2 + (at.span * i) / n;
    points.push([Math.cos(a) * at.r, Math.sin(a) * at.r]);
  }
  for (let i = n; i >= 0; i--) {
    const a = -at.span / 2 + (at.span * i) / n;
    const r = at.r - at.width * Math.sin((i / n) * Math.PI) ** 1.3;
    points.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  g.save();
  g.translate(at.x, at.y);
  g.rotate(at.angle);
  g.globalAlpha = Math.min(1, alpha);
  g.fillStyle = color;
  polygon(g, points);
  g.fill();
  g.restore();
}

export interface SparkBurst {
  x: number;
  y: number;
  /** 터진 뒤 흐른 시간과 꺼지는 시간(초). */
  age: number;
  life: number;
  count: number;
  seed: number;
  speed: number;
  dir: number;
  spread: number;
}

export function sparks(g: Ctx, b: SparkBurst, color: string, size: number): void {
  if (b.age < 0 || b.age > b.life) return;
  g.save();
  g.lineCap = "round";
  g.strokeStyle = color;
  for (let i = 0; i < b.count; i++) {
    const life = b.life * (0.5 + 0.5 * noise(b.seed + i * 3.1));
    if (b.age > life) continue;
    const angle = b.dir + (noise(b.seed + i * 7.7) - 0.5) * b.spread;
    const v = b.speed * (0.35 + noise(b.seed + i * 5.3));
    const slow = Math.exp(-4 * b.age);
    const vx = Math.cos(angle) * v;
    const vy = Math.sin(angle) * v;
    const x = b.x + (vx * (1 - slow)) / 4;
    const y = b.y + (vy * (1 - slow)) / 4 + 420 * b.age * b.age;
    g.globalAlpha = 1 - b.age / life;
    g.lineWidth = size * (1 - b.age / life) + 0.6;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - vx * slow * 0.035, y - vy * slow * 0.035 - 16.8 * b.age);
    g.stroke();
  }
  g.restore();
}

/** 빛나는 층을 얹고 둘레로 번지게 한다. */
export class Bloom {
  private readonly steps = [4, 8, 16].map((k) => makeCanvas(W / k, H / k));

  apply(g: Ctx, light: HTMLCanvasElement, amount: number): void {
    let src = light;
    for (const [canvas, q] of this.steps) {
      q.clearRect(0, 0, canvas.width, canvas.height);
      q.imageSmoothingEnabled = true;
      q.drawImage(src, 0, 0, canvas.width, canvas.height);
      src = canvas;
    }
    g.save();
    g.globalCompositeOperation = "lighter";
    g.imageSmoothingEnabled = true;
    g.drawImage(light, 0, 0);
    [0.55, 0.55, 0.9].forEach((k, i) => {
      g.globalAlpha = k * amount;
      g.drawImage(this.steps[i]![0], 0, 0, W, H);
    });
    g.restore();
  }
}
