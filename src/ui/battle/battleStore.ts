import { useSettings } from "@ui/theme/settings";
import { create } from "zustand";
import { loadContent } from "@content/load";
import { isFinished, startBattle as engineStart, stepRound } from "@engine/battle/simulate";
import type {
  BattleEvent,
  BattleInput,
  BattleResult,
  BattleSession,
  CellId,
  MiddleDirective,
  PowerFailure,
  PowerId,
  PowerOrder,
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
  duelSkipTo,
  snapshotUnits,
  unitsAt,
  type BattleTimeline,
  type UnitSnapshot,
} from "@render/battle/timeline";
import { parseCell } from "@render/layout";
import type { FormationUnit, GeneralSlot } from "@ui/formation/store";
import { battleReview, type ReviewNote } from "./battleReview";
import {
  aimsAlly,
  needsLane,
  powerOptions,
  powerTargets,
  type PowerAim,
  type PowerPick,
} from "./powerMenu";

export type WatchMode = "full" | "highlight" | "result";
export type PlaybackSpeed = 1 | 2 | 4;
/** 다음에 누르면 될 배속(T162): 1× → 2× → 4× → 1×. */
export function nextSpeed(speed: PlaybackSpeed): PlaybackSpeed {
  return speed === 1 ? 2 : speed === 2 ? 4 : 1;
}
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
  /**
   * 플레이어가 선 엔진 진영. 공성(3단계 T31)은 수비가 a라서 플레이어가 b다.
   * b면 화면만 좌우를 뒤집어 플레이어를 늘 왼쪽(아군)에 보인다. displayUnits·timeline·subTarget은 화면 진영이다.
   */
  playerSide: Side;
  displayUnits: UnitSnapshot[];
  /** 지금 장면이 시작될 때의 성문. 세션의 값은 이미 라운드 끝이라 화면이 그대로 쓰지 않는다. */
  gateHp: number | undefined;
  timeline: BattleTimeline | null;
  scene: SceneKind | null;
  timeMs: number;
  /** 결투를 건너뛴 횟수. 바뀐 순간에는 건너뛴 사이의 소리를 울리지 않는다. */
  skips: number;
  /** 「결과만」은 한 전투에만 쓴다(T162). 싸우는 중에 누르면 이 값은 그대로고, 미리 골랐으면 reset이 되돌린다. */
  watchMode: WatchMode;
  /** 바로 앞 전투의 「확인할 곳」(T157). 같은 말을 되풀이하지 않으려고 둔다. 세이브에 넣지 않는다. */
  lastNotes: ReviewNote[];
  speed: PlaybackSpeed;
  pendingSubs: Substitution[];
  pendingMiddle: Partial<Record<CellId, MiddleDirective>>;
  intervening: boolean;
  subTarget: SubTarget | null;
  lastSubFailures: SubstitutionFailure[];
  /** 다음 라운드에 쓸 권능(T122). 엔진 진영이다. */
  pendingPowers: PowerOrder[];
  /** 권능 창이 열려 있는가. */
  powerOpen: boolean;
  /** 권능 창에서 고르는 중인 것. */
  powerPick: PowerPick | null;
  lastPowerFailures: PowerFailure[];
  /** 거절한 참모 제안(T93). 쓰러진 부대의 id. 전투마다 비운다. */
  dismissedAdvice: string[];
  /** 제안 때문에 마지막으로 멈춘 제안의 id. 같은 제안으로 두 번 멈추지 않는다. */
  pausedFor: string | null;
  /** 지시나 권능 창을 열기 전의 흐름(T151). 아무것도 고르지 않고 닫으면 이대로 돌아간다. */
  before: { phase: BattlePhase; advicePaused: boolean } | null;
  /** 지금의 일시정지가 제안 때문인가. 그렇다면 답하면 다시 흐른다. */
  advicePaused: boolean;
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
  /** 이미 연 세션을 재생한다(2단계 원정: startExpeditionBattle이 연다). 공성이면 playerSide가 b다. */
  beginFromSession: (session: BattleSession, playerSide?: Side) => void;
  setWatchMode: (mode: WatchMode) => void;
  setSpeed: (speed: PlaybackSpeed) => void;
  togglePause: () => void;
  /** 지금 결투의 끝으로, all이면 남은 결투를 모두 넘긴다. 결과는 엔진이 이미 정했다. */
  skipDuel: (all: boolean) => void;
  selectSubTarget: (side: Side, cell: CellId) => void;
  clearSubTarget: () => void;
  queueReserveIn: (inReserveId: string) => void;
  /** 참모의 제안을 받아들인다. 플레이어가 그 칸과 예비대를 직접 고른 교체와 같다. */
  acceptAdvice: (cell: CellId, inReserveId: string) => void;
  dismissAdvice: (fallenId: string) => void;
  /** 설정이 켜져 있을 때 새 제안에서 전투를 멈춘다. */
  pauseForAdvice: (fallenId: string) => void;
  queueMiddle: (cell: CellId, directive: MiddleDirective) => void;
  openIntervene: () => void;
  closeIntervene: () => void;
  openPowers: () => void;
  closePowers: () => void;
  pickPower: (power: PowerId) => void;
  aimPower: (aim: PowerAim) => void;
  /** 전장의 칸으로 겨눈다(화면 진영). 쓸 수 없는 칸이면 그대로다. */
  aimPowerAt: (side: Side, cell: CellId) => void;
  /** 고른 권능을 다음 라운드에 쓰기로 한다. */
  queuePower: () => void;
  cancelPower: (power: PowerId) => void;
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

function flipSide(side: Side): Side {
  return side === "a" ? "b" : "a";
}

/** 화면 진영으로 바꾼 부대 스냅숏. mirror면 a와 b를 바꾼다. */
function viewUnits(units: UnitSnapshot[], mirror: boolean): UnitSnapshot[] {
  return mirror ? units.map((u) => ({ ...u, side: flipSide(u.side) })) : units;
}

/** 화면 진영으로 바꾼 이벤트. 부대 id로만 가리키는 이벤트는 그대로다. */
function viewEvents(events: BattleEvent[], mirror: boolean): BattleEvent[] {
  if (!mirror) return events;
  return events.map((e): BattleEvent => {
    switch (e.t) {
      case "duel":
        return {
          ...e,
          a: e.b,
          b: e.a,
          exchanges: e.exchanges.map((x) => ({ aHp: x.bHp, bHp: x.aHp })),
          result: e.result === "aWin" ? "bWin" : e.result === "bWin" ? "aWin" : "draw",
          ...(e.deceived === undefined ? {} : { deceived: flipSide(e.deceived) }),
        };
      case "sub":
      case "power":
        return { ...e, side: flipSide(e.side) };
      case "end":
        return { ...e, winner: flipSide(e.winner) };
      default:
        return e;
    }
  });
}

function eventsForRound(session: BattleSession, round: number) {
  return session.events.filter((e) => {
    if (e.t === "duel") {
      return round === 0;
    }
    return e.round === round;
  });
}

/** 교체를 예약에 더한 목록. 예비대가 없거나 교체를 다 썼으면 undefined. */
function withSub(
  session: BattleSession,
  pending: Substitution[],
  target: SubTarget,
  inReserveId: string,
): Substitution[] | undefined {
  if (!session.reserves[target.side].some((r) => r.id === inReserveId)) {
    return undefined;
  }
  if (pending.some((s) => s.inReserveId === inReserveId)) {
    return undefined;
  }
  // 같은 칸을 겨냥한 예약은 새 것으로 바꾼다.
  const others = pending.filter(
    (s) =>
      !(
        s.side === target.side &&
        ((target.outUnitId !== undefined && s.outUnitId === target.outUnitId) ||
          (target.emptyCell !== undefined && s.emptyCell === target.emptyCell))
      ),
  );
  const max = session.content.balance.substitution.maxSubs;
  const pendingForSide = others.filter((s) => s.side === target.side).length;
  // Cap the queue by applied + already-queued; display remaining uses applied only.
  if (session.subsUsed[target.side] + pendingForSide >= max) {
    return undefined;
  }
  const sub: Substitution = {
    side: target.side,
    inReserveId,
    ...(target.outUnitId !== undefined
      ? { outUnitId: target.outUnitId }
      : { emptyCell: target.emptyCell }),
  };
  return [...others, sub];
}

/** 제안에 답한 뒤의 흐름. 제안 때문에 멈췄으면 다시 흐르고, 플레이어가 멈춘 것은 그대로 둔다. */
function afterAdvice(state: BattleState): Pick<BattleState, "phase" | "advicePaused"> {
  return {
    phase: state.advicePaused && state.phase === "paused" ? "playing" : state.phase,
    advicePaused: false,
  };
}

function drainOrders(state: BattleState): RoundOrders {
  return {
    substitutions: state.pendingSubs.length > 0 ? [...state.pendingSubs] : undefined,
    middleDirectives:
      Object.keys(state.pendingMiddle).length > 0 ? { ...state.pendingMiddle } : undefined,
    powers: state.pendingPowers.length > 0 ? [...state.pendingPowers] : undefined,
  };
}

/** 권능의 예약과 창을 비운다. */
const NO_POWERS = {
  pendingPowers: [],
  powerOpen: false,
  powerPick: null,
} satisfies Partial<BattleState>;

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

/** 창을 처음 열 때의 흐름을 적어 둔다. 창에서 창으로 넘어갈 때는 처음 것을 지킨다. */
function heldFlow(s: BattleState): Pick<BattleState, "before"> {
  if (s.phase === "intervening") return { before: s.before };
  return { before: { phase: s.phase, advicePaused: s.advicePaused } };
}

function flowBefore(s: BattleState): Pick<BattleState, "phase" | "advicePaused" | "before"> {
  return { ...(s.before ?? { phase: "paused", advicePaused: false }), before: null };
}

function runToEnd(session: BattleSession, orders: RoundOrders): void {
  while (!isFinished(session)) {
    stepRound(session, orders);
    orders = {};
  }
}

/** 남은 라운드를 모두 치르고 결과 화면으로 간다. */
function finishNow(
  session: BattleSession,
  orders: RoundOrders,
  mirror: boolean,
): Partial<BattleState> {
  runToEnd(session, orders);
  return {
    session,
    displayUnits: viewUnits(snapshotUnits(session.units), mirror),
    gateHp: session.siege?.gateHp,
    timeline: null,
    scene: null,
    timeMs: 0,
    phase: "finished",
    pendingSubs: [],
    pendingMiddle: {},
    ...NO_POWERS,
    intervening: false,
    subTarget: null,
    dismissedAdvice: [],
    pausedFor: null,
    before: null,
    advicePaused: false,
  };
}

export const useBattleStore = create<BattleState>((set, get) => ({
  phase: "idle",
  session: null,
  playerSide: "a",
  displayUnits: [],
  gateHp: undefined,
  timeline: null,
  scene: null,
  timeMs: 0,
  skips: 0,
  watchMode: useSettings.getState().battleWatch,
  lastNotes: [],
  speed: useSettings.getState().battleSpeed,
  pendingSubs: [],
  pendingMiddle: {},
  intervening: false,
  subTarget: null,
  lastSubFailures: [],
  ...NO_POWERS,
  lastPowerFailures: [],
  dismissedAdvice: [],
  pausedFor: null,
  before: null,
  advicePaused: false,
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

  beginFromSession(session, playerSide = "a") {
    const mirror = playerSide === "b";
    const units = snapshotUnits(session.units);

    if (get().watchMode === "result") {
      set({
        playerSide,
        lastSubFailures: [],
        lastPowerFailures: [],
        ...finishNow(session, {}, mirror),
      });
      return;
    }

    const timeline = buildRoundTimeline(
      0,
      viewEvents(eventsForRound(session, 0), mirror),
      viewUnits(units, mirror),
    );
    set({
      session,
      playerSide,
      displayUnits: viewUnits(units, mirror),
      gateHp: session.siege?.gateHp,
      timeline,
      scene: "duels",
      timeMs: 0,
      phase: "playing",
      pendingSubs: [],
      pendingMiddle: {},
      intervening: false,
      subTarget: null,
      lastSubFailures: [],
      ...NO_POWERS,
      // 「기만」이 헛짚었으면 결투 장면부터 까닭을 보인다.
      lastPowerFailures: [...session.lastPowerFailures],
      dismissedAdvice: [],
      pausedFor: null,
      before: null,
      advicePaused: false,
    });
  },

  setWatchMode(mode) {
    if (mode !== "result") {
      set({ watchMode: mode });
      useSettings.getState().setBattleWatch(mode);
      return;
    }
    const state = get();
    const { session, phase } = state;
    if (session === null || phase === "idle") {
      set({ watchMode: mode });
      return;
    }
    if (phase === "finished") return;
    // 「결과만」은 바로 결과 화면이다(기획서 13.5절). 전투 중에 눌러도 같다. 예약한 지시는 다음 라운드에 쓴다.
    // 이 전투만 넘긴다. 다음 전투는 고르던 시청 모드로 본다.
    set(finishNow(session, drainOrders(state), state.playerSide === "b"));
  },
  setSpeed(speed) {
    set({ speed });
    useSettings.getState().setBattleSpeed(speed);
  },
  togglePause() {
    const { phase } = get();
    if (phase === "playing") {
      set({ phase: "paused", advicePaused: false });
    } else if (phase === "paused" || phase === "intervening") {
      set({
        phase: "playing",
        intervening: false,
        powerOpen: false,
        powerPick: null,
        subTarget: null,
        advicePaused: false,
      });
    }
  },
  skipDuel(all) {
    const { timeline, timeMs, skips } = get();
    const to = duelSkipTo(timeline, timeMs, all);
    if (to !== undefined) set({ timeMs: to, skips: skips + 1 });
  },
  openIntervene() {
    if (get().phase === "playing" || get().phase === "paused" || get().powerOpen) {
      set({
        ...heldFlow(get()),
        phase: "intervening",
        intervening: true,
        powerOpen: false,
        powerPick: null,
        subTarget: null,
        advicePaused: false,
      });
    }
  },
  closeIntervene() {
    if (get().intervening) {
      set({ ...flowBefore(get()), intervening: false, subTarget: null });
    }
  },
  openPowers() {
    const { phase, intervening } = get();
    if (phase === "playing" || phase === "paused" || intervening) {
      set({
        ...heldFlow(get()),
        phase: "intervening",
        powerOpen: true,
        powerPick: null,
        intervening: false,
        subTarget: null,
        advicePaused: false,
      });
    }
  },
  closePowers() {
    if (get().powerOpen) set({ ...flowBefore(get()), powerOpen: false, powerPick: null });
  },
  pickPower(power) {
    const { session, playerSide, pendingPowers, powerOpen, powerPick } = get();
    if (!powerOpen || session === null) return;
    // 고른 것을 다시 누르면 푼다.
    if (powerPick?.power === power) {
      set({ powerPick: null });
      return;
    }
    const option = powerOptions(session, playerSide, pendingPowers).find((o) => o.power === power);
    if (option?.state === "ready") set({ powerPick: { power } });
  },
  aimPower(aim) {
    const { powerPick } = get();
    if (powerPick !== null) set({ powerPick: { power: powerPick.power, ...aim } });
  },
  aimPowerAt(side, cell) {
    const state = get();
    const { powerPick, session } = state;
    if (powerPick === null || session === null) return;
    const shown = unitsAt(state.displayUnits, state.timeline, state.timeMs);
    const lane = needsLane(powerPick.power);
    if (side !== (aimsAlly(powerPick.power) ? "a" : "b")) return;
    const hit = powerTargets(shown, powerPick.power, session.balance).find(({ aim }) =>
      lane
        ? aim.lane === parseCell(cell).lane
        : shown.some((u) => u.id === aim.unitId && u.cell === cell && u.alive),
    );
    if (hit !== undefined) get().aimPower(hit.aim);
  },
  queuePower() {
    const state = get();
    const { powerPick, session, playerSide, pendingPowers } = state;
    if (powerPick === null || session === null) return;
    const shown = unitsAt(state.displayUnits, state.timeline, state.timeMs);
    const aimed = powerTargets(shown, powerPick.power, session.balance).some(
      ({ aim }) => aim.lane === powerPick.lane && aim.unitId === powerPick.unitId,
    );
    if (!aimed) return;
    set({
      pendingPowers: [...pendingPowers, { side: playerSide, ...powerPick }],
      powerOpen: false,
      powerPick: null,
      phase: "paused",
    });
  },
  cancelPower(power) {
    set((s) => ({ pendingPowers: s.pendingPowers.filter((p) => p.power !== power) }));
  },
  selectSubTarget(shownSide, cell) {
    const playerSide = get().playerSide;
    // 화면에서 고른 진영을 엔진 진영으로 되돌린다. 교체는 플레이어 쪽만.
    const side = playerSide === "b" ? flipSide(shownSide) : shownSide;
    if (!get().intervening || side !== playerSide) {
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
    const pendingSubs = withSub(state.session, state.pendingSubs, target, inReserveId);
    if (pendingSubs === undefined) {
      return;
    }
    set({
      pendingSubs,
      intervening: false,
      phase: "paused",
      subTarget: null,
    });
  },
  acceptAdvice(cell, inReserveId) {
    const state = get();
    if (state.session === null) {
      return;
    }
    const target: SubTarget = { side: state.playerSide, cell, emptyCell: cell };
    const pendingSubs = withSub(state.session, state.pendingSubs, target, inReserveId);
    if (pendingSubs !== undefined) {
      set({ pendingSubs, ...afterAdvice(state) });
    }
  },
  dismissAdvice(fallenId) {
    const state = get();
    set({ dismissedAdvice: [...state.dismissedAdvice, fallenId], ...afterAdvice(state) });
  },
  pauseForAdvice(fallenId) {
    const { phase, pausedFor } = get();
    if (phase === "playing" && pausedFor !== fallenId) {
      set({ phase: "paused", pausedFor: fallenId, advicePaused: true });
    }
  },
  queueMiddle(cell, directive) {
    // 창을 닫지 않는다. 고른 것이 그 자리에 표시되고, 이어서 다른 부대도 고를 수 있다(T167).
    set((s) => {
      const pendingMiddle = { ...s.pendingMiddle };
      if (directive === "auto") delete pendingMiddle[cell];
      else pendingMiddle[cell] = directive;
      return { pendingMiddle };
    });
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

    const mirror = state.playerSide === "b";
    // Snap bars to session after the scene (matches 4× end-state requirement).
    set({
      displayUnits: viewUnits(snapshotUnits(session.units), mirror),
      gateHp: session.siege?.gateHp,
    });

    if (state.scene === "duels") {
      const before = snapshotUnits(session.units);
      const orders = drainOrders(state);
      stepRound(session, orders);
      const shown = withIncomingSubs(before, session, session.round);
      const timeline = buildRoundTimeline(
        session.round,
        viewEvents(eventsForRound(session, session.round), mirror),
        viewUnits(shown, mirror),
      );
      set({
        session,
        displayUnits: viewUnits(shown, mirror),
        timeline,
        scene: "round",
        timeMs: 0,
        phase: isFinished(session) && timeline.durationMs === 0 ? "finished" : "playing",
        pendingSubs: [],
        pendingMiddle: {},
        lastSubFailures: [...session.lastSubstitutionFailures],
        ...NO_POWERS,
        lastPowerFailures: [...session.lastPowerFailures],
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
        displayUnits: viewUnits(snapshotUnits(session.units), mirror),
      });
      return;
    }

    const before = snapshotUnits(session.units);
    const orders = drainOrders(state);
    stepRound(session, orders);
    const shown = withIncomingSubs(before, session, session.round);
    const timeline = buildRoundTimeline(
      session.round,
      viewEvents(eventsForRound(session, session.round), mirror),
      viewUnits(shown, mirror),
    );
    set({
      session,
      displayUnits: viewUnits(shown, mirror),
      timeline,
      scene: "round",
      timeMs: 0,
      phase: "playing",
      pendingSubs: [],
      pendingMiddle: {},
      lastSubFailures: [...session.lastSubstitutionFailures],
      ...NO_POWERS,
      lastPowerFailures: [...session.lastPowerFailures],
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
    const { session, phase, playerSide } = get();
    if (session !== null && phase === "finished") {
      set({ lastNotes: battleReview(session, playerSide).notes });
    }
    if (get().watchMode === "result") set({ watchMode: useSettings.getState().battleWatch });
    set({
      phase: "idle",
      session: null,
      playerSide: "a",
      displayUnits: [],
      gateHp: undefined,
      timeline: null,
      scene: null,
      timeMs: 0,
      pendingSubs: [],
      pendingMiddle: {},
      intervening: false,
      subTarget: null,
      lastSubFailures: [],
      ...NO_POWERS,
      lastPowerFailures: [],
      dismissedAdvice: [],
      pausedFor: null,
      before: null,
      advicePaused: false,
    });
  },
}));
