import type { Content } from "@content/schema";
import { GAUGE_MAX, clampGauge } from "./intel";
import { dungeonDef } from "./territory";
import type { GameState, UnitState } from "./types";
import { powerOf, unitPower } from "./units";

/**
 * 싸우러 가기 전의 승산(T172, Q-112). 플레이어가 아는 것, 곧 리포트의 전력 눈금과 우리 부대만 쓴다.
 * 승률을 셈하지 않고 전력의 차이로 세 갈래만 가른다. 경계는 campaign.json의 odds.
 * 던전은 겉으로 보이는 세기만 안다(기획서 14장의 정보 등급 0). 우두머리와 칸은 말하지 않는다.
 */
export type OddsMark = "good" | "even" | "bad" | "unknown";

export interface Odds {
  mark: OddsMark;
  /** 우리 출전 부대의 전력 눈금. 상대와 견주려고 소수 첫째 자리까지 둔다. */
  ours: number;
  /** 상대의 전력 눈금. 모르면 없다. */
  theirs?: number;
  /** 눈금에 ±1 오차가 있다(정보 등급 0). */
  noisy?: true;
  /** 출전하는 우리 장군 수. 눈금은 장군을 세지 않는다(기획서 11.2절). 없으면 비운다. */
  generals?: number;
}

function mean(xs: readonly number[]): number {
  return xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
}

function enemyGauge(
  state: GameState,
  target: { kind: "kingdom" | "dungeon"; id: string },
  content: Content,
): { gauge: number; noisy: boolean } | undefined {
  if (target.kind === "kingdom") {
    const snap = state.intel[target.id]?.snapshot;
    return snap === undefined ? undefined : { gauge: snap.powerGauge, noisy: snap.level === 0 };
  }
  const def = dungeonDef(target.id, content);
  if (def === undefined) return undefined;
  const power = mean(def.army.units.map((u) => powerOf(u.ability, u.cohesion, content)));
  return { gauge: clampGauge(Math.round(power / 10)), noisy: false };
}

export function expeditionOdds(
  state: GameState,
  target: { kind: "kingdom" | "dungeon"; id: string },
  unitIds: readonly string[],
  content: Content,
): Odds {
  const ids = new Set(unitIds);
  const fielded: UnitState[] = state.player.units.filter((u) => ids.has(u.id));
  const raw = mean(fielded.map((u) => unitPower(u, content))) / 10;
  const ours = Math.round(raw * 10) / 10;
  const led = fielded.filter((u) => u.generalId !== undefined).length;
  const generals = led > 0 ? { generals: led } : {};
  const enemy = enemyGauge(state, target, content);
  if (enemy === undefined) return { mark: "unknown", ours, ...generals };
  const { gauge, noisy } = enemy;
  const { good, bad } = content.campaign.odds;
  const slack = noisy ? 1 : 0;
  // 눈금 10은 그보다 얼마나 더 센지 말해 주지 않는다. 우세라고 하지 않는다.
  const sureWin = gauge + slack < GAUGE_MAX && raw - (gauge + slack) >= good;
  const sureLoss = raw - (gauge - slack) <= bad;
  const mark = sureWin ? "good" : sureLoss ? "bad" : noisy ? "unknown" : "even";
  return { mark, ours, theirs: gauge, ...(noisy ? { noisy: true as const } : {}), ...generals };
}
