import type { BattleEvent, BattleUnit, CellId, Phase, Side } from "@engine/battle/types";
import { MID_X, parseCell } from "@render/layout";
import { hitGroup, soundsForEvent, type SoundCue } from "./battleSounds";

/** Target length of one round scene at 1× (ms). */
export const ROUND_MS_MIN = 8000;
export const ROUND_MS_MAX = 10000;
export const ROUND_MS = 9000;

const PHASE_ORDER: readonly Phase[] = [
  "initiativeFire",
  "rangedFire",
  "frontClash",
  "middle",
  "morale",
];

/** Staggered phase windows — later phases start before earlier ones finish. */
const PHASE_START_MS: Record<Phase, number> = {
  initiativeFire: 200,
  rangedFire: 1600,
  frontClash: 3200,
  middle: 5200,
  morale: 7000,
};

const HIT_DUR = 420;
const PROJECTILE_ARC = 520;
const PROJECTILE_LINE = 280;
const HEAL_DUR = 480;
const LUNGE_DUR = 360;
const OUT_DUR = 700;
const SUB_DUR = 900;
const DUEL_EXCHANGE_MS = 380;
const DUEL_GAP_MS = 220;
const SCATTER_MAX = 600;

export type ProjectileStyle = "arc" | "line" | "bypass";

export type TimelineCue =
  | {
      kind: "duel";
      at: number;
      cell: CellId;
      a: string;
      b: string;
      exchanges: { aHp: number; bHp: number }[];
      result: "aWin" | "bWin" | "draw";
      rout: boolean;
      dur: number;
    }
  | {
      kind: "projectile";
      at: number;
      src: string;
      dst: string;
      style: ProjectileStyle;
      crit: boolean;
      dur: number;
    }
  | {
      kind: "lunge";
      at: number;
      unitId: string;
      towardCenter: boolean;
      diagonalLane: number;
      dur: number;
    }
  | { kind: "flash"; at: number; unitId: string }
  | {
      kind: "damageNum";
      at: number;
      unitId: string;
      amount: number;
      crit: boolean;
      covered: number;
    }
  | { kind: "healFx"; at: number; src: string; dst: string; dur: number }
  | { kind: "healNum"; at: number; unitId: string; amount: number }
  | { kind: "hp"; at: number; unitId: string; hp: number; maxHp: number }
  | { kind: "moraleBar"; at: number; unitId: string; morale: number }
  | { kind: "out"; at: number; unitId: string; dur: number }
  | { kind: "gate"; at: number; gateHp: number }
  | {
      kind: "sub";
      at: number;
      side: Side;
      outUnit?: string;
      inUnit: string;
      cell: CellId;
      dur: number;
    };

export interface HighlightSpan {
  start: number;
  end: number;
  reason: "duel" | "generalOut" | "frontCollapse" | "sub";
}

export interface BattleTimeline {
  durationMs: number;
  cues: TimelineCue[];
  highlightSpans: HighlightSpan[];
  /** 장면에 맞춘 효과음(T86). 승패 징글은 결과 창이 뜰 때 울리므로 들지 않는다. */
  sounds: SoundCue[];
}

export interface UnitSnapshot {
  id: string;
  side: Side;
  cell: CellId;
  troop: string;
  hp: number;
  maxHp: number;
  morale: number;
  alive: boolean;
  generalId?: string;
}

function hashScatter(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % (SCATTER_MAX + 1);
}

function unitMap(units: readonly UnitSnapshot[]): Map<string, UnitSnapshot> {
  return new Map(units.map((u) => [u.id, { ...u }]));
}

export function snapshotUnits(units: readonly BattleUnit[]): UnitSnapshot[] {
  return units.map((u) => ({
    id: u.id,
    side: u.side,
    cell: u.cell,
    troop: u.troop,
    hp: u.hp,
    maxHp: u.maxHp,
    morale: u.morale,
    alive: u.alive,
    generalId: u.generalId,
  }));
}

function isRangedPhase(phase: Phase): boolean {
  return phase === "initiativeFire" || phase === "rangedFire";
}

function projectileStyle(
  phase: Phase,
  bypass: boolean,
  src: UnitSnapshot | undefined,
): ProjectileStyle {
  if (phase === "middle") {
    return "line";
  }
  if (bypass) {
    return "bypass";
  }
  if (src?.troop === "cavalry") {
    return "line";
  }
  return "arc";
}

function diagonalLaneDelta(src: UnitSnapshot | undefined, dst: UnitSnapshot | undefined): number {
  if (src === undefined || dst === undefined) {
    return 0;
  }
  const sl = parseCell(src.cell).lane;
  const dl = parseCell(dst.cell).lane;
  return dl - sl;
}

/**
 * Build a deterministic playback timeline for one round's events
 * (or the pre-battle duel block when round === 0).
 */
export function buildRoundTimeline(
  round: number,
  events: readonly BattleEvent[],
  unitsAtStart: readonly UnitSnapshot[],
): BattleTimeline {
  const cues: TimelineCue[] = [];
  const highlightSpans: HighlightSpan[] = [];
  const sounds: SoundCue[] = [];
  const troopOf = new Map(unitsAtStart.map((u) => [u.id, u]));
  /** 이벤트의 소리를 시작과 맞는 순간에 놓는다. */
  const sound = (ev: BattleEvent, at: number, impact = at) => {
    const src = ev.t === "hit" ? troopOf.get(ev.src) : undefined;
    const group = ev.t === "hit" ? { group: hitGroup(src?.side, ev.phase) } : {};
    for (const s of soundsForEvent(ev, src)) {
      sounds.push({ at: s.when === "start" ? at : impact, id: s.id, ...group });
    }
  };
  const live = unitMap(unitsAtStart);

  const roundEvents = events.filter((e) => {
    if (e.t === "duel") {
      return round === 0;
    }
    if (e.t === "end") {
      return e.round === round;
    }
    return e.round === round;
  });

  // Pre-battle duels
  if (round === 0) {
    let t = 200;
    const duels = roundEvents.filter(
      (e): e is Extract<BattleEvent, { t: "duel" }> => e.t === "duel",
    );
    for (const duel of duels) {
      const dur = duel.exchanges.length * DUEL_EXCHANGE_MS + 400;
      cues.push({
        kind: "duel",
        at: t,
        cell: duel.cell,
        a: duel.a,
        b: duel.b,
        exchanges: duel.exchanges,
        result: duel.result,
        rout: duel.rout,
        dur,
      });
      highlightSpans.push({ start: t, end: t + dur, reason: "duel" });
      const [start, clash, end] = soundsForEvent(duel);
      const per = dur / Math.max(1, duel.exchanges.length);
      sounds.push({ at: t, id: start!.id });
      duel.exchanges.forEach((_, i) => sounds.push({ at: t + (i + 0.5) * per, id: clash!.id }));
      sounds.push({ at: t + dur - 1, id: end!.id });
      t += dur + DUEL_GAP_MS;
    }
    const durationMs = Math.max(1200, t + 200);
    cues.sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind));
    return { durationMs, cues, highlightSpans, sounds };
  }

  // Substitutions first (engine applies before phases)
  let subIndex = 0;
  for (const ev of roundEvents) {
    if (ev.t !== "sub") {
      continue;
    }
    const at = 40 + subIndex * 80;
    cues.push({
      kind: "sub",
      at,
      side: ev.side,
      outUnit: ev.outUnit,
      inUnit: ev.inUnit,
      cell: ev.cell,
      dur: SUB_DUR,
    });
    highlightSpans.push({ start: at, end: at + SUB_DUR, reason: "sub" });
    sound(ev, at);
    if (ev.outUnit !== undefined) {
      const out = live.get(ev.outUnit);
      if (out !== undefined) {
        out.alive = false;
      }
    }
    subIndex += 1;
  }

  // Group actionable events by phase for ordering
  type Timed = { ev: BattleEvent; at: number; idx: number };
  const timed: Timed[] = [];
  let idx = 0;
  for (const ev of roundEvents) {
    if (ev.t === "phase") sound(ev, 0);
    if (ev.t === "phase" || ev.t === "sub" || ev.t === "end" || ev.t === "duel") {
      continue;
    }
    let phase: Phase = "middle";
    if (ev.t === "hit") {
      phase = ev.phase;
    } else if (ev.t === "morale") {
      phase = "morale";
    } else if (ev.t === "heal") {
      phase = "middle";
    } else if (ev.t === "gate") {
      // 성문은 후열 사격이 깎는다.
      phase = "rangedFire";
    } else if (ev.t === "out") {
      // outs scheduled after last hit below
      idx += 1;
      continue;
    }
    const scatter = hashScatter(`${round}:${ev.t}:${idx}:${JSON.stringify(ev)}`);
    const base = PHASE_START_MS[phase];
    timed.push({ ev, at: base + scatter, idx });
    idx += 1;
  }

  // Visual order may scatter within a phase; HP/morale totals follow engine event order.
  const hpOrder = [...timed].sort((a, b) => a.idx - b.idx);
  const hpAtImpact = new Map<number, { id: string; hp: number; maxHp: number }>();
  const moraleAt = new Map<number, { id: string; morale: number }>();
  for (const { ev, idx } of hpOrder) {
    if (ev.t === "hit") {
      const dst = live.get(ev.dst);
      if (dst !== undefined) {
        dst.hp = Math.max(0, dst.hp - ev.amount);
        hpAtImpact.set(idx, { id: dst.id, hp: dst.hp, maxHp: dst.maxHp });
      }
    } else if (ev.t === "heal") {
      const dst = live.get(ev.dst);
      if (dst !== undefined) {
        dst.hp = Math.min(dst.maxHp, dst.hp + ev.amount);
        hpAtImpact.set(idx, { id: dst.id, hp: dst.hp, maxHp: dst.maxHp });
      }
    } else if (ev.t === "morale") {
      const u = live.get(ev.unit);
      if (u !== undefined) {
        u.morale = Math.max(0, u.morale + ev.delta);
        moraleAt.set(idx, { id: ev.unit, morale: u.morale });
      }
    }
  }

  timed.sort((a, b) => {
    const pa = phaseIndexOf(a.ev);
    const pb = phaseIndexOf(b.ev);
    if (pa !== pb) {
      return pa - pb;
    }
    return a.at - b.at || a.idx - b.idx;
  });

  let lastStrikeAt = 0;
  for (const { ev, at, idx } of timed) {
    if (ev.t === "hit") {
      const src = live.get(ev.src);
      const dst = live.get(ev.dst);
      if (isRangedPhase(ev.phase) || ev.phase === "middle") {
        const style = projectileStyle(ev.phase, ev.bypass, src);
        const dur = style === "line" ? PROJECTILE_LINE : PROJECTILE_ARC;
        cues.push({
          kind: "projectile",
          at,
          src: ev.src,
          dst: ev.dst,
          style,
          crit: ev.crit,
          dur,
        });
        const impact = at + dur;
        sound(ev, at, impact);
        cues.push({ kind: "flash", at: impact, unitId: ev.dst });
        cues.push({
          kind: "damageNum",
          at: impact,
          unitId: ev.dst,
          amount: ev.amount,
          crit: ev.crit,
          covered: ev.covered,
        });
        const hp = hpAtImpact.get(idx);
        if (hp !== undefined) {
          cues.push({ kind: "hp", at: impact, unitId: hp.id, hp: hp.hp, maxHp: hp.maxHp });
        }
        lastStrikeAt = Math.max(lastStrikeAt, impact);
        void dst;
      } else {
        const diag = diagonalLaneDelta(src, dst);
        cues.push({
          kind: "lunge",
          at,
          unitId: ev.src,
          towardCenter: true,
          diagonalLane: src?.troop === "cavalry" ? diag : 0,
          dur: LUNGE_DUR,
        });
        if (dst !== undefined) {
          cues.push({
            kind: "lunge",
            at: at + 40,
            unitId: ev.dst,
            towardCenter: true,
            diagonalLane: 0,
            dur: LUNGE_DUR,
          });
        }
        const impact = at + HIT_DUR;
        sound(ev, at, impact);
        cues.push({ kind: "flash", at: impact, unitId: ev.dst });
        cues.push({
          kind: "damageNum",
          at: impact,
          unitId: ev.dst,
          amount: ev.amount,
          crit: ev.crit,
          covered: ev.covered,
        });
        const hp = hpAtImpact.get(idx);
        if (hp !== undefined) {
          cues.push({ kind: "hp", at: impact, unitId: hp.id, hp: hp.hp, maxHp: hp.maxHp });
        }
        lastStrikeAt = Math.max(lastStrikeAt, impact);
      }
    } else if (ev.t === "heal") {
      sound(ev, at);
      cues.push({ kind: "healFx", at, src: ev.src, dst: ev.dst, dur: HEAL_DUR });
      cues.push({ kind: "healNum", at: at + 80, unitId: ev.dst, amount: ev.amount });
      const hp = hpAtImpact.get(idx);
      if (hp !== undefined) {
        cues.push({ kind: "hp", at: at + 80, unitId: hp.id, hp: hp.hp, maxHp: hp.maxHp });
      }
      lastStrikeAt = Math.max(lastStrikeAt, at + HEAL_DUR);
    } else if (ev.t === "morale") {
      sound(ev, at);
      const m = moraleAt.get(idx);
      if (m !== undefined) {
        cues.push({ kind: "moraleBar", at, unitId: m.id, morale: m.morale });
      }
      lastStrikeAt = Math.max(lastStrikeAt, at + 120);
    } else if (ev.t === "gate") {
      cues.push({ kind: "gate", at: at + PROJECTILE_ARC, gateHp: ev.gateHp });
    }
  }

  // Outs after the last strike
  const outs = roundEvents.filter((e): e is Extract<BattleEvent, { t: "out" }> => e.t === "out");
  let outAt = Math.max(lastStrikeAt + 200, PHASE_START_MS.morale + 400);
  const frontAliveBefore = countFrontAlive(unitsAtStart);
  for (const ev of outs) {
    const u = live.get(ev.unit);
    sound(ev, outAt);
    cues.push({ kind: "out", at: outAt, unitId: ev.unit, dur: OUT_DUR });
    if (u?.generalId !== undefined) {
      highlightSpans.push({ start: outAt, end: outAt + OUT_DUR, reason: "generalOut" });
    }
    if (u !== undefined) {
      u.alive = false;
    }
    outAt += 120;
  }
  const frontAliveAfter = countFrontAlive([...live.values()]);
  if (frontCollapsed(frontAliveBefore, frontAliveAfter)) {
    const start = Math.max(0, outAt - OUT_DUR - 200);
    highlightSpans.push({ start, end: outAt + OUT_DUR, reason: "frontCollapse" });
  }

  let durationMs = cues.reduce((m, c) => {
    const end = "dur" in c ? c.at + c.dur : c.at + 200;
    return Math.max(m, end);
  }, 0);
  durationMs = Math.max(ROUND_MS_MIN, Math.min(ROUND_MS_MAX, Math.max(durationMs + 400, ROUND_MS)));

  cues.sort((a, b) => a.at - b.at || a.kind.localeCompare(b.kind));
  sounds.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  return { durationMs, cues, highlightSpans, sounds };
}

function phaseIndexOf(ev: BattleEvent): number {
  if (ev.t === "hit") {
    return PHASE_ORDER.indexOf(ev.phase);
  }
  if (ev.t === "heal") {
    return PHASE_ORDER.indexOf("middle");
  }
  if (ev.t === "morale") {
    return PHASE_ORDER.indexOf("morale");
  }
  return 99;
}

function countFrontAlive(units: readonly UnitSnapshot[]): Record<Side, number> {
  const out: Record<Side, number> = { a: 0, b: 0 };
  for (const u of units) {
    if (u.alive && parseCell(u.cell).row === "F") {
      out[u.side] += 1;
    }
  }
  return out;
}

function frontCollapsed(before: Record<Side, number>, after: Record<Side, number>): boolean {
  for (const side of ["a", "b"] as const) {
    if (before[side] > 0 && after[side] === 0) {
      return true;
    }
  }
  return false;
}

/**
 * 장면이 timeMs까지 흘렀을 때의 부대(T90 전황판). 엔진은 장면을 틀기 전에 라운드를 끝까지 계산하므로,
 * 세션을 읽으면 아직 보이지 않은 결과가 새어 나간다.
 */
export function unitsAt(
  units: readonly UnitSnapshot[],
  timeline: BattleTimeline | null,
  timeMs: number,
): UnitSnapshot[] {
  const live = unitMap(units);
  for (const c of timeline?.cues ?? []) {
    const shown = c.at <= timeMs;
    if (c.kind === "sub") {
      const into = live.get(c.inUnit);
      if (into !== undefined && !shown) into.alive = false;
      const out = c.outUnit === undefined ? undefined : live.get(c.outUnit);
      if (out !== undefined && shown) out.alive = false;
    } else if (shown && c.kind === "hp") {
      const u = live.get(c.unitId);
      if (u !== undefined) u.hp = c.hp;
    } else if (shown && c.kind === "out") {
      const u = live.get(c.unitId);
      if (u !== undefined) u.alive = false;
    }
  }
  return [...live.values()];
}

/** 장면이 timeMs까지 흘렀을 때의 성문. 사격이 흩어져 닿으므로 지난 값 가운데 가장 낮은 것이다. */
export function gateAt(
  gateHp: number | undefined,
  timeline: BattleTimeline | null,
  timeMs: number,
): number | undefined {
  if (gateHp === undefined) return undefined;
  let hp = gateHp;
  for (const c of timeline?.cues ?? []) {
    if (c.kind === "gate" && c.at <= timeMs) hp = Math.min(hp, c.gateHp);
  }
  return Math.max(0, hp);
}

/** Effective playback rate at time `t` for highlight mode (1 or 8). */
export function highlightRateAt(t: number, spans: readonly HighlightSpan[]): number {
  for (const s of spans) {
    if (t >= s.start && t < s.end) {
      return 1;
    }
  }
  return 8;
}

/** Mid-field X for duel staging on a lane. */
export function duelStageX(): number {
  return MID_X;
}
