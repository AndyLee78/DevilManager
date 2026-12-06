import type { Content, CultureId, KingdomDef } from "@content/schema";
import type { Row, TroopId } from "@engine/battle/types";
import { createRng, type Rng } from "@engine/rng";
import { assignFormation, pickTactic, TACTIC_IDS } from "./formation";
import { personName, unitName, type NameBook } from "./names";
import type { GeneralState, KingdomState, TacticId, UnitState } from "./types";
import { generalFromAbility, statsFromAbility } from "./units";

const ROWS: readonly Row[] = ["F", "M", "B"];

function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[rng.int(0, items.length - 1)]!;
}

/** 문화 태그가 둘 이상이면 행을 더한다(기획서 10.2절). */
export function cultureWeights(cultures: readonly CultureId[], content: Content) {
  const sum: Record<TacticId, number> = { bulwark: 0, wedge: 0, wings: 0 };
  for (const c of cultures) {
    for (const t of TACTIC_IDS) {
      sum[t] += content.cultures[c][t];
    }
  }
  return sum;
}

/**
 * 병종 구성. 기획서에 문화별 병종 비율이 없어(Q-005) 임시로
 * 문화 가중치가 가장 큰 전술의 11칸 병종을 쓰고, 남는 부대는 그 병종들 중에서 뽑는다.
 */
function troopMix(weights: Record<TacticId, number>, count: number, rng: Rng, content: Content) {
  let top: TacticId = TACTIC_IDS[0]!;
  for (const t of TACTIC_IDS) {
    if (weights[t] > weights[top]) {
      top = t;
    }
  }
  const slots = content.tactics[top].map((s) => s.troop as TroopId);
  const troops = [...slots];
  while (troops.length < count) {
    troops.push(pick(rng, slots));
  }
  return troops;
}

function bandTop([lo, hi]: readonly [number, number], share: number): [number, number] {
  return [Math.ceil(hi - (hi - lo) * share), hi];
}

/**
 * kingdoms.json의 seed와 규모표(기획서 10.2절)로 왕국을 만든다. 같은 seed면 같은 왕국이다.
 * `book`은 한 판 안의 이름 중복을 막는다.
 */
export function generateKingdom(def: KingdomDef, content: Content, book: NameBook): KingdomState {
  const rng = createRng(def.seed);
  const sizes = content.campaign.kingdomSizes;
  const size = sizes[def.size];
  const weights = cultureWeights(def.cultures, content);

  const count = rng.int(size.units[0], size.units[1]);
  const troops = troopMix(weights, count, rng, content);

  const guardCount = Math.min(rng.int(size.guards[0], size.guards[1]), count);
  const order = troops.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = rng.int(0, i);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const guards = new Set(order.slice(0, guardCount));
  const guardAbility = bandTop(size.ability, sizes.guardTopShare);
  const guardCohesion = bandTop(size.cohesion, sizes.guardTopShare);

  const units: UnitState[] = troops.map((troop, i) => {
    const isGuard = guards.has(i);
    const ab = isGuard ? guardAbility : size.ability;
    const co = isGuard ? guardCohesion : size.cohesion;
    const ability = rng.int(ab[0], ab[1]);
    return {
      id: `${def.id}-u${i + 1}`,
      name: unitName(content, book, rng, pick(rng, def.cultures), troop),
      troop,
      stats: statsFromAbility(troop, ability, content),
      foundStat: ability,
      cohesion: rng.int(co[0], co[1]),
      aptitudeBonus: {},
      drill: null,
    };
  });

  // 장군 능력은 기획서에 왕국용 구간이 없어(Q-006) 임시로 그 규모의 부대 능력 구간을 쓴다.
  const generalCount = rng.int(size.generals[0], size.generals[1]);
  const generals: GeneralState[] = [];
  for (let i = 0; i < generalCount; i += 1) {
    const gender = rng.int(0, 1) === 0 ? "m" : "f";
    generals.push(
      generalFromAbility(
        {
          id: `${def.id}-g${i + 1}`,
          name: personName(content, book, rng, pick(rng, def.cultures), gender),
          ability: rng.int(size.ability[0], size.ability[1]),
          naturalRow: pick(rng, ROWS),
        },
        content,
      ),
    );
  }

  // 장군은 근위대부터, 그다음 연대 높은 부대에 붙인다.
  const hosts = [...units].sort((a, b) => {
    const g = Number(guards.has(units.indexOf(b))) - Number(guards.has(units.indexOf(a)));
    return g !== 0 ? g : b.cohesion - a.cohesion;
  });
  generals.forEach((g, i) => {
    const host = hosts[i];
    if (host !== undefined) {
      host.generalId = g.id;
    }
  });

  const tactic = pickTactic(weights, rng);
  // 왕족 명부(T38)는 판마다 다르게 newGame이 게임 rng로 채운다.
  return {
    royals: [],
    royalSeq: 0,
    id: def.id,
    units,
    generals,
    formation: assignFormation(units, tactic, content),
    lastTactic: tactic,
  };
}
