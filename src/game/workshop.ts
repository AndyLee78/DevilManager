import type { Content } from "@content/schema";
import type { TroopId } from "@engine/battle/types";
import { addSeasons, clockIndex } from "./facilities";
import { rankAtLeast } from "./levels";
import { addNews } from "./news";
import { fail, ok, type Result } from "./result";
import type { Clock, GameState, RankId, UnitState } from "./types";

/**
 * 공방과 병종 장비(T128, 기획서 9.1절). 공방은 시설로 짓고(facilities.ts), 벼리기는 공물만 쓴다.
 * 장비는 저장된 능력에 섞지 않는다. 훈련 상한과 부대 값은 그대로이고, 전투에 들어갈 때만 더한다.
 * 자동 진행과 참모는 벼리지 않는다.
 */

/** 그 병종의 장비가 몇 단인가. */
export function gearStep(state: GameState, troop: TroopId): number {
  return state.player.workshop?.gear[troop] ?? 0;
}

/** 그 병종의 장비가 주 능력마다 더하는 값. */
export function gearBonus(state: GameState, troop: TroopId, content: Content): number {
  return gearStep(state, troop) * (content.campaign.workshop.gear[troop]?.stat ?? 0);
}

/** 다음 단을 벼리는 값. 끝 단이거나 장비가 없는 병종이면 undefined. */
export function forgeCost(state: GameState, troop: TroopId, content: Content): number | undefined {
  const { steps, gear } = content.campaign.workshop;
  const step = steps[gearStep(state, troop)];
  const def = gear[troop];
  return step === undefined || def === undefined ? undefined : step.cost * def.costMult;
}

/** 지금 벼릴 수 없는 까닭. 벼릴 수 있으면 undefined. */
export function forgeError(state: GameState, troop: TroopId, content: Content): string | undefined {
  const shop = state.player.workshop;
  if (shop === undefined) return "noWorkshop";
  if (content.campaign.workshop.gear[troop] === undefined) return "unknownTroop";
  if (shop.forging !== undefined) return "forgeBusy";
  const step = content.campaign.workshop.steps[gearStep(state, troop)];
  if (step === undefined) return "gearMax";
  if (!rankAtLeast(state.lord.rank, step.rank, content)) return "gearRank";
  if (state.tribute < forgeCost(state, troop, content)!) return "notEnoughTribute";
  return undefined;
}

/** 그 병종의 다음 단을 벼리기 시작한다. 공물은 지금 내고, 큰 결정은 쓰지 않는다. */
export function forgeGear(state: GameState, troop: TroopId, content: Content): Result<GameState> {
  const error = forgeError(state, troop, content);
  if (error !== undefined) return fail(error);
  const cost = forgeCost(state, troop, content)!;
  const next = structuredClone(state);
  next.tribute -= cost;
  next.log.push({ when: { ...next.clock }, kind: "forge.gear", amount: -cost });
  next.player.workshop!.forging = {
    troop,
    doneAt: addSeasons(next.clock, content.campaign.workshop.forgeSeasons),
  };
  return ok(next);
}

/** 다 벼렸으면 한 단 올린다. state를 직접 바꾼다. 계절이 바뀐 직후에 부른다. */
export function completeForge(state: GameState): void {
  const shop = state.player.workshop;
  const f = shop?.forging;
  if (shop === undefined || f === undefined) return;
  if (clockIndex(state.clock) < clockIndex(f.doneAt)) return;
  const step = gearStep(state, f.troop) + 1;
  shop.gear[f.troop] = step;
  delete shop.forging;
  const c = state.clock;
  addNews(
    state,
    [
      {
        id: `news-${c.year}-${c.season}-${c.week}-forge-${f.troop}`,
        when: { ...c },
        kind: "forge",
        textKey: "news.forge.done",
        params: { troop: f.troop, gear: step },
        confirmed: true,
        wrong: false,
      },
    ],
    c,
  );
}

/** 공방 화면(T129)의 한 줄. 화면은 이것만 읽는다. */
export interface GearRow {
  troop: TroopId;
  /** 그 병종의 우리 부대 수. */
  units: number;
  step: number;
  /** 지금 장비가 주 능력마다 더하는 값. */
  bonus: number;
  /** 다음 단. 끝 단이면 없다. */
  next?: { step: number; bonus: number; cost: number; rank: RankId };
  /** 이 병종을 벼리는 중이면 끝나는 때. */
  doneAt?: Clock;
  /** 벼릴 수 없는 까닭. */
  error?: string;
}

export function gearRows(state: GameState, content: Content): GearRow[] {
  const { steps, gear } = content.campaign.workshop;
  const forging = state.player.workshop?.forging;
  return content.troops.flatMap(({ id: troop }) => {
    const def = gear[troop];
    if (def === undefined) return [];
    const step = gearStep(state, troop);
    const next = steps[step];
    const error = forgeError(state, troop, content);
    return [
      {
        troop,
        units: state.player.units.filter((u) => u.troop === troop).length,
        step,
        bonus: gearBonus(state, troop, content),
        ...(next === undefined
          ? {}
          : {
              next: {
                step: step + 1,
                bonus: (step + 1) * def.stat,
                cost: forgeCost(state, troop, content)!,
                rank: next.rank,
              },
            }),
        ...(forging?.troop === troop ? { doneAt: forging.doneAt } : {}),
        ...(error === undefined ? {} : { error }),
      },
    ];
  });
}

/**
 * 장비를 갖춘 우리 부대. 전투 입력과 예상은 player.units 대신 이것을 armyFrom에 넘긴다.
 * 돌려준 부대를 상태에 도로 넣지 않는다.
 */
export function armedUnits(state: GameState, content: Content): readonly UnitState[] {
  const { units, workshop } = state.player;
  if (workshop === undefined) return units;
  const mains = new Map(content.troops.map((t) => [t.id, t.mainStats]));
  return units.map((u) => {
    const bonus = gearBonus(state, u.troop, content);
    if (bonus === 0) return u;
    const stats = { ...u.stats };
    for (const s of mains.get(u.troop) ?? []) stats[s] += bonus;
    return { ...u, stats };
  });
}
