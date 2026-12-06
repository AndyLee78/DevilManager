import type { Content } from "@content/schema";
import { simulateBattle } from "@engine/battle/simulate";
import type { BattleInput, BattleResult, EndReason } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { buildWinrateArmy, contentWithCondSd, type WinrateSide } from "./army";

/** 0: 설정 A가 수비(엔진 a 진영). 1: 진영을 바꿔 설정 B가 수비. */
export type LabPass = 0 | 1;

export interface LabConfig {
  a: WinrateSide;
  b: WinrateSide;
  condSd: number;
  /** 진영 하나당 전투 수. */
  battles: number;
  /** 켜면 진영을 바꿔 같은 수를 더 돌리고 두 승률을 평균한다. */
  swapSides: boolean;
  seed: number;
}

/** balance.json 잎 경로("damage.k")별 임시 값. 저장하지 않는다. */
export type BalanceOverrides = Record<string, number>;

export interface LabSample {
  pass: LabPass;
  seed: number;
  endRound: number;
  reason: EndReason;
}

export interface LabStats {
  /** 설정 A의 승률. swapSides면 두 진영 승률의 평균. */
  aWinRate: number;
  /** 진영별 설정 A 승률. 돌리지 않은 진영은 null. */
  passWinRates: [number, number | null];
  battles: number;
  avgRounds: number;
  reasons: Record<EndReason, number>;
  /** 설정 A가 이긴 전투와 진 전투의 앞쪽 몇 건. 시드로 다시 열 수 있다. */
  aWins: LabSample[];
  aLosses: LabSample[];
}

export const SAMPLE_LIMIT = 5;
const PASS_SEED_STRIDE = 1_000_003;

/** 전투 하나의 시드. 같은 설정과 시드면 같은 전투가 나온다. */
export function battleSeed(base: number, pass: LabPass, index: number): number {
  return (base + pass * PASS_SEED_STRIDE + index) >>> 0;
}

/** balance의 숫자 잎을 「a.b」 경로로 펼친다. 구조 상수(version, grid)는 뺀다. */
export function balanceLeaves(balance: Content["balance"]): { path: string; value: number }[] {
  const out: { path: string; value: number }[] = [];
  const walk = (node: unknown, prefix: string) => {
    if (typeof node === "number") {
      out.push({ path: prefix, value: node });
      return;
    }
    if (node !== null && typeof node === "object" && !Array.isArray(node)) {
      for (const [key, child] of Object.entries(node)) {
        walk(child, prefix === "" ? key : `${prefix}.${key}`);
      }
    }
  };
  for (const [key, child] of Object.entries(balance)) {
    if (key === "version" || key === "grid") {
      continue;
    }
    walk(child, key);
  }
  return out;
}

/** 원본을 바꾸지 않고 balance 잎 값을 덮어쓴 콘텐츠를 돌려준다. 없는 경로는 무시한다. */
export function applyBalanceOverrides(content: Content, overrides: BalanceOverrides): Content {
  const balance = structuredClone(content.balance) as unknown as Record<string, unknown>;
  for (const [path, value] of Object.entries(overrides)) {
    if (!Number.isFinite(value)) {
      continue;
    }
    const keys = path.split(".");
    let node: Record<string, unknown> | undefined = balance;
    for (const key of keys.slice(0, -1)) {
      const next: unknown = node?.[key];
      node =
        next !== null && typeof next === "object" ? (next as Record<string, unknown>) : undefined;
    }
    const last = keys[keys.length - 1];
    if (node !== undefined && last !== undefined && typeof node[last] === "number") {
      node[last] = value;
    }
  }
  return { ...content, balance: balance as unknown as Content["balance"] };
}

/** 실험 설정 한 진영의 전투 입력. pass 1이면 설정 B가 엔진 a 진영(수비)에 선다. */
export function labBattleInput(
  content: Content,
  config: LabConfig,
  pass: LabPass,
  recordEvents: boolean,
): BattleInput {
  const attach = content.balance.general.attachCohesion;
  const armyA = buildWinrateArmy(content, config.a, attach);
  const armyB = buildWinrateArmy(content, config.b, attach);
  return pass === 0 ? { a: armyA, b: armyB, recordEvents } : { a: armyB, b: armyA, recordEvents };
}

/** 실험에 쓰는 콘텐츠: 임시 balance 값을 넣고 컨디션 폭을 바꾼다. */
export function labContent(
  content: Content,
  config: LabConfig,
  overrides: BalanceOverrides,
): Content {
  return contentWithCondSd(applyBalanceOverrides(content, overrides), config.condSd);
}

export function runLabBattle(
  content: Content,
  config: LabConfig,
  pass: LabPass,
  seed: number,
): BattleResult {
  return simulateBattle(labBattleInput(content, config, pass, false), content, createRng(seed));
}

function emptyReasons(): Record<EndReason, number> {
  // 실험실은 공성을 돌리지 않으므로 gateBroken·siegeHeld는 늘 0이다.
  return {
    bossDown: 0,
    gateBroken: 0,
    siegeHeld: 0,
    rout: 0,
    frontLanes: 0,
    hpSum: 0,
    defenderTie: 0,
  };
}

/**
 * 실험을 돌린다. onProgress는 done/total을 받는다.
 * content는 labContent로 만든 것을 넘긴다.
 */
export function runLab(
  content: Content,
  config: LabConfig,
  onProgress?: (done: number, total: number) => void,
): LabStats {
  const passes: LabPass[] = config.swapSides ? [0, 1] : [0];
  const total = passes.length * config.battles;
  const reasons = emptyReasons();
  const aWins: LabSample[] = [];
  const aLosses: LabSample[] = [];
  const passWinRates: [number, number | null] = [0, null];
  let rounds = 0;
  let done = 0;

  for (const pass of passes) {
    const aSide = pass === 0 ? "a" : "b";
    let wins = 0;
    for (let index = 0; index < config.battles; index += 1) {
      const seed = battleSeed(config.seed, pass, index);
      const result = runLabBattle(content, config, pass, seed);
      const sample: LabSample = { pass, seed, endRound: result.endRound, reason: result.reason };
      if (result.winner === aSide) {
        wins += 1;
        if (aWins.length < SAMPLE_LIMIT) aWins.push(sample);
      } else if (aLosses.length < SAMPLE_LIMIT) {
        aLosses.push(sample);
      }
      reasons[result.reason] += 1;
      rounds += result.endRound;
      done += 1;
      onProgress?.(done, total);
    }
    passWinRates[pass] = config.battles > 0 ? wins / config.battles : 0;
  }

  const played = passWinRates.filter((r): r is number => r !== null);
  return {
    aWinRate: played.reduce((sum, r) => sum + r, 0) / played.length,
    passWinRates,
    battles: total,
    avgRounds: total > 0 ? rounds / total : 0,
    reasons,
    aWins,
    aLosses,
  };
}
