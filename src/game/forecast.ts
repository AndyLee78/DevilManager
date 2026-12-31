import { trialLock } from "./trial";
import type { Content } from "@content/schema";
import { dueCourtshipGift } from "./courtship";
import { foughtThisSeason, shortestPath } from "./expedition";
import { duePolicyCosts, familyUpkeep, homeIncome } from "./family";
import { finaleBlocked } from "./finale";
import { activeGenerals } from "./generals";
import { knownRaid } from "./heroParty";
import { canWar, frontierOpen, kingdomSizeOpen } from "./levels";
import { isAdjacent, isAllied, isOccupied, territoryIncome } from "./territory";
import type { Clock, GameState, IntelReport, LedgerKind, PendingScout } from "./types";

/**
 * 화면용 요약(2단계 T21). 화면은 GameState의 왕국 내부(KingdomState)를 보지 않고 이 요약과 IntelReport만 받는다.
 * 모두 순수 함수다.
 */

export interface LedgerLine {
  kind: LedgerKind;
  amount: number;
  /** 몇 개 × 얼마인지 보여 줄 때의 개수. */
  count?: number;
  /** true면 이미 쓴(기록된) 돈, false면 계절 끝에 정산될 예정. */
  booked: boolean;
}

export interface SeasonForecast {
  lines: LedgerLine[];
  /** 이번 계절 전체(이미 쓴 것 + 계절 끝 정산 예정). */
  total: number;
  /** 계절 끝 정산 뒤의 예상 잔액. */
  endBalance: number;
}

function sameSeason(a: Clock, b: Clock): boolean {
  return a.year === b.year && a.season === b.season;
}

/** 이번 계절 예상 수지: 이미 쓴 정찰비·원정비·보상, 계절 끝 정산(수입, 유지비, 봉급, 시설), 가문 방침과 구애·교섭 예물의 비용. */
export function seasonForecast(state: GameState, content: Content): SeasonForecast {
  const settle = settleLines(state, content);
  const booked = new Map<LedgerKind, LedgerLine>();
  for (const entry of state.log) {
    if (!sameSeason(entry.when, state.clock)) continue;
    const line = booked.get(entry.kind) ?? { kind: entry.kind, amount: 0, count: 0, booked: true };
    line.amount += entry.amount;
    line.count = (line.count ?? 0) + 1;
    booked.set(entry.kind, line);
  }
  const settled = settle.reduce((a, l) => a + l.amount, state.tribute);
  const due = duePolicyCosts(state, content, settled);
  const left = settled - due.festival - due.gift - due.event;
  const courting = dueCourtshipGift(state, left);
  const policy: LedgerLine[] = [
    { kind: "family.festival", amount: -due.festival, booked: false },
    { kind: "family.gift", amount: -due.gift, booked: false },
    { kind: "family.event", amount: -due.event, booked: false },
    { kind: "courtship.gift", amount: -courting, booked: false },
  ];
  const lines = [...[...settle, ...policy].filter((l) => l.amount !== 0), ...booked.values()];
  return {
    lines,
    total: lines.reduce((a, l) => a + l.amount, 0),
    endBalance: left - courting,
  };
}

/** 계절 끝 정산의 합(수입 − 유지비·봉급·시설비). 원정비나 노획처럼 한 번 쓰는 돈은 빠진다. */
export function seasonSettleTotal(state: GameState, content: Content): number {
  return settleLines(state, content).reduce((a, l) => a + l.amount, 0);
}

/** 계절 끝에 정산될 줄들. season.ts의 settleTribute와 같은 순서·같은 식이다. */
function settleLines(state: GameState, content: Content): LedgerLine[] {
  const e = content.campaign.economy;
  const p = state.player;
  return [
    { kind: "income.home", amount: homeIncome(state, content), booked: false },
    {
      kind: "income.territory",
      amount: territoryIncome(state, content).reduce((a, [, v]) => a + v, 0),
      count: Object.keys(state.territories).length,
      booked: false,
    },
    {
      kind: "upkeep.units",
      amount: -e.unitUpkeep * p.units.length,
      count: p.units.length,
      booked: false,
    },
    {
      kind: "upkeep.mercenary",
      amount: -p.units.reduce((a, u) => a + (u.mercenary?.fee ?? 0), 0),
      count: p.units.filter((u) => u.mercenary !== undefined).length,
      booked: false,
    },
    {
      kind: "upkeep.salary",
      amount: -e.salary * activeGenerals(p.generals).length,
      count: activeGenerals(p.generals).length,
      booked: false,
    },
    {
      kind: "upkeep.facilities",
      amount: -e.facilityUpkeep * p.facilities.training,
      count: p.facilities.training,
      booked: false,
    },
    { kind: "upkeep.family", amount: -familyUpkeep(state, content), booked: false },
  ];
}

export interface MapNodeView {
  id: string;
  kind: "home" | "kingdom" | "dungeon";
  x: number;
  y: number;
  /** 본거지에서 가장 짧은 길의 주수. 본거지는 0. */
  weeks: number;
  report?: IntelReport;
  pending?: PendingScout;
  /** 이번 계절에 이미 야전을 치러 다시 원정할 수 없다. */
  foughtThisSeason: boolean;
  /** 던전: 이번 계절 보상을 이미 받았다. */
  rewardedThisSeason: boolean;
  /**
   * 원정할 수 없는 까닭. 값은 declareExpedition의 거부 코드와 같다.
   * 등급(3단계 T28), 영지가 아직 닿지 않음(T32), 마왕 전의 마지막 왕국(T107).
   */
  locked?:
    | "rankNoWar"
    | "rankTooLowForSize"
    | "dungeonClosed"
    | "trialRankTooLow"
    | "trialEntered"
    | "notAdjacent"
    | "finaleRankTooLow"
    | "occupiedLand"
    | "alliedKingdom";
  /** 플레이어의 영지(T32). 원정 대상이 아니다. */
  territory?: "ruined" | "vassal";
  /** 괴뢰 왕조(T149). territory는 vassal이다. */
  puppet?: true;
  /** 속국의 불만(0~100)과 주둔 부대 수(T33). */
  unrest?: number;
  garrison?: number;
  /** 잔당 던전이면 그 멸망 영지의 왕국 id(T33). */
  remnantOf?: string;
  /** 동맹국(T148). */
  ally?: true;
  /** 연합군이 노리는 영지(T115). 방어전을 치르고 나면 없다. */
  coalitionTarget?: true;
  /** 용사가 본거지로 온다(T118). */
  heroTarget?: true;
  /** 빼앗긴 옛 멸망 영지를 쥔 나라(T114). */
  holder?: string;
}

export interface MapView {
  nodes: MapNodeView[];
  edges: { a: string; b: string; weeks: number }[];
}

/** 잔당 던전 표시 위치: 영지 노드에서 이만큼(지도 %) 떨어진 곳. 화면 배치 상수다. */
const REMNANT_OFFSET = { x: 6, y: 12 };

export function mapView(state: GameState, content: Content): MapView {
  const war = canWar(state, content);
  const frontier = frontierOpen(state, content);
  const targeted = state.coalition?.phase === "fought" ? undefined : state.coalition?.target;
  const nodes = content.map.nodes.map((n): MapNodeView => {
    const territory = state.territories[n.id]?.status;
    const locked = isOccupied(state, n.id)
      ? "occupiedLand"
      : isAllied(state, n.id)
        ? "alliedKingdom"
        : n.kind === "kingdom" && territory === undefined && !war
          ? "rankNoWar"
          : n.kind === "kingdom" &&
              territory === undefined &&
              !kingdomSizeOpen(state, n.id, content)
            ? "rankTooLowForSize"
            : n.kind === "kingdom" && territory === undefined && !isAdjacent(state, n.id, content)
              ? "notAdjacent"
              : n.kind === "kingdom" && finaleBlocked(state, n.id, content)
                ? "finaleRankTooLow"
                : n.kind === "dungeon" &&
                    !frontier &&
                    content.dungeons.find((d) => d.id === n.id)?.kind === "frontier"
                  ? "dungeonClosed"
                  : n.kind === "dungeon"
                    ? trialLock(state, n.id, content)
                    : undefined;
    const report = state.intel[n.id];
    const pending = state.pendingScouts.find((p) => p.kingdomId === n.id);
    const heroes = n.kind === "home" && knownRaid(state) !== undefined;
    const dungeon = state.dungeons[n.id];
    return {
      id: n.id,
      kind: n.kind,
      x: n.x,
      y: n.y,
      weeks: n.kind === "home" ? 0 : (shortestPath(n.id, content)?.weeks ?? 0),
      ...(report === undefined ? {} : { report }),
      ...(pending === undefined ? {} : { pending }),
      foughtThisSeason: n.kind === "kingdom" && foughtThisSeason(state, n.id),
      rewardedThisSeason:
        dungeon?.lastRewardAt != null && sameSeason(dungeon.lastRewardAt, state.clock),
      ...(locked === undefined ? {} : { locked }),
      ...(territory === undefined ? {} : { territory }),
      ...(isAllied(state, n.id) ? { ally: true as const } : {}),
      ...(targeted === n.id && territory !== undefined ? { coalitionTarget: true as const } : {}),
      ...(heroes ? { heroTarget: true as const } : {}),
      ...(state.occupied?.[n.id] === undefined ? {} : { holder: state.occupied[n.id]! }),
      ...(territory === "vassal"
        ? {
            ...(state.territories[n.id]!.king === undefined ? {} : { puppet: true as const }),
            unrest: state.territories[n.id]!.unrest ?? 0,
            garrison: state.territories[n.id]!.garrison.length,
          }
        : {}),
    };
  });
  // 잔당 던전(T33): 그 멸망 영지 노드 곁에 붙는다. 길은 그 영지의 길이다.
  for (const t of Object.values(state.territories).sort((a, b) =>
    a.kingdomId.localeCompare(b.kingdomId),
  )) {
    if (t.remnantDungeonId === undefined) continue;
    const at = content.map.nodes.find((n) => n.id === t.kingdomId)!;
    const dungeon = state.dungeons[t.remnantDungeonId];
    nodes.push({
      id: t.remnantDungeonId,
      kind: "dungeon",
      x: Math.min(95, at.x + REMNANT_OFFSET.x),
      y: Math.min(95, at.y + REMNANT_OFFSET.y),
      weeks: shortestPath(t.kingdomId, content)?.weeks ?? 0,
      foughtThisSeason: false,
      rewardedThisSeason:
        dungeon?.lastRewardAt != null && sameSeason(dungeon.lastRewardAt, state.clock),
      remnantOf: t.kingdomId,
    });
  }
  return { nodes, edges: content.map.edges.map((e) => ({ ...e })) };
}
