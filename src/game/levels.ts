import type { Content } from "@content/schema";
import type { ArmyInput, PowerId } from "@engine/battle/types";
import type { GameState, LineageId, RankId } from "./types";

/**
 * 레벨, 경험, 등급(3단계 T28). 기획서 5장, 데이터 명세 9.3 levels·xp.
 * - 경험은 일이 일어난 때 더한다(gainXp).
 * - 레벨과 등급은 계절 끝, 공물 정산 다음에 정한다(settleLevels). 등급은 떨어지지 않는다.
 */

export type RankDef = Content["campaign"]["levels"]["ranks"][number];

/** 공성과 점령이 열리는 등급(기획서 5장 표). */
export const SIEGE_RANK: RankId = "demon";

/** 레벨 L에서 L+1로 가는 데 필요한 경험: xpBase + xpPerLevel × L. */
export function xpToNext(level: number, content: Content): number {
  const l = content.campaign.levels;
  return l.xpBase + l.xpPerLevel * level;
}

/** 레벨 1에서 그 레벨에 닿기까지의 누적 경험. */
export function xpForLevel(level: number, content: Content): number {
  let total = 0;
  for (let l = 1; l < level; l += 1) total += xpToNext(l, content);
  return total;
}

/** 누적 경험으로 닿는 레벨. 레벨에는 끝이 없다(등급은 마왕에서 멈춘다). */
export function levelForXp(xp: number, content: Content): number {
  let level = 1;
  let need = xpToNext(level, content);
  let left = xp;
  while (left >= need) {
    left -= need;
    level += 1;
    need = xpToNext(level, content);
  }
  return level;
}

function ranks(content: Content): readonly RankDef[] {
  return content.campaign.levels.ranks;
}

/** 그 레벨의 등급: 구간 시작 레벨이 그 레벨 이하인 마지막 등급. */
export function rankForLevel(level: number, content: Content): RankDef {
  const list = ranks(content);
  let found = list[0]!;
  for (const r of list) {
    if (r.level <= level) found = r;
  }
  return found;
}

export function rankDef(rank: RankId, content: Content): RankDef {
  const r = ranks(content).find((x) => x.id === rank);
  if (r === undefined) throw new Error(`unknown rank ${rank}`);
  return r;
}

export function currentRank(state: GameState, content: Content): RankDef {
  return rankDef(state.lord.rank, content);
}

export function rankIndex(rank: RankId, content: Content): number {
  return ranks(content).findIndex((x) => x.id === rank);
}

/** 등급이 기준 등급 이상인가. */
export function rankAtLeast(rank: RankId, base: RankId, content: Content): boolean {
  return rankIndex(rank, content) >= rankIndex(base, content);
}

/** 이전 등급에서 새 등급까지 지나간 등급들(의식 화면이 차례로 보인다). 같으면 빈 배열. */
export function rankUps(prev: RankId, next: RankId, content: Content): RankId[] {
  const list = ranks(content);
  return list.slice(rankIndex(prev, content) + 1, rankIndex(next, content) + 1).map((r) => r.id);
}

/** 지금 레벨 구간의 경험 막대: 구간 안에서 모은 경험과 다음 레벨까지 필요한 양. 레벨은 계절 끝에 정하므로 into가 need를 넘을 수 있다. */
export function xpProgress(state: GameState, content: Content): { into: number; need: number } {
  return {
    into: state.lord.xp - xpForLevel(state.lord.level, content),
    need: xpToNext(state.lord.level, content),
  };
}

/** 등급 상승 의식의 「새로 열린 것」 한 줄. 숫자가 바뀐 것은 from → to, 새 일은 kind만. */
export type RankUnlock =
  | {
      kind: "generalSlots" | "scouts" | "wars" | "barracksCap" | "moraleBonus";
      from: number;
      to: number;
    }
  | { kind: "kingdomWar" | "siege" | "twoFronts" | "harshTax" | "alliance" }
  /** 그 규모의 왕국에 선포할 수 있게 됨(5단계 T50·T52). 첫 왕국 원정(kingdomWar)이 여는 규모는 빼고. */
  | { kind: "kingdomSize"; size: "minor" | "middle" | "major" }
  /** 군주의 권능 하나(T122). */
  | { kind: "power"; power: PowerId };

/** 이 출신에게 언젠가 열리는 권능. 열리는 순서다. 출신 권능은 제 것 하나만 든다(T126). */
export function powerUnlocks(
  lineage: LineageId,
  content: Content,
): Content["campaign"]["powers"]["unlock"] {
  return content.campaign.powers.unlock.filter(
    (p) => p.lineage === undefined || p.lineage === lineage,
  );
}

const RANK_NUMBERS = ["generalSlots", "scouts", "wars", "barracksCap", "moraleBonus"] as const;

/**
 * prev 등급에서 next 등급으로 오를 때 열린 것(기획서 5장 표). 새 일을 먼저, 숫자를 뒤에.
 * 동시 전쟁이 2가 되면(2개 전선, 5단계 T52) 숫자 줄 대신 새 일로 보인다. 한 번에 3까지 오르면(T105) 둘 다 보인다.
 */
export function rankUnlocks(
  prev: RankId,
  next: RankId,
  lineage: LineageId,
  content: Content,
): RankUnlock[] {
  const a = rankDef(prev, content);
  const b = rankDef(next, content);
  const out: RankUnlock[] = [];
  const firstWar = a.wars === 0 && b.wars > 0;
  if (firstWar) out.push({ kind: "kingdomWar" });
  const crossed = (base: RankId) =>
    !rankAtLeast(prev, base, content) && rankAtLeast(next, base, content);
  // 첫 왕국 원정이 열리는 등급(동시 전쟁이 처음 0보다 큰 등급)의 규모는 kingdomWar 줄이 알린다.
  const warFrom = ranks(content).find((r) => r.wars > 0)?.id;
  const sizes = content.campaign.levels.kingdomSizeRank;
  for (const size of ["minor", "middle", "major"] as const) {
    const base = sizes[size];
    if (base === null || base === warFrom || !crossed(base)) continue;
    out.push({ kind: "kingdomSize", size });
  }
  if (crossed(SIEGE_RANK)) out.push({ kind: "siege" });
  const twoFronts = a.wars < 2 && b.wars >= 2;
  if (twoFronts) out.push({ kind: "twoFronts" });
  if (crossed(content.campaign.conquest.harshTax.rank)) out.push({ kind: "harshTax" });
  if (crossed(content.campaign.alliance.rank)) out.push({ kind: "alliance" });
  for (const p of powerUnlocks(lineage, content)) {
    if (crossed(p.rank)) out.push({ kind: "power", power: p.id });
  }
  for (const kind of RANK_NUMBERS) {
    if (kind === "wars" && twoFronts && b.wars === 2) continue;
    if (b[kind] !== a[kind]) out.push({ kind, from: a[kind], to: b[kind] });
  }
  return out;
}

/** 경험을 더한다. state를 직접 바꾼다(호출하는 쪽이 복사본을 넘긴다). 레벨은 계절 끝에 정한다. */
export function gainXp(state: GameState, amount: number): void {
  state.lord.xp += amount;
}

/**
 * 계절 끝의 경험·레벨·등급 처리. state를 직접 바꾼다.
 * 1. 연대 veteranThreshold 이상인 부대마다 보조금 veteranUnitPerSeason.
 * 2. 누적 경험으로 레벨을 정하고, 레벨로 등급을 정한다. 한 계절에 구간 둘을 넘으면 등급도 둘 오른다.
 */
export function settleLevels(state: GameState, content: Content): void {
  const xp = content.campaign.xp;
  const veterans = state.player.units.filter((u) => u.cohesion >= xp.veteranThreshold).length;
  gainXp(state, veterans * xp.veteranUnitPerSeason);
  applyLevel(state, content);
}

/** 누적 경험으로 레벨과 등급만 다시 정한다(보조금 없이). 평의회 보상(T58)처럼 정산 뒤에 든 경험에 쓴다. */
export function applyLevel(state: GameState, content: Content): void {
  const level = Math.max(state.lord.level, levelForXp(state.lord.xp, content));
  const rank = rankForLevel(level, content);
  state.lord.level = level;
  if (rankAtLeast(rank.id, state.lord.rank, content)) {
    state.lord.rank = rank.id;
  }
}

/** 동시 정찰 수(기획서 5장 표). */
export function scoutLimit(state: GameState, content: Content): number {
  return currentRank(state, content).scouts;
}

/** 장군을 붙일 수 있는 부대 수. */
export function generalSlots(state: GameState, content: Content): number {
  return currentRank(state, content).generalSlots;
}

/** 병영 등급 상한(기획서 20.1절). 시설 건설(T30)이 읽는다. */
export function barracksCap(state: GameState, content: Content): number {
  return currentRank(state, content).barracksCap;
}

/** 왕국에 원정할 수 있는가. 잔불은 동시 전쟁 0이라 던전만 간다. */
export function canWar(state: GameState, content: Content): boolean {
  return currentRank(state, content).wars > 0;
}

/**
 * 동시에 열어 둘 수 있는 원정 수(5단계 T52 「2개 전선」). 등급의 동시 전쟁이고, 던전 원정도 하나를 쓴다.
 * 잔불은 동시 전쟁 0이지만 던전 원정 하나는 간다.
 */
export function frontLimit(state: GameState, content: Content): number {
  return Math.max(1, currentRank(state, content).wars);
}

/** 가혹 징수(5단계 T52)를 고를 수 있는가. */
export function canHarshTax(state: GameState, content: Content): boolean {
  return rankAtLeast(state.lord.rank, content.campaign.conquest.harshTax.rank, content);
}

/**
 * 그 왕국의 규모가 지금 등급에서 열렸는가(5단계 T50): 약소국 흉마귀, 중견국 악마, 강국 대악마.
 * 모르는 왕국은 false.
 */
export function kingdomSizeOpen(state: GameState, kingdomId: string, content: Content): boolean {
  const def = content.kingdoms.find((k) => k.id === kingdomId);
  if (def === undefined) return false;
  const base = content.campaign.levels.kingdomSizeRank[def.size];
  return base !== null && rankAtLeast(state.lord.rank, base, content);
}

/** 공성을 할 수 있는가. 흉마귀는 야전까지만(기획서 5장). 원정에 공성 붙이기(T31)가 읽는다. */
export function canSiege(state: GameState, content: Content): boolean {
  return rankAtLeast(state.lord.rank, SIEGE_RANK, content);
}

/**
 * 왕국과의 싸움에서 한 번이라도 이겼는가(T172). 연대기에서 읽는다.
 * 연대기가 생기기 전부터 이어 온 판은 남은 전투 기록(던전도 섞여 있다)과 영지로도 본다.
 */
export function hasBeatenKingdom(state: GameState): boolean {
  return (
    state.chronicle.events.some((e) => e.kind === "fieldWon") ||
    state.battleHistory.some((b) => b.won && state.kingdoms[b.kingdomId] !== undefined) ||
    Object.keys(state.territories).length > 0
  );
}

/** 변방 던전이 아직 지도에 있는가. 왕국을 처음 이기면 닫힌다(기획서 5장 「등급이 오를 때」, T172). */
export function frontierOpen(state: GameState): boolean {
  return !hasBeatenKingdom(state);
}

/** 등급 오라: 플레이어 전투 입력의 모든 부대(예비대 포함) 시작 사기 보정. */
export function withRankBonus(army: ArmyInput, bonus: number): ArmyInput {
  if (bonus === 0) return army;
  return {
    ...army,
    units: army.units.map((u) => ({ ...u, rankBonus: bonus })),
    ...(army.reserves === undefined
      ? {}
      : { reserves: army.reserves.map((u) => ({ ...u, rankBonus: bonus })) }),
  };
}

/**
 * 개발·측정용: 군주를 그 등급의 첫 레벨로 올린 상태. 게임 규칙이 아니다.
 * 정보 가치 측정(T24)처럼 처음부터 왕국과 싸우는 측정 도구가 쓴다.
 */
export function atRank(state: GameState, rank: RankId, content: Content): GameState {
  const def = rankDef(rank, content);
  return {
    ...state,
    lord: { ...state.lord, rank, level: def.level, xp: xpForLevel(def.level, content) },
  };
}
