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
  UnitInput,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";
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
  seed: number;
  beginFromFormation: (args: {
    aField: FormationUnit[];
    bField: FormationUnit[];
    aReserves: FormationUnit[];
    bReserves: FormationUnit[];
    generals: GeneralSlot[];
  }) => void;
  setWatchMode: (mode: WatchMode) => void;
  setSpeed: (speed: PlaybackSpeed) => void;
  togglePause: () => void;
  queueSubstitution: (sub: Substitution) => void;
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
  seed: content.devPresets.battleSeed,

  beginFromFormation(args) {
    const input = buildInput(args);
    const seed = content.devPresets.battleSeed;
    const session = engineStart(input, content, createRng(seed));
    const units = snapshotUnits(session.units);

    if (get().watchMode === "result") {
      runToEnd(session, {});
      set({
        session,
        seed,
        displayUnits: snapshotUnits(session.units),
        timeline: null,
        scene: null,
        timeMs: 0,
        phase: "finished",
        pendingSubs: [],
        pendingMiddle: {},
        intervening: false,
      });
      return;
    }

    const timeline = buildRoundTimeline(0, eventsForRound(session, 0), units);
    set({
      session,
      seed,
      displayUnits: units,
      timeline,
      scene: "duels",
      timeMs: 0,
      phase: "playing",
      pendingSubs: [],
      pendingMiddle: {},
      intervening: false,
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
      set({ phase: "playing", intervening: false });
    }
  },
  openIntervene() {
    if (get().phase === "playing" || get().phase === "paused") {
      set({ phase: "intervening", intervening: true });
    }
  },
  closeIntervene() {
    if (get().intervening) {
      set({ phase: "paused", intervening: false });
    }
  },
  queueSubstitution(sub) {
    set((s) => ({
      pendingSubs: [...s.pendingSubs, sub],
      intervening: false,
      phase: "paused",
    }));
  },
  queueMiddle(cell, directive) {
    set((s) => ({
      pendingMiddle: { ...s.pendingMiddle, [cell]: directive },
      intervening: false,
      phase: "paused",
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
      const timeline = buildRoundTimeline(
        session.round,
        eventsForRound(session, session.round),
        before,
      );
      set({
        session,
        displayUnits: before,
        timeline,
        scene: "round",
        timeMs: 0,
        phase: isFinished(session) && timeline.durationMs === 0 ? "finished" : "playing",
        pendingSubs: [],
        pendingMiddle: {},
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
    const timeline = buildRoundTimeline(
      session.round,
      eventsForRound(session, session.round),
      before,
    );
    set({
      session,
      displayUnits: before,
      timeline,
      scene: "round",
      timeMs: 0,
      phase: "playing",
      pendingSubs: [],
      pendingMiddle: {},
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
    const pending = get().pendingSubs.filter((s) => s.side === side).length;
    return Math.max(0, content.balance.substitution.maxSubs - session.subsUsed[side] - pending);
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
    });
  },
}));
