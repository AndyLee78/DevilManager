import type { Content } from "@content/schema";
import { simulateBattle } from "@engine/battle/simulate";
import type { Rng } from "@engine/rng";
import { armyFrom } from "./expedition";
import { decayReport } from "./intel";
import { demandedTroops } from "./market";
import { isAllied, isRuined, isTerritory } from "./territory";
import type { Clock, GameState, KingdomState, NewsItem, UnitState } from "./types";

/**
 * 월드의 움직임(5단계 T56). 기획서 10.2절 「시장」「전쟁 판단」, 11.4절, 12장. 데이터 명세 11.7절.
 * - 왕국 시장: 계절 끝마다 왕국이 플레이어와 같은 시장 매물을 사고, 연대가 가장 낮은 부대를 판다.
 * - 국경 전투: 해마다 봄, 왕국이 인접국 하나와 전투 엔진으로 싸운다.
 * 플레이어의 영지(멸망·속국)는 둘 다 대상이 아니다. 모든 함수는 state를 직접 바꾼다.
 */

/** 출전 수. 구조 상수다. 왕국은 이보다 적어지도록 팔지 않는다. */
const SORTIE = 11;

function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[rng.int(0, items.length - 1)]!;
}

/** 그 왕국의 다음 부대 id(`{왕국}-u{n}`). */
function nextKingdomUnitId(k: KingdomState): string {
  const re = new RegExp(`^${k.id}-u(\\d+)$`);
  let n = 0;
  for (const u of k.units) {
    const m = re.exec(u.id);
    if (m !== null) n = Math.max(n, Number(m[1]));
  }
  return `${k.id}-u${n + 1}`;
}

function transferNews(
  when: Clock,
  key: string,
  params: Record<string, string | number>,
  tag: string,
): NewsItem {
  return {
    id: `news-${when.year}-${when.season}-${key}-${tag}`,
    when: { ...when },
    kind: "transfer",
    textKey: `news.transfer.${key}`,
    params,
    // 2단계부터 첩보관이 없으면 소식은 모두 소문이다. 이적은 일어난 일 그대로 싣는다(데이터 명세 11.7).
    confirmed: false,
    wrong: false,
  };
}

/** 왕국에서 부대 하나를 뺀다. 장군은 왕국에 남고, 편성은 seasonTick의 편성 다시 짜기가 고친다. */
function removeUnit(k: KingdomState, unitId: string): UnitState {
  const unit = k.units.find((u) => u.id === unitId)!;
  k.units = k.units.filter((u) => u.id !== unitId);
  for (const [cell, id] of Object.entries(k.formation.cells)) {
    if (id === unitId) delete k.formation.cells[cell as keyof typeof k.formation.cells];
  }
  k.formation.reserves = k.formation.reserves.filter((id) => id !== unitId);
  if (k.routed !== undefined) {
    k.routed = k.routed.filter((id) => id !== unitId);
    if (k.routed.length === 0) delete k.routed;
  }
  const out = structuredClone(unit);
  delete out.generalId;
  out.drill = null;
  return out;
}

/**
 * 왕국 시장(계절 끝, 왕국 AI 처리 앞). 왕국마다 rng를 `kingdom:{id}`로 가른다.
 * - 사기: buy 확률로, 그 왕국 문화의 전술 성향에 맞는 병종(demandedTroops) 매물 하나. 용병 매물과 자기가 판
 *   매물은 사지 않는다. 플레이어와 같은 규칙으로 연대 × cohesionKeep(내림), 장군은 따라오지 않는다.
 * - 팔기: sell 확률로 연대가 가장 낮은 부대(같으면 id 순) 하나. 부대가 출전 수 이하이면 팔지 않는다.
 *   판 부대는 시장의 대기 목록(`market.disbanded`, source "sold")에 들어가 다음 계절 매물에 먼저 나온다.
 * - 상업 문화(tradeCultures) 왕국은 두 확률에 tradeCultureMult를 곱한다(상한 1).
 * - 연대 newsCohesion 이상 부대의 이적은 소식이 되고, 로스터가 바뀐 왕국의 리포트가 reportDecay만큼 낡는다.
 * 소식의 때는 arrives(다음 계절 시작)다.
 */
export function kingdomMarket(
  state: GameState,
  content: Content,
  rng: Rng,
  arrives: Clock,
): NewsItem[] {
  const m = content.campaign.market;
  const km = m.kingdom;
  const news: NewsItem[] = [];
  for (const id of Object.keys(state.kingdoms).sort()) {
    if (isTerritory(state, id) || isRuined(state, id)) continue;
    const def = content.kingdoms.find((d) => d.id === id);
    if (def === undefined) continue;
    const k = state.kingdoms[id]!;
    const r = rng.fork(`kingdom:${id}`);
    const mult = def.cultures.some((c) => km.tradeCultures.includes(c)) ? km.tradeCultureMult : 1;

    if (r.chance(Math.min(1, km.buy * mult))) {
      const wanted = demandedTroops(def.cultures, content);
      const candidates = state.market.listings.filter(
        (l) =>
          l.contract === undefined &&
          l.rare !== true &&
          l.kingdomId !== id &&
          // 동맹국의 매물은 우리 차례가 끝나도 다른 왕국이 사 가지 않는다(T148).
          !isAllied(state, l.kingdomId) &&
          wanted.includes(l.unit.troop),
      );
      if (candidates.length > 0) {
        const l = pick(r, candidates);
        state.market.listings = state.market.listings.filter((x) => x.id !== l.id);
        const unit = structuredClone(l.unit);
        unit.id = nextKingdomUnitId(k);
        unit.cohesion = Math.floor(l.unit.cohesion * m.cohesionKeep);
        unit.drill = null;
        delete unit.generalId;
        delete unit.mercenary;
        k.units.push(unit);
        if (l.unit.cohesion >= km.newsCohesion) {
          news.push(
            transferNews(
              arrives,
              "kingdomBought",
              { kingdom: id, other: l.kingdomId, unit: l.unit.name },
              `${id}-${unit.id}`,
            ),
          );
          decayReport(state, id, km.reportDecay, content);
        }
      }
    }

    if (r.chance(Math.min(1, km.sell * mult)) && k.units.length > SORTIE) {
      const lowest = [...k.units].sort(
        (a, b) => a.cohesion - b.cohesion || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      )[0]!;
      const unit = removeUnit(k, lowest.id);
      state.market.disbanded.push({
        id: `sold-${state.clock.year}-${state.clock.season}-${unit.id}`,
        kingdomId: id,
        culture: def.cultures[0]!,
        source: "sold",
        unit,
      });
      if (unit.cohesion >= km.newsCohesion) {
        news.push(transferNews(arrives, "kingdomSold", { kingdom: id, unit: unit.name }, unit.id));
        decayReport(state, id, km.reportDecay, content);
      }
    }
  }
  return news;
}

/** 왕국 노드끼리 바로 이어진 이웃(본거지·던전 빼고). */
function kingdomNeighbors(id: string, content: Content): string[] {
  const kingdoms = new Set(content.kingdoms.map((k) => k.id));
  const out: string[] = [];
  for (const e of content.map.edges) {
    const other = e.a === id ? e.b : e.b === id ? e.a : undefined;
    if (other !== undefined && kingdoms.has(other) && !out.includes(other)) out.push(other);
  }
  return out.sort();
}

/**
 * 국경 전투(해마다 봄, 노화 다음). 왕국 id 순으로, 아직 이번 해에 싸우지 않은 왕국이 border.chance로
 * 아직 싸우지 않은 인접국 하나를 골라 전투 엔진으로 싸운다(먼저 고른 쪽이 진영 a). 한 왕국은 한 해에 한 번만 싸운다.
 * 플레이어의 영지(멸망·속국)는 고르는 쪽도 상대도 될 수 없다.
 * 진 쪽은 출전 부대 중 무작위 border.units개의 연대가 border.cohesion만큼 바뀐다(0 아래로는 내려가지 않는다).
 * 소식 「전쟁」 한 줄(news.war.border). 리포트와 충원에는 영향이 없다.
 */
export function borderBattles(state: GameState, content: Content, rng: Rng): NewsItem[] {
  const b = content.campaign.border;
  const news: NewsItem[] = [];
  const fought = new Set<string>();
  const open = (id: string) =>
    state.kingdoms[id] !== undefined &&
    !isTerritory(state, id) &&
    !isRuined(state, id) &&
    !fought.has(id);
  for (const id of Object.keys(state.kingdoms).sort()) {
    if (!open(id)) continue;
    const r = rng.fork(`kingdom:${id}`);
    if (!r.chance(b.chance)) continue;
    const foes = kingdomNeighbors(id, content).filter(open);
    if (foes.length === 0) continue;
    const foe = pick(r, foes);
    fought.add(id);
    fought.add(foe);
    const ka = state.kingdoms[id]!;
    const kb = state.kingdoms[foe]!;
    const army = (k: KingdomState) =>
      armyFrom(k.units, k.generals, k.formation, undefined, k.formation.reserves, content);
    const result = simulateBattle(
      { a: army(ka), b: army(kb), recordEvents: false },
      content,
      r.fork("battle"),
    );
    const loser = result.winner === "a" ? kb : ka;
    const sortie = Object.values(loser.formation.cells).filter((x): x is string => x !== undefined);
    for (let i = 0; i < b.units && sortie.length > 0; i += 1) {
      const [hit] = sortie.splice(r.int(0, sortie.length - 1), 1);
      const unit = loser.units.find((u) => u.id === hit);
      if (unit !== undefined) unit.cohesion = Math.max(0, unit.cohesion + b.cohesion);
    }
    const now = state.clock;
    news.push({
      id: `news-${now.year}-${now.season}-border-${id}-${foe}`,
      when: { ...now },
      kind: "war",
      textKey: "news.war.border",
      params: { kingdom: id, other: foe, loser: loser.id },
      confirmed: false,
      wrong: false,
    });
  }
  return news;
}
