/** DOM 없이 픽셀을 찍는 RGBA 버퍼. 테스트에서 색 수와 해시를 잴 수 있다. */
export class Raster {
  readonly data: Uint8ClampedArray;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  set(x: number, y: number, hex: string): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const [r, g, b] = parseHex(hex);
    const i = (Math.floor(y) * this.width + Math.floor(x)) * 4;
    this.data[i] = r;
    this.data[i + 1] = g;
    this.data[i + 2] = b;
    this.data[i + 3] = 255;
  }

  rect(x: number, y: number, w: number, h: number, hex: string): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + w));
    const y1 = Math.min(this.height, Math.floor(y + h));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) this.set(xx, yy, hex);
    }
  }

  /** 이 픽셀이 hex 색인가. */
  is(x: number, y: number, hex: string): boolean {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;
    const [r, g, b] = parseHex(hex);
    const i = (Math.floor(y) * this.width + Math.floor(x)) * 4;
    return (
      this.data[i + 3] === 255 &&
      this.data[i] === r &&
      this.data[i + 1] === g &&
      this.data[i + 2] === b
    );
  }

  /** 서로 다른 불투명 색 수. */
  colorCount(): number {
    const seen = new Set<number>();
    for (let i = 0; i < this.data.length; i += 4) {
      if (this.data[i + 3] === 0) continue;
      seen.add((this.data[i]! << 16) | (this.data[i + 1]! << 8) | this.data[i + 2]!);
    }
    return seen.size;
  }

  /** FNV-1a 32비트 해시(같은 그림인지 비교용). */
  hash(): string {
    let h = 0x811c9dc5;
    for (const v of this.data) {
      h ^= v;
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  toCanvas(): HTMLCanvasElement {
    const cv = document.createElement("canvas");
    cv.width = this.width;
    cv.height = this.height;
    const ctx = cv.getContext("2d");
    if (ctx === null) throw new Error("2d context unavailable");
    this.copyTo(ctx);
    return cv;
  }

  /** 이미 있는 캔버스에 그대로 옮긴다. 매 프레임 바뀌는 그림이 캔버스를 새로 만들지 않게 한다. */
  copyTo(ctx: CanvasRenderingContext2D): void {
    const img = ctx.createImageData(this.width, this.height);
    img.data.set(this.data);
    ctx.putImageData(img, 0, 0);
  }
}

const cache = new Map<string, [number, number, number]>();

export function parseHex(hex: string): [number, number, number] {
  const hit = cache.get(hex);
  if (hit !== undefined) return hit;
  const v = hex.replace("#", "");
  const n = parseInt(v.length === 3 ? v.replace(/./g, "$&$&") : v, 16);
  const rgb: [number, number, number] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  cache.set(hex, rgb);
  return rgb;
}

/** 4×4 바이어 행렬 문턱(0..1). 디더링으로 두 색을 섞을 때 쓴다. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export function bayer(x: number, y: number): number {
  return (BAYER[(y & 3) * 4 + (x & 3)]! + 0.5) / 16;
}

/** t(0..1) 비율로 a와 b를 디더링해 고른다. */
export function dither(x: number, y: number, t: number, a: string, b: string): string {
  return t > bayer(x, y) ? b : a;
}
