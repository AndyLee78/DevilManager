import { Raster, bayer, parseHex } from "@render/art/raster";
import { DUEL_PAL } from "@render/palette";
import type { FighterLook, Ramp } from "./look";
import type { Pose } from "./pose";

/**
 * 결투에 나서는 큰 장수(T94). 자세에서 관절 자리를 구하고, 몸의 부분마다 명암을 계산해 몇 단계 색으로 끊어 찍는다.
 * 그림 파일이 없어 병종, 소속색, 초상의 색을 바꿔 입힐 수 있다. 오른쪽을 본다.
 */
export const RIG_W = 190;
export const RIG_H = 134;
/** 발밑 가운데의 자리. */
export const FOOT_X = 94;
export const FOOT_Y = 124;

export type Vec = readonly [number, number];

const TAU = Math.PI / 180;
const dir = (deg: number, len: number): Vec => [
  Math.sin(deg * TAU) * len,
  Math.cos(deg * TAU) * len,
];
const plus = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const THIGH = 14;
const SHIN = 14;
const UPPER = 11;
const FORE = 10;

export interface Joints {
  pelvis: Vec;
  chest: Vec;
  head: Vec;
  shoulder: Vec;
  elbow: Vec;
  hand: Vec;
  /** 무기의 끝과 날의 가운데. 칼자국이 지나는 자리다. */
  tip: Vec;
  mid: Vec;
}

export function joints(p: Pose, weaponLen: number): Joints {
  const pelvis: Vec = [FOOT_X + p.hip, FOOT_Y - 30.5 + p.crouch * 0.8];
  const chest = plus(pelvis, [Math.sin(p.lean * TAU) * 20, -Math.cos(p.lean * TAU) * 20]);
  const neck = (p.lean * 0.6 + p.head) * TAU;
  const head: Vec = [chest[0] + Math.sin(neck) * 11 + 1.5, chest[1] - Math.cos(neck) * 11];
  const shoulder = plus(chest, [-1, 2]);
  const elbow = plus(shoulder, dir(p.nearUpper, UPPER));
  const hand = plus(elbow, dir(p.nearFore, FORE));
  return {
    pelvis,
    chest,
    head,
    shoulder,
    elbow,
    hand,
    tip: plus(hand, dir(p.weapon, weaponLen)),
    mid: plus(hand, dir(p.weapon, weaponLen * 0.42)),
  };
}

/** 두 마디 팔다리의 가운데 관절. */
function bend(a: Vec, b: Vec, l1: number, l2: number, way: 1 | -1): Vec {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.max(2, Math.min(l1 + l2 - 0.2, Math.hypot(dx, dy)));
  const cos = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const angle = Math.atan2(dy, dx) - way * Math.acos(Math.max(-1, Math.min(1, cos)));
  return [a[0] + Math.cos(angle) * l1, a[1] + Math.sin(angle) * l1];
}

/** 명암을 계산하며 찍는 도트 판. */
export class RigRaster extends Raster {
  clear(): void {
    this.data.fill(0);
  }

  private solid(x: number, y: number): boolean {
    return (
      x >= 0 &&
      y >= 0 &&
      x < this.width &&
      y < this.height &&
      this.data[(y * this.width + x) * 4 + 3]! > 0
    );
  }

  dot(x: number, y: number, hex: string): void {
    this.set(Math.floor(x), Math.floor(y), hex);
  }

  tone(x: number, y: number, light: number, ramp: Ramp): void {
    const k = Math.floor(light * ramp.length + (bayer(x, y) - 0.5) * 0.55);
    this.set(x, y, ramp[Math.max(0, Math.min(ramp.length - 1, k))]!);
  }

  /** 굵기가 변하는 둥근 막대. ink가 있으면 둘레에 윤곽을 두른다. */
  limb(
    a: Vec,
    ra: number,
    b: Vec,
    rb: number,
    ramp: Ramp,
    ink: string | null = DUEL_PAL.ink,
    bias = 0,
  ): void {
    const reach = Math.max(ra, rb) + 2;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = Math.max(1e-6, dx * dx + dy * dy);
    const x1 = Math.max(a[0], b[0]) + reach;
    const y1 = Math.max(a[1], b[1]) + reach;
    for (let y = Math.floor(Math.min(a[1], b[1]) - reach); y <= y1; y++) {
      for (let x = Math.floor(Math.min(a[0], b[0]) - reach); x <= x1; x++) {
        const t = clamp01(((x - a[0]) * dx + (y - a[1]) * dy) / len2);
        const r = ra + (rb - ra) * t;
        const nx = (x - a[0] - dx * t) / r;
        const ny = (y - a[1] - dy * t) / r;
        const q = nx * nx + ny * ny;
        if (q <= 1) {
          const light = nx * 0.42 - ny * 0.72 + Math.sqrt(1 - q) * 0.35 - 0.1;
          this.tone(x, y, clamp01(0.42 + 0.5 * light + bias), ramp);
        } else if (ink !== null && Math.sqrt(q) * r <= r + 1) {
          this.set(x, y, ink);
        }
      }
    }
  }

  ball(at: Vec, r: number, ramp: Ramp, ink: string | null = DUEL_PAL.ink, bias = 0): void {
    this.limb(at, r, [at[0] + 0.4, at[1]], r, ramp, ink, bias);
  }

  shape(points: readonly Vec[], ramp: Ramp, shade: (x: number, y: number) => number): void {
    const inside = (x: number, y: number): boolean => {
      let hit = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i]!;
        const [xj, yj] = points[j]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
      }
      return hit;
    };
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const x1 = Math.max(...xs) + 1;
    const y1 = Math.max(...ys) + 1;
    for (let y = Math.floor(Math.min(...ys)) - 1; y <= y1; y++) {
      for (let x = Math.floor(Math.min(...xs)) - 1; x <= x1; x++) {
        if (inside(x, y)) this.tone(x, y, clamp01(shade(x, y)), ramp);
        else if (inside(x + 1, y) || inside(x - 1, y) || inside(x, y + 1) || inside(x, y - 1)) {
          this.set(x, y, DUEL_PAL.ink);
        }
      }
    }
  }

  /** (dx, dy) 쪽에서 오는 빛을 가장자리에 두른다. */
  rim(dx: number, dy: number, hex: string, amount: number): void {
    if (amount <= 0.01) return;
    const color = parseHex(hex);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (!this.solid(x, y)) continue;
        let k = 0;
        if (!this.solid(x + dx, y + dy)) k = 0.35;
        else if (!this.solid(x + dx * 2, y + dy * 2)) k = 1;
        else if (!this.solid(x + dx * 3, y + dy * 3)) k = 0.55;
        if (k === 0) continue;
        const i = (y * this.width + x) * 4;
        for (const c of [0, 1, 2] as const) {
          const was = this.data[i + c]!;
          this.data[i + c] = was + (color[c] - was * 0.3) * amount * k;
        }
      }
    }
  }

  whiten(amount: number): void {
    if (amount <= 0) return;
    for (let i = 0; i < this.data.length; i++) {
      if (i % 4 !== 3) this.data[i] = this.data[i]! + (255 - this.data[i]!) * amount;
    }
  }
}

export interface RigLight {
  /** 상대 쪽(앞)과 뒤에서 오는 빛. */
  front: string;
  frontAmount: number;
  back: string;
  backAmount: number;
  /** 맞는 순간 하얗게 뜨는 정도. */
  flash: number;
  /** 움직이는 빠르기. 망토와 머리카락이 뒤로 날린다. */
  wind: number;
  /** 흐르는 시간(초). */
  time: number;
}

function drawCape(r: RigRaster, j: Joints, look: FighterLook, l: RigLight): void {
  const x = j.chest[0] - 3;
  const y = j.chest[1] - 2;
  const w = l.wind;
  const wave = (k: number) => Math.sin(l.time * 7 + k) * (1.5 + Math.abs(w) * 0.1);
  const hem = FOOT_Y - 5 - Math.abs(w) * 0.55;
  r.shape(
    [
      [x + 5, y],
      [x - 5, y + 1],
      [x - 11 - w * 0.4 + wave(0), (y + hem) / 2 - 3],
      [x - 17 - w + wave(1), hem + wave(2)],
      [x - 11 - w * 0.9 + wave(1.6), hem - 3],
      [x - 7 - w * 0.75 + wave(2), hem + 2 + wave(3)],
      [x - 1 - w * 0.4 + wave(3), hem - 1],
      [j.pelvis[0] + 3, j.pelvis[1] + 2],
    ],
    look.cloth,
    (px, py) =>
      0.4 +
      0.34 * Math.sin((px - x) * 0.75 + (py - y) * (0.12 + w * 0.012) + l.time * 3) -
      (py - y) * 0.004,
  );
}

function drawLeg(
  r: RigRaster,
  hip: Vec,
  foot: Vec,
  look: FighterLook,
  size: number,
  bias: number,
): void {
  const knee = bend(hip, foot, THIGH, SHIN, 1);
  const ankle = plus(foot, [0, -2]);
  r.limb(hip, 5.2 * size, knee, 4 * size, look.armor, DUEL_PAL.ink, bias);
  r.limb(knee, 3.9 * size, ankle, 3 * size, look.armor, DUEL_PAL.ink, bias);
  if (size === 1 && look.general && !look.robe) r.ball(plus(knee, [1.2, 0.5]), 2.4, DUEL_PAL.trim);
  r.limb(
    plus(foot, [-1, 0]),
    2.8 * size,
    plus(foot, [6, 0.8]),
    2 * size,
    look.armor,
    DUEL_PAL.ink,
    bias,
  );
}

function drawBody(r: RigRaster, j: Joints, look: FighterLook): void {
  const { chest, pelvis } = j;
  const main = look.robe ? look.troop : look.armor;
  r.limb(plus(chest, [0, 4]), 8, plus(pelvis, [0, -3]), 5.6, main);
  const [px, py] = pelvis;
  const hem = look.robe ? FOOT_Y - 4 - py : 9;
  r.shape(
    [
      [px - 7, py - 3],
      [px + 7, py - 3],
      [px + (look.robe ? 11 : 8), py + hem],
      [px + 2, py + hem - 2],
      [px - 3, py + hem + (look.robe ? 0 : 2)],
      [px - (look.robe ? 12 : 8), py + hem - 1],
    ],
    look.robe ? look.troop : look.cloth,
    (x, y) => 0.62 + 0.3 * Math.sin(x * 1.1) - (y - py) * 0.018,
  );
  if (look.robe)
    r.limb(plus(chest, [3, 3]), 2.4, plus(pelvis, [4, hem - 6]), 2.2, look.cloth, null);
  r.limb([px - 6, py - 3], 1.5, [px + 6, py - 3], 1.5, DUEL_PAL.trim, null);
  r.ball([px + 2, py - 3], 2, DUEL_PAL.trim);
  if (look.general && !look.robe) {
    r.limb(plus(chest, [5, 5]), 0.9, [px + 5, py - 6], 0.8, DUEL_PAL.trim, null);
  }
}

function drawHead(r: RigRaster, j: Joints, look: FighterLook, wind: number): void {
  const [x, y] = j.head;
  const { hair, skin } = look;
  r.limb(plus(j.chest, [1, 0]), 3, [x, y + 3], 3, skin, DUEL_PAL.ink, -0.25);
  const drift = wind * 0.2;
  if (look.longHair)
    r.limb([x - 4, y], 4.8, [x - 9 - drift, y + 12 - drift], 2.2, hair, DUEL_PAL.ink, -0.05);
  else r.limb([x - 4, y - 1], 4.6, [x - 5, y + 4], 3, hair, DUEL_PAL.ink, -0.1);
  r.limb([x, y], 6.6, [x + 2, y + 3], 4.8, skin, DUEL_PAL.ink, 0.12);
  r.limb([x + 5.6, y + 1.4], 1, [x + 6.6, y + 2.2], 0.7, skin, null, 0.1);
  r.limb([x - 2.4, y - 2.6], 5.4, [x - 4.6, y + 2.4], 3.6, hair, null);
  r.limb([x - 2, y - 5], 3.2, [x + 4.2, y - 4], 1.8, hair, null, 0.08);
  const eye = look.horns ? DUEL_PAL.eyeDemon : DUEL_PAL.eyeHuman;
  r.dot(x + 3.4, y - 0.4, eye);
  r.dot(x + 4.4, y - 0.4, eye);
  r.dot(x + 3, y - 1.5, hair[0]!);
  r.dot(x + 4, y - 1.5, hair[0]!);
  r.dot(x + 4, y + 4.4, skin[1]!);
  r.dot(x + 5, y + 4.4, skin[1]!);
  if (look.robe) {
    // 두건: 얼굴만 남기고 머리를 덮는다.
    r.limb([x - 2.6, y - 3], 6.4, [x - 6, y + 5], 5, look.cloth, DUEL_PAL.ink, 0.05);
    r.limb([x - 1.6, y - 6.4], 3, [x + 4.4, y - 5], 1.6, look.cloth, null, 0.15);
  } else if (!look.general) {
    // 부대 대표는 투구를 쓴다. 장군은 얼굴이 보이게 벗는다.
    r.limb([x - 1.6, y - 3.4], 6.4, [x + 1, y - 3.6], 5.8, look.armor);
    r.limb([x - 6, y - 0.6], 1.1, [x + 6.6, y - 1.6], 1.1, DUEL_PAL.trim, null);
  } else {
    r.limb([x - 6, y - 3.4], 0.8, [x + 4.6, y - 2.8], 0.8, DUEL_PAL.trim, null);
  }
  if (look.horns) {
    r.limb([x + 1, y - 6], 2.2, [x - 1, y - 11], 1.7, DUEL_PAL.horn);
    r.limb([x - 1, y - 11], 1.6, [x + 2, y - 16], 0.6, DUEL_PAL.horn);
    r.limb([x - 5, y - 5], 2, [x - 9, y - 9], 1.5, DUEL_PAL.horn);
    r.limb([x - 9, y - 9], 1.4, [x - 8, y - 14], 0.5, DUEL_PAL.horn);
  }
}

function drawShield(r: RigRaster, at: Vec, look: FighterLook): void {
  const [x, y] = at;
  r.shape(
    [
      [x - 6, y - 10],
      [x + 6, y - 10],
      [x + 7, y + 2],
      [x + 3, y + 9],
      [x, y + 12],
      [x - 4, y + 8],
      [x - 7, y + 1],
    ],
    look.troop,
    (px, py) => 0.66 + (px - x) * 0.03 - (py - y) * 0.022,
  );
  r.limb([x, y - 8], 0.9, [x, y + 8], 0.9, DUEL_PAL.trim, null);
  r.limb([x - 5, y - 2], 0.9, [x + 5, y - 2], 0.9, DUEL_PAL.trim, null);
  r.limb([x - 6, y - 10], 0.7, [x + 6, y - 10], 0.7, look.armor, null, 0.2);
}

function drawWeapon(r: RigRaster, hand: Vec, deg: number, look: FighterLook, time: number): void {
  const [ux, uy] = dir(deg, 1);
  const at = (u: number, v = 0): Vec => [hand[0] + ux * u - uy * v, hand[1] + uy * u + ux * v];
  const len = look.weaponLen;
  const dark = look.horns;
  if (look.weapon === "staff") {
    r.limb(at(-16), 1.4, at(len - 6), 1.4, DUEL_PAL.wood);
    r.limb(at(len - 8, -3), 1.2, at(len - 1, -4), 0.8, DUEL_PAL.trim);
    r.limb(at(len - 8, 3), 1.2, at(len - 1, 4), 0.8, DUEL_PAL.trim);
    r.ball(at(len - 1), 3, ["#2c6a54", "#4fa88a", look.glow, "#ffffff"], DUEL_PAL.ink, 0.15);
    return;
  }
  let from = 3;
  let half = look.weapon === "blade" ? 2 : 2.7;
  if (look.weapon === "spear") {
    r.limb(at(-20), 1.3, at(len - 14), 1.3, DUEL_PAL.wood);
    from = len - 15;
    half = 2.8;
  } else {
    r.limb(at(-6), 1.4, at(0), 1.4, look.cloth);
    r.ball(at(-7), 1.7, DUEL_PAL.trim);
  }
  const ramp = dark ? DUEL_PAL.darkBlade : DUEL_PAL.brightBlade;
  const up = Math.sign(ux) || 1;
  const reach = len + 4;
  for (let y = Math.floor(hand[1] - reach); y <= hand[1] + reach; y++) {
    for (let x = Math.floor(hand[0] - reach); x <= hand[0] + reach; x++) {
      const dx = x - hand[0];
      const dy = y - hand[1];
      const u = dx * ux + dy * uy;
      const v = -dx * uy + dy * ux;
      if (u < from || u > len + 1) continue;
      const taper = Math.min(1, (len - u) / 7);
      const w = Math.max(0, half * taper * (dark ? 1 + 0.14 * Math.sin(u * 0.9) : 1));
      const m = Math.abs(v);
      if (m > w + 1) continue;
      if (m > w) r.set(x, y, DUEL_PAL.ink);
      else if (dark && m < 0.8 && u > from + 3 && u < len - 8) {
        r.set(x, y, Math.sin(u * 0.8 - time * 9) > -0.2 ? "#ff6a40" : "#b02430");
      } else r.tone(x, y, v * up < 0 ? (m > w - 1 ? 0.95 : 0.76) : 0.36, ramp);
    }
  }
  const guard = look.weapon === "spear" ? from : 3;
  r.limb(at(guard, -4.6), 1.3, at(guard, 4.6), 1.3, DUEL_PAL.trim);
}

export function drawFighter(r: RigRaster, p: Pose, look: FighterLook, l: RigLight): void {
  r.clear();
  const j = joints(p, look.weaponLen);
  const sleeve = look.robe ? look.troop : look.armor;
  if (look.general) drawCape(r, j, look, l);
  if (look.weapon === "blade") {
    // 궁대 대표는 활과 화살통을 등에 메고 단검으로 싸운다.
    const [x, y] = j.chest;
    r.limb([x - 6, y - 4], 2.4, [x - 9, y + 12], 2, DUEL_PAL.wood);
    for (const k of [0, 2, 4])
      r.limb([x - 6 + k, y - 6], 0.7, [x - 5 + k, y - 11], 0.7, look.troop);
  }
  drawLeg(r, plus(j.pelvis, [2, 0]), [FOOT_X + p.farFoot, FOOT_Y - 4], look, 0.9, -0.15);
  const farShoulder = plus(j.chest, [3, 2]);
  const free = plus(plus(farShoulder, dir(p.farUpper, UPPER)), dir(p.farFore, FORE - 2));
  // 창과 지팡이는 두 손으로 잡는다. 손이 닿지 않는 자세에서는 뒷손을 놓는다.
  const twoHanded = look.weapon === "spear" || look.weapon === "staff";
  const near =
    Math.hypot(j.hand[0] - farShoulder[0], j.hand[1] - farShoulder[1]) < UPPER + FORE - 1;
  const farHand = twoHanded && near ? j.hand : free;
  const farElbow = bend(farShoulder, farHand, UPPER, FORE, -1);
  r.limb(farShoulder, 3.4, farElbow, 2.8, sleeve, DUEL_PAL.ink, -0.16);
  r.limb(farElbow, 3, farHand, 2.5, sleeve, DUEL_PAL.ink, -0.12);
  drawLeg(
    r,
    plus(j.pelvis, [-2, 0]),
    [FOOT_X + p.nearFoot, FOOT_Y - 2 - p.nearLift],
    look,
    1,
    -0.02,
  );
  drawBody(r, j, look);
  drawHead(r, j, look, l.wind);
  if (look.shield) drawShield(r, plus(farHand, [2, 1]), look);
  drawWeapon(r, j.hand, p.weapon, look, l.time);
  r.limb(j.shoulder, 3.8, j.elbow, 3.1, sleeve);
  r.limb(j.elbow, 3.5, j.hand, 2.8, look.robe ? look.troop : look.armor);
  r.ball(j.hand, 2.5, look.skin);
  if (!look.robe) {
    r.limb(
      plus(j.shoulder, [-2, -1.6]),
      look.general ? 5.2 : 4.2,
      plus(j.shoulder, [1.6, 1]),
      look.general ? 5 : 4,
      look.armor,
      DUEL_PAL.ink,
      0.06,
    );
  }
  if (look.general) {
    r.limb(plus(j.shoulder, [-5, 3.4]), 0.9, plus(j.shoulder, [5, 4.4]), 0.9, DUEL_PAL.trim, null);
    if (look.horns && !look.robe) {
      r.limb(
        plus(j.shoulder, [-4, -5]),
        1.6,
        plus(j.shoulder, [-8, -11]),
        0.5,
        look.armor,
        DUEL_PAL.ink,
        0.2,
      );
      r.limb(
        plus(j.shoulder, [0, -6]),
        1.5,
        plus(j.shoulder, [-2, -12]),
        0.5,
        look.armor,
        DUEL_PAL.ink,
        0.2,
      );
    }
  }
  r.rim(-1, 0, l.back, l.backAmount);
  r.rim(0, -1, l.back, l.backAmount * 0.7);
  r.rim(1, 0, l.front, l.frontAmount);
  r.whiten(l.flash);
}
