import type { UnitSnapshot } from "@render/battle/timeline";
import { POSES, mixPose, type Pose, type PoseId } from "./pose";

/**
 * 결투 장면의 시간표(T94). 엔진이 낸 합의 수와 막대, 승패를 그대로 따르고 새로 정하는 것은 몸짓뿐이다.
 * 시간은 모두 ms이고 결투가 시작된 때가 0이다. 순수 함수라 같은 결투는 늘 같은 장면이다.
 */

export type DuelResult = "aWin" | "bWin" | "draw";
export interface DuelBars {
  aHp: number;
  bHp: number;
}
export interface DuelFacts {
  exchanges: readonly DuelBars[];
  result: DuelResult;
  rout: boolean;
  /** 어느 한쪽이라도 장군이 나선 결투. 맞붙기 전에 두 얼굴을 보인다. */
  general: boolean;
  /** 이 진영이 「기만」을 썼다(T126). 서 있는 것은 허상이고 상대는 허공을 벤다. */
  deceived?: "a" | "b";
}

export interface DuelTiming {
  /** 얼굴을 보이는 장면이 끝나는 때. 부대 대표끼리는 바로 싸운다. */
  open: number;
  /** 합마다 부딪히는 때. 마지막이 승패를 가르는 일격이다. */
  hits: number[];
  dur: number;
}

const FULL = { open: 800, first: 420, step: 620, last: 760, settle: 900 };
const BRIEF = { open: 120, first: 380, step: 450, last: 520, settle: 600 };

/** 「기만」은 한 번의 스침뿐이라, 허상이 흩어지고 까닭을 읽을 틈을 더 둔다. */
const DECEIVED_MS = 800;

export function duelTiming(exchanges: number, general: boolean, deceived = false): DuelTiming {
  const s = general ? FULL : BRIEF;
  const n = Math.max(1, exchanges);
  const hits = [s.open + (n === 1 ? s.last : s.first)];
  for (let i = 1; i < n; i++) hits.push(hits[i - 1]! + (i === n - 1 ? s.last : s.step));
  return { open: s.open, hits, dur: hits[n - 1]! + s.settle + (deceived ? DECEIVED_MS : 0) };
}

/** 결과를 적기 시작하는 때. 마지막 합보다 먼저 알리지 않는다. */
export function outcomeAt(timing: DuelTiming): number {
  return timing.hits.at(-1)! + 180;
}

/** 장군이나 용사(T118)가 한쪽이라도 나선 결투인가. */
export function isGeneralDuel(
  a: Pick<UnitSnapshot, "generalId" | "hero"> | undefined,
  b: Pick<UnitSnapshot, "generalId" | "hero"> | undefined,
): boolean {
  return [a, b].some((u) => u?.generalId !== undefined || u?.hero === true);
}

export type HitKind = "clash" | "a" | "b";
export interface DuelHit {
  at: number;
  /** 누가 더 크게 때렸나. 비슷하면 맞부딪힌다. */
  kind: HitKind;
  last: boolean;
}

/** 주고받은 피해가 이 비율보다 가까우면 서로 부딪힌 합으로 그린다. */
const CLASH_RATIO = 0.7;

export function duelHits(d: DuelFacts, full: number): DuelHit[] {
  const { hits } = duelTiming(d.exchanges.length, d.general);
  return d.exchanges.map((x, i) => {
    const before = d.exchanges[i - 1] ?? { aHp: full, bHp: full };
    const byA = before.bHp - x.bHp;
    const byB = before.aHp - x.aHp;
    const last = i === d.exchanges.length - 1;
    let kind: HitKind = byA > byB ? "a" : "b";
    if (Math.min(byA, byB) >= Math.max(byA, byB) * CLASH_RATIO) kind = "clash";
    // 마지막 합은 엔진의 승패를 따른다. 두 막대의 차가 뒤집혀 보이면 안 된다.
    if (last) kind = d.result === "aWin" ? "a" : d.result === "bWin" ? "b" : "clash";
    return { at: hits[i]!, kind, last };
  });
}

/** t에 보일 막대. 부딪히기 전에는 앞 합의 값이다. */
export function barsAt(d: DuelFacts, full: number, t: number): DuelBars & { shown: number } {
  const { hits } = duelTiming(d.exchanges.length, d.general);
  const shown = d.exchanges.filter((_, i) => t >= hits[i]!).length;
  return { ...(d.exchanges[shown - 1] ?? { aHp: full, bHp: full }), shown };
}

/** 한 사람의 몸짓. x는 자기 쪽에서 본 자리로, 0이 가운데이고 음수가 자기 쪽이다. */
interface Key {
  t: number;
  pose: PoseId;
  x: number;
}
export type Track = readonly Key[];

/** 두 사람이 마주 서는 자리. */
const BASE = -128;
const ENTER = -390;

type Role = "strike" | "struck" | "clash" | "phantom";

function role(kind: HitKind, side: "a" | "b"): Role {
  return kind === "clash" ? "clash" : kind === side ? "strike" : "struck";
}

export function duelTrack(d: DuelFacts, side: "a" | "b", full: number): Track {
  const timing = duelTiming(d.exchanges.length, d.general, d.deceived !== undefined);
  const hits = duelHits(d, full);
  const keys: Key[] = [];
  const add = (t: number, pose: PoseId, x: number) => {
    const prev = keys.at(-1);
    keys.push({ t: prev === undefined ? t : Math.max(t, prev.t + 1), pose, x });
  };
  add(0, "guard", d.general ? ENTER : BASE - 120);
  add(Math.max(0, timing.open - 20), "guard", d.general ? ENTER : BASE - 120);
  add(timing.open + 80, "dash", BASE - 90);
  hits.forEach((h, i) => {
    const r =
      d.deceived === undefined ? role(h.kind, side) : d.deceived === side ? "phantom" : "strike";
    if (h.last) {
      finish(add, h.at, r, d.rout, timing.dur);
      return;
    }
    // 때리는 동작을 번갈아 내려치기와 올려치기로 한다.
    const high = i % 2 === 0;
    if (r === "struck") {
      add(h.at - 140, "guard", BASE);
      add(h.at + 10, "guard", BASE);
      add(h.at + 80, "recoil", BASE - 76);
      add(h.at + 200, "recoil", BASE - 84);
    } else {
      add(h.at - 180, high ? "wind" : "upWind", BASE - 10);
      add(h.at - 70, high ? "wind" : "upWind", BASE);
      add(h.at, high ? "slash" : "upSlash", r === "clash" ? BASE + 8 : BASE + 44);
      add(h.at + 130, high ? "slash" : "upSlash", r === "clash" ? BASE : BASE + 44);
    }
    add(h.at + 270, "guard", BASE);
  });
  return keys;
}

function finish(
  add: (t: number, pose: PoseId, x: number) => void,
  at: number,
  r: Role,
  rout: boolean,
  end: number,
): void {
  if (r === "clash") {
    // 무승부: 날을 맞대고 버티다 함께 물러난다.
    add(at - 200, "wind", BASE - 20);
    add(at - 80, "wind", BASE - 10);
    add(at, "lock", BASE - 12);
    add(at + 330, "lock", BASE - 8);
    add(at + 430, "recoil", BASE - 110);
    add(at + 570, "tired", BASE - 120);
    add(end, "tired", BASE - 120);
    return;
  }
  if (r === "phantom") {
    // 베여도 물러나지 않는다. 사라지는 모습은 DuelPainter가 그린다.
    add(at - 200, "guard", BASE);
    add(end, "guard", BASE);
    return;
  }
  if (r === "strike") {
    if (rout) {
      // 압승: 힘을 모아 상대를 지나치며 벤다. 갈라지는 빛은 at에 터진다.
      add(at - 480, "charge", BASE - 40);
      add(at - 260, "charge", BASE - 60);
      add(at - 190, "through", 300);
      add(at + 160, "through", 312);
      add(at + 480, "stand", 312);
      add(end, "stand", 312);
    } else {
      add(at - 260, "wind", BASE - 30);
      add(at - 80, "wind", BASE - 20);
      add(at, "slash", BASE + 50);
      add(at + 260, "slash", BASE + 50);
      add(at + 520, "stand", BASE + 10);
      add(end, "stand", BASE + 10);
    }
    return;
  }
  add(at - 200, "guard", BASE);
  add(at + 10, "guard", BASE);
  add(at + 80, "recoil", rout ? BASE - 20 : BASE - 90);
  add(at + 260, "recoil", rout ? BASE - 26 : BASE - 100);
  // 결투로 죽지는 않는다. 압승이면 무릎을 꿇고, 아니면 숨을 몰아쉰다.
  add(at + 520, rout ? "kneel" : "tired", rout ? BASE - 26 : BASE - 100);
  add(end, rout ? "kneel" : "tired", rout ? BASE - 26 : BASE - 100);
}

const ease = (t: number) => t * t * (3 - 2 * t);

export function sampleTrack(track: Track, t: number): { pose: Pose; x: number } {
  let i = 0;
  while (i < track.length - 2 && track[i + 1]!.t <= t) i++;
  const a = track[i]!;
  const b = track[i + 1] ?? a;
  const span = b.t - a.t;
  const u = span <= 0 ? 1 : Math.min(1, Math.max(0, (t - a.t) / span));
  // 짧은 구간은 치고 나가는 동작이라 처음이 빠르다.
  const e = span < 130 ? 1 - (1 - u) ** 2 : ease(u);
  let pose = mixPose(POSES[a.pose], POSES[b.pose], e);
  if (a.pose === b.pose) {
    const breath = 0.5 + 0.5 * Math.sin(t * 0.005);
    pose = { ...pose, crouch: pose.crouch + breath * 1.3, weapon: pose.weapon + breath * 3 };
  }
  return { pose, x: a.x + (b.x - a.x) * e };
}

/** 맞는 순간 잠깐 멈춘 듯 보이게 시간을 늦춘다. 마지막 일격은 따로 멈춘다. */
export function hitStop(hits: readonly DuelHit[], t: number): number {
  for (const h of hits) {
    const from = h.at + 20;
    if (!h.last && t > from && t < from + 70) return from + (t - from) * 0.15;
  }
  return t;
}
