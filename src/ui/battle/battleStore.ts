import { create } from "zustand";
import { loadContent } from "@content/load";
import { isFinished, startBattle as engineStart, stepRound } from "@engine/battle/simulate";
import type {
  BattleInput,
  BattleResult,
  BattleSession,
  CellId,
  MiddleDirective,
  RoundOrders,
  Side,
  Substitution,
  SubstitutionFailure,
  UnitInput,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";
import type { Content } from "@content/schema";
import {
  buildRoundTimeline,
  snapshotUnits,
  type BattleTimeline,
  type UnitSnapshot,
} from "@render/battle/timeline";
import type { FormationUnit, GeneralSlot } from "@ui/formation/store";

export type WatchMode = "full" | "highlight" | "result";
export type PlaybackSpeed = 1 | 2 | 4;
export type BattlePhase = "idle" | "playing" | "paused" | "intervening" | "finished";
type SceneKind = "duels" | "round";

/** Canvas pick for a pending substitution (exactly one of out / empty). */
export interface SubTarget {
  side: Side;
  cell: CellId;
  outUnitId?: string;
  emptyCell?: CellId;
}

interface BattleState {
  phase: BattlePhase;
  session: BattleSession | null;
  displayUnits: UnitSnapshot[];
  timeline: BattleTimeline | null;
  scene: SceneKind | null;
  timeMs: number;
  watchMode: WatchMode;
  speed: PlaybackSpeed;
  pendingSubs: Substitution[];
  pendingMiddle: Partial<Record<CellId, MiddleDirective>>;
  intervening: boolean;
  subTarget: SubTarget | null;
  lastSubFailures: SubstitutionFailure[];
  seed: number;
  beginFromFormation: (args: {
    aField: FormationUnit[];
    bField: FormationUnit[];
    aReserves: FormationUnit[];
    bReserves: FormationUnit[];
    generals: GeneralSlot[];
  }) => void;
  /** 실험실처럼 군대·시드·콘텐츠를 직접 넘겨 한 전투를 연다. */
  beginFromInput: (args: { input: BattleInput; seed: number; content: Content }) => void;
  /** 이미 연 세션을 재생한다(2단계 원정: startExpeditionBattle이 연다). */
  beginFromSession: (session: BattleSession) => void;
  setWatchMode: (mode: WatchMode) => void;
  setSpeed: (speed: PlaybackSpeed) => void;
  togglePause: () => void;
  selectSubTarget: (side: Side, cell: CellId) => void;
  clearSubTarget: () => void;
  queueReserveIn: (inReserveId: string) => void;
  queueMiddle: (cell: CellId, directive: MiddleDirective) => void;
  openIntervene: () => void;
  closeIntervene: () => void;
  tick: (deltaMs: number) => boolean;
  onSceneEnded: () => void;
  result: () => BattleResult | undefined;
  subsRemaining: (side: Side) => number;
  reset: () => void;
}

const content = loadContent();

function toUnitInput(u: FormationUnit, generals: GeneralSlot[]): UnitInput | null {
  if (u.cell === null) {
    return null;
  }
  const g = generals.find((x) => x.id === u.generalId);
  return {
    id: u.id,
    troop: u.troop,
    cell: u.cell,
    ability: u.ability,
    cohesion: u.cohesion,
    general: g === undefined ? undefined : { id: g.id, ability: g.ability },
  };
}

function toReserveInput(u: FormationUnit, generals: GeneralSlot[]): UnitInput {
  const g = generals.find((x) => x.id === u.generalId);
  return {
    id: u.id,
    troop: u.troop,
    cell: "F1",
    ability: u.ability,
    cohesion: u.cohesion,
    general: g === undefined ? undefined : { id: g.id, ability: g.ability },
  };
}

function buildInput(args: {
  aField: FormationUnit[];
  bField: FormationUnit[];
  aReserves: FormationUnit[];
  bReserves: FormationUnit[];
  generals: GeneralSlot[];
}): BattleInput {
  const mapField = (list: FormationUnit[]) =>
    list.map((u) => toUnitInput(u, args.generals)).filter((u): u is UnitInput => u !== null);
  return {
    a: {
      units: mapField(args.aField),
      reserves: args.aReserves.map((u) => toReserveInput(u, args.generals)),
    },
    b: {
      units: mapField(args.bField),
      reserves: args.bReserves.map((u) => toReserveInput(u, args.generals)),
    },
    recordEvents: true,
  };
}

function eventsForRound(session: BattleSession, round: number) {
  return session.events.filter((e) => {
    if (e.t === "duel") {
      return round === 0;
    }
    return e.round === round;
  });
}

function drainOrders(state: BattleState): RoundOrders {
  return {
    substitutions: state.pendingSubs.length > 0 ? [...state.pendingSubs] : undefined,
    middleDirectives:
      Object.keys(state.pendingMiddle).length > 0 ? { ...state.pendingMiddle } : undefined,
  };
}

function highlightRate(t: number, timeline: BattleTimeline): number {
  for (const s of timeline.highlightSpans) {
    if (t >= s.start && t < s.end) {
      return 1;
    }
  }
  return 8;
}

/**
 * 이번 라운드에 교체로 들어온 부대를 표시 스냅숏에 더한다.
 * 들어온 부대는 stepRound 전에는 예비대라 before에 없으므로, 입장 시점 값은 sub 이벤트에서 읽는다.
 */
export function withIncomingSubs(
  before: UnitSnapshot[],
  session: BattleSession,
  round: number,
): UnitSnapshot[] {
  const out = [...before];
  for (const e of session.events) {
    if (e.t !== "sub" || e.round !== round) {
      continue;
    }
    if (out.some((u) => u.id === e.inUnit)) {
      continue;
    }
    const unit = session.units.find((u) => u.id === e.inUnit);
    if (unit === undefined) {
      continue;
    }
    out.push({
      id: unit.id,
      side: e.side,
      cell: e.cell,
      troop: unit.troop,
      hp: e.hp,
      maxHp: e.maxHp,
      morale: e.morale,
      alive: true,
      generalId: unit.generalId,
    });
  }
  return out;
}

function runToEnd(session: BattleSession, orders: RoundOrders): void {
  while (!isFinished(session)) {
    stepRound(session, orders);
    orders = {};
  }
}

export const useBattleStore = create<BattleState>((set, get) => ({
  phase: "idle",
  session: null,
  displayUnits: [],
  timeline: null,
  scene: null,
  timeMs: 0,
  watchMode: "full",
  speed: 1,
  pendingSubs: [],
  pendingMiddle: {},
  intervening: false,
  subTarget: null,
  lastSubFailures: [],
  seed: content.devPresets.battleSeed,

  beginFromFormation(args) {
    get().beginFromInput({
      input: buildInput(args),
      seed: content.devPresets.battleSeed,
      content,
    });
  },

  beginFromInput({ input, seed, content: battleContent }) {
    set({ seed });
    get().beginFromSession(engineStart(input, battleContent, createRng(seed)));
  },

  beginFromSession(session) {
    const units = snapshotUnits(session.units);

    if (get().watchMode === "result") {
      runToEnd(session, {});
      set({
        session,
        displayUnits: snapshotUnits(session.units),
        timeline: null,
        scene: null,
        timeMs: 0,
        phase: "finished",
        pendingSubs: [],
        pendingMiddle: {},
        intervening: false,
        subTarget: null,
        lastSubFailures: [],
      });
      return;
    }

    const timeline = buildRoundTimeline(0, eventsForRound(session, 0), units);
    set({
      session,
      displayUnits: units,
      timeline,
      scene: "duels",
      timeMs: 0,
      phase: "playing",
      pendingSubs: [],
      pendingMiddle: {},
      intervening: false,
      subTarget: null,
      lastSubFailures: [],
    });
  },

  setWatchMode(mode) {
    set({ watchMode: mode });
  },
  setSpeed(speed) {
    set({ speed });
  },
  togglePause() {
    const { phase } = get();
    if (phase === "playing") {
      set({ phase: "paused" });
    } else if (phase === "paused" || phase === "intervening") {
      set({ phase: "playing", intervening: false, subTarget: null });
    }
  },
  openIntervene() {
    if (get().phase === "playing" || get().phase === "paused") {
      set({ phase: "intervening", intervening: true, subTarget: null });
    }
  },
  closeIntervene() {
    if (get().intervening) {
      set({ phase: "paused", intervening: false, subTarget: null });
    }
  },
  selectSubTarget(side, cell) {
    if (!get().intervening || side !== "a") {
      return;
    }
    const session = get().session;
    if (session === null) {
      return;
    }
    const living = session.units.find((u) => u.side === side && u.cell === cell && u.alive);
    if (living !== undefined) {
      set({
        subTarget: { side, cell, outUnitId: living.id },
      });
      return;
    }
    const occupied = session.units.some((u) => u.side === side && u.cell === cell && u.alive);
    if (occupied) {
      return;
    }
    // Fallen unit still listed on the cell must not become outUnitId.
    set({
      subTarget: { side, cell, emptyCell: cell },
    });
  },
  clearSubTarget() {
    set({ subTarget: null });
  },
  queueReserveIn(inReserveId) {
    const state = get();
    const target = state.subTarget;
    if (target === null || state.session === null) {
      return;
    }
    if (!state.session.reserves[target.side].some((r) => r.id === inReserveId)) {
      return;
    }
    if (state.pendingSubs.some((s) => s.inReserveId === inReserveId)) {
      return;
    }
    // 같은 칸을 겨냥한 예약은 새 것으로 바꾼다.
    const others = state.pendingSubs.filter(
      (s) =>
        !(
          s.side === target.side &&
          ((target.outUnitId !== undefined && s.outUnitId === target.outUnitId) ||
            (target.emptyCell !== undefined && s.emptyCell === target.emptyCell))
        ),
    );
    const max = state.session.content.balance.substitution.maxSubs;
    const pendingForSide = others.filter((s) => s.side === target.side).length;
    // Cap the queue by applied + already-queued; display remaining uses applied only.
    if (state.session.subsUsed[target.side] + pendingForSide >= max) {
      return;
    }
    const sub: Substitution = {
      side: target.side,
      inReserveId,
      ...(target.outUnitId !== undefined
        ? { outUnitId: target.outUnitId }
        : { emptyCell: target.emptyCell }),
    };
    set({
      pendingSubs: [...others, sub],
      intervening: false,
      phase: "paused",
      subTarget: null,
    });
  },
  queueMiddle(cell, directive) {
    set((s) => ({
      pendingMiddle: { ...s.pendingMiddle, [cell]: directive },
      intervening: false,
      phase: "paused",
      subTarget: null,
    }));
  },

  tick(deltaMs) {
    const state = get();
    if (state.phase !== "playing" || state.timeline === null) {
      return false;
    }
    let rate = state.speed;
    if (state.watchMode === "highlight") {
      rate *= highlightRate(state.timeMs, state.timeline);
    }
    const next = state.timeMs + deltaMs * rate;
    set({ timeMs: next });
    return next >= state.timeline.durationMs;
  },

  onSceneEnded() {
    const state = get();
    const session = state.session;
    if (session === null) {
      return;
    }

    // Snap bars to session after the scene (matches 4× end-state requirement).
    set({ displayUnits: snapshotUnits(session.units) });

    if (state.scene === "duels") {
      const before = snapshotUnits(session.units);
      const orders = drainOrders(state);
      stepRound(session, orders);
      const shown = withIncomingSubs(before, session, session.round);
      const timeline = buildRoundTimeline(
        session.round,
        eventsForRound(session, session.round),
        shown,
      );
      set({
        session,
        displayUnits: shown,
        timeline,
        scene: "round",
        timeMs: 0,
        phase: isFinished(session) && timeline.durationMs === 0 ? "finished" : "playing",
        pendingSubs: [],
        pendingMiddle: {},
        lastSubFailures: [...session.lastSubstitutionFailures],
      });
      if (isFinished(session)) {
        // Still show the last round scene; finish after it via next onSceneEnded.
        set({ phase: "playing" });
      }
      return;
    }

    // Finished playing a combat round scene
    if (isFinished(session)) {
      set({
        phase: "finished",
        timeline: null,
        scene: null,
        displayUnits: snapshotUnits(session.units),
      });
      return;
    }

    const before = snapshotUnits(session.units);
    const orders = drainOrders(state);
    stepRound(session, orders);
    const shown = withIncomingSubs(before, session, session.round);
    const timeline = buildRoundTimeline(
      session.round,
      eventsForRound(session, session.round),
      shown,
    );
    set({
      session,
      displayUnits: shown,
      timeline,
      scene: "round",
      timeMs: 0,
      phase: "playing",
      pendingSubs: [],
      pendingMiddle: {},
      lastSubFailures: [...session.lastSubstitutionFailures],
    });
  },

  result() {
    return get().session?.result;
  },

  subsRemaining(side) {
    const session = get().session;
    if (session === null) {
      return content.balance.substitution.maxSubs;
    }
    // Only count substitutions the engine actually applied.
    return Math.max(0, session.content.balance.substitution.maxSubs - session.subsUsed[side]);
  },

  reset() {
    set({
      phase: "idle",
      session: null,
      displayUnits: [],
      timeline: null,
      scene: null,
      timeMs: 0,
      pendingSubs: [],
      pendingMiddle: {},
      intervening: false,
      subTarget: null,
      lastSubFailures: [],
    });
  },
}));
