import type { Content } from "@content/schema";
import { createRng } from "@engine/rng";
import { chronicle, syncChronicle } from "./chronicle";
import { interruptCourtship } from "./courtship";
import { awayOnExpedition, openExpeditions } from "./expeditionRoster";
import { finaleOut, independentKingdoms } from "./finale";
import { activeGenerals } from "./generals";
import { homeBattleError } from "./homeBattle";
import { currentLevel } from "./intel";
import { rankAtLeast } from "./levels";
import { addNews } from "./news";
import { fail, ok, type Result } from "./result";
import { isAllied, isOccupied, isTerritory } from "./territory";
import { addThreat, easeThreat } from "./threat";
import type { AllianceState, Clock, GameState, GeneralState, Royal } from "./types";

/**
 * 외교 혼인과 동맹(T148, 기획서 17.3절, 21장, Q-094·Q-095).
 *
 * - 성사: 큰 결정 하나. 충성한 왕자나 성년 자식을 독립국의 성년 왕족과 혼인시킨다. 보낸 사람은 장군 명부에서 빠진다.
 * - 동맹의 효과: 서로 전쟁하지 않는다(territory.ts의 isAdjacent, expedition.ts), 연합군에 들지 않고 남은 독립
 *   왕국으로 세지 않는다(finale.ts), 정보 등급의 하한(intel.ts), 매물(market.ts, world.ts), 위협도.
 * - 파기: 위협도가 오르고, 보낸 사람은 볼모로 잡히거나 죽는다. 한동안 다른 나라도 절반만 응한다.
 * 상대는 스스로 동맹을 깨지 않는다. 동맹국과 이웃의 국경 전투는 그대로 일어나고 우리를 끌어들이지 않는다.
 */

const SEASONS = 4;

function clockSeasons(c: Clock): number {
  return c.year * SEASONS + c.season;
}

/** 동맹을 깬 뒤 다른 나라가 꺼리는 해가 남았는가. 남은 계절 수, 없으면 0. */
export function distrustLeft(state: GameState, content: Content): number {
  const b = state.allianceBroken;
  if (b === undefined) return 0;
  const until = clockSeasons(b.at) + content.campaign.alliance.breakYears * SEASONS;
  return Math.max(0, until - clockSeasons(state.clock));
}

/** 지금 청하면 응할 확률. 조건이 맞으면 늘 응하고, 동맹을 깬 뒤에는 절반이다(Q-101). */
export function allianceChance(state: GameState, content: Content): number {
  return distrustLeft(state, content) > 0 ? content.campaign.alliance.breakMult : 1;
}

/** 예물. 응했을 때만 낸다(Q-101). 강국과는 맺지 않으므로 undefined. */
export function allianceGift(kingdomId: string, content: Content): number | undefined {
  const size = content.kingdoms.find((k) => k.id === kingdomId)?.size;
  return size === undefined || size === "major" ? undefined : content.campaign.alliance.gift[size];
}

/** 외교 혼인이 열리는 등급인가. */
export function allianceOpen(state: GameState, content: Content): boolean {
  return rankAtLeast(state.lord.rank, content.campaign.alliance.rank, content);
}

/**
 * 그 나라와 맺으면 칠 수 있는 독립국이 하나도 남지 않는가. 끝나지 않은 원정이 나간 나라는 곧 정리될 수 있으므로
 * 남은 수에서 뺀다(finaleBlocked와 같은 까닭). 이때 맺으면 최종전 없이 판이 끝나거나 영영 끝나지 않는다.
 */
function wouldLeaveNone(state: GameState, kingdomId: string, content: Content): boolean {
  if (state.ending !== undefined) return false;
  const out = new Set(openExpeditions(state).map((e) => e.targetId));
  return !independentKingdoms(state, content).some((id) => id !== kingdomId && !out.has(id));
}

/** 그 나라와 외교 혼인을 할 수 없는 까닭(사람을 고르기 전). 할 수 있으면 undefined. */
export function allianceBlock(
  state: GameState,
  kingdomId: string,
  content: Content,
): string | undefined {
  const a = content.campaign.alliance;
  if (state.kingdoms[kingdomId] === undefined) return "unknownKingdom";
  if (!allianceOpen(state, content)) return "allianceRank";
  if (isTerritory(state, kingdomId)) return "ownTerritory";
  if (isOccupied(state, kingdomId)) return "occupiedLand";
  const gift = allianceGift(kingdomId, content);
  if (gift === undefined) return "allianceMajor";
  if (state.alliance !== undefined) return "allianceBusy";
  if (openExpeditions(state).some((e) => e.targetId === kingdomId)) return "courtshipAtWar";
  if (state.coalition?.members.includes(kingdomId) === true) return "allianceCoalition";
  if (wouldLeaveNone(state, kingdomId, content)) return "allianceLast";
  if (distrustLeft(state, content) > 0 && state.allianceBroken?.kingdomId === kingdomId) {
    return "allianceBetrayed";
  }
  if (state.lord.threat >= a.threatBelow) return "allianceThreat";
  if (currentLevel(state, kingdomId) < a.minIntel) return "courtshipIntel";
  if (state.tribute < gift) return "notEnoughTribute";
  return undefined;
}

/** 그 사람의 피가 이어진 나라: 왕자는 출신 왕국, 가문의 자식은 어머니의 나라. 모르면 undefined. */
function kinOf(state: GameState, g: GeneralState): string | undefined {
  if (g.origin === "prince") return g.homeland;
  return state.family.find((m) => g.id.startsWith(`${m.id}-c`))?.kingdomId;
}

/** 보낼 수 있는 사람과, 지금 이 나라에 보낼 수 없으면 그 까닭. */
export interface Envoy {
  general: GeneralState;
  block?: "envoyLoyalty" | "envoyKin" | "unitAway";
}

/** 외교 혼인에 보낼 만한 사람: 왕자 장군과 가문의 성년 자식. 다른 장군은 왕족이 상대하지 않는다. */
export function envoys(state: GameState, kingdomId: string, content: Content): Envoy[] {
  return activeGenerals(state.player.generals)
    .filter((g) => g.origin === "prince" || g.origin === "family")
    .map((general): Envoy => {
      const { loyalty } = general;
      if (loyalty !== undefined && loyalty < content.campaign.alliance.minLoyalty) {
        return { general, block: "envoyLoyalty" };
      }
      if (kinOf(state, general) === kingdomId) return { general, block: "envoyKin" };
      const led = state.player.units.find((u) => u.generalId === general.id);
      if (led !== undefined && awayOnExpedition(state, led.id))
        return { general, block: "unitAway" };
      return { general };
    });
}

function royalName(r: Royal): string | undefined {
  return r.profile?.name ?? r.prince?.name;
}

/** 그 사람의 짝이 될 수 있는 왕족인가. 옛 세이브의 자식은 성별을 모를 수 있고, 그때는 가리지 않는다. */
export function canWed(g: GeneralState, prince: boolean): boolean {
  const sex = g.origin === "prince" ? "m" : g.sex;
  return sex === undefined || (sex === "m") !== prince;
}

/** 그 나라에서 그 사람의 짝이 될 수 있는 성년 왕족. */
export function matches(state: GameState, kingdomId: string, g: GeneralState): Royal[] {
  return (state.kingdoms[kingdomId]?.royals ?? []).filter(
    (r) => royalName(r) !== undefined && canWed(g, r.sex === "m"),
  );
}

/** 사람까지 고른 뒤의 검사. */
export function weddingBlock(
  state: GameState,
  kingdomId: string,
  generalId: string,
  royalId: string,
  content: Content,
): string | undefined {
  const block = allianceBlock(state, kingdomId, content);
  if (block !== undefined) return block;
  const envoy = envoys(state, kingdomId, content).find((e) => e.general.id === generalId);
  if (envoy === undefined) return "unknownGeneral";
  if (envoy.block !== undefined) return envoy.block;
  if (!matches(state, kingdomId, envoy.general).some((r) => r.id === royalId)) {
    return "notAdultRoyal";
  }
  return undefined;
}

function tell(
  state: GameState,
  kind: "person" | "war",
  key: string,
  params: Record<string, string>,
): void {
  const c = state.clock;
  addNews(
    state,
    [
      {
        id: `news-${c.year}-${c.season}-${c.week}-alliance-${key}-${state.decisionsLeft}`,
        when: { ...c },
        kind,
        textKey: `news.${kind}.${key}`,
        params,
        confirmed: true,
        wrong: false,
      },
    ],
    c,
  );
}

/** 우리 명부에서 내보낸다. 먼저 부대에서 떼어 내 연대기에 쓰러진 것으로 남지 않게 한다. */
function sendAway(state: GameState, generalId: string): GeneralState {
  const general = state.player.generals.find((g) => g.id === generalId)!;
  for (const u of state.player.units) if (u.generalId === generalId) delete u.generalId;
  syncChronicle(state);
  state.player.generals = state.player.generals.filter((g) => g.id !== generalId);
  return { ...structuredClone(general), adaptWeeksLeft: 0 };
}

/**
 * 외교 혼인을 청한다. 큰 결정은 applyDecision이 센다. state를 직접 바꾼다. 막히면 거부 코드.
 * 거절당하면 결정만 쓰고 예물과 사람은 그대로다. 응했는지는 state.alliance로 안다.
 */
export function proposeAlliance(
  state: GameState,
  kingdomId: string,
  generalId: string,
  royalId: string,
  content: Content,
): string | undefined {
  const block = weddingBlock(state, kingdomId, generalId, royalId, content);
  if (block !== undefined) return block;
  const a = content.campaign.alliance;
  const c = state.clock;
  const rng = createRng(state.rngState).fork(
    `alliance:${c.year}.${c.season}.${c.week}.${state.decisionsLeft}:${kingdomId}`,
  );
  if (!rng.chance(allianceChance(state, content))) {
    tell(state, "person", "allianceRefused", { kingdom: kingdomId });
    return undefined;
  }
  const kingdom = state.kingdoms[kingdomId]!;
  const royal = kingdom.royals.find((r) => r.id === royalId)!;
  const spouse = { id: royal.id, name: royalName(royal)! };
  if (state.courtship?.royalId === royalId) {
    addNews(state, interruptCourtship(state, kingdomId), c);
  }
  kingdom.royals = kingdom.royals.filter((r) => r.id !== royalId);
  const gift = allianceGift(kingdomId, content)!;
  state.tribute -= gift;
  state.log.push({ when: { ...c }, kind: "alliance.gift", amount: -gift });
  const person = sendAway(state, generalId);
  state.alliance = { kingdomId, person, spouse, since: { ...c } };
  easeThreat(state, a.threat, content);
  chronicle(state, "allied", { place: kingdomId, people: [person] });
  syncChronicle(state);
  tell(state, "person", "allianceMade", {
    kingdom: kingdomId,
    name: person.name,
    other: spouse.name,
  });
  return undefined;
}

// ── 파기 ────────────────────────────────────────────────────

/** 동맹을 깰 수 없는 까닭. 깰 수 있으면 undefined. */
export function breakBlock(state: GameState, content: Content): string | undefined {
  if (state.alliance === undefined) return "noAlliance";
  const waiting = homeBattleError(state);
  if (waiting !== undefined) return waiting;
  // 마지막 왕국을 치러 나간 사이에 남은 나라가 늘면 최종전이 최종전이 아니게 된다.
  if (finaleOut(state, content)) return "allianceFinaleOut";
  return undefined;
}

/**
 * 지금 깨면 보낸 사람이 왕좌를 요구할 수 있는가(T149, Q-104). 그 나라에서 햇수를 채웠으면 그렇다.
 * 한 번 배신한 왕조는 멸망만 고를 수 있으므로(19.1절) 요구할 왕좌가 없다.
 */
export function canClaim(state: GameState, content: Content): boolean {
  const al = state.alliance;
  if (al === undefined || state.kingdoms[al.kingdomId]?.betrayed === true) return false;
  return yearsAbroad(al, state.clock) >= content.campaign.conquest.puppet.years;
}

/**
 * 동맹을 깬다. 큰 결정을 쓰지 않는다. 보낸 사람은 볼모로 잡히거나 죽는다.
 * 왕좌를 요구할 수 있으면 살아남아, 그 나라를 점령할 때 왕으로 세울 수 있다(T149).
 */
export function breakAlliance(state: GameState, content: Content): Result<GameState> {
  const block = breakBlock(state, content);
  if (block !== undefined) return fail(block);
  const a = content.campaign.alliance;
  const next = structuredClone(state);
  const { kingdomId, person, spouse } = next.alliance!;
  const c = next.clock;
  const rng = createRng(next.rngState).fork(
    `allianceBroken:${c.year}.${c.season}.${c.week}:${kingdomId}`,
  );
  const claim = canClaim(next, content);
  const held = claim || rng.chance(a.captiveChance);
  delete next.alliance;
  // 짝은 이미 왕족 명단에 없다. 옛 리포트에 남아 구애할 사람처럼 보이지 않게 지운다.
  const snap = next.intel[kingdomId]?.snapshot;
  if (snap !== undefined && snap.level !== 0 && snap.level !== 1) {
    snap.adultPrincesses = snap.adultPrincesses.filter((p) => p.royalId !== spouse.id) as never;
    if (snap.adultPrinces !== undefined)
      snap.adultPrinces = snap.adultPrinces.filter((p) => p.royalId !== spouse.id) as never;
  }
  next.allianceBroken = { kingdomId, at: { ...c } };
  if (held)
    next.captives = [...(next.captives ?? []), { kingdomId, person, ...(claim ? { claim } : {}) }];
  addNews(next, interruptCourtship(next, kingdomId), c);
  chronicle(next, "allianceBroken", { place: kingdomId, people: [person] });
  tell(next, "war", claim ? "allianceClaim" : held ? "allianceCaptive" : "allianceDead", {
    kingdom: kingdomId,
    name: person.name,
  });
  addThreat(next, a.breakThreat, content);
  return ok(next);
}

/** 그 나라의 왕좌를 요구하는 우리 사람(T149). */
export function claimant(state: GameState, kingdomId: string): GeneralState | undefined {
  return state.captives?.find((x) => x.kingdomId === kingdomId && x.claim === true)?.person;
}

/** 볼모로 잡힌 우리 사람. 그 나라를 점령하면 돌아온다(Q-103). state를 직접 바꾼다(conquer). */
export function freeCaptives(state: GameState, kingdomId: string): void {
  const all = state.captives ?? [];
  const king = state.territories[kingdomId]?.king?.id;
  const back = all.filter((x) => x.kingdomId === kingdomId);
  if (back.length === 0) return;
  const left = all.filter((x) => x.kingdomId !== kingdomId);
  if (left.length === 0) delete state.captives;
  else state.captives = left;
  for (const { person } of back) {
    // 왕이 된 사람은 장군으로 돌아오지 않는다(T149).
    if (person.id === king) continue;
    state.player.generals.push(person);
    tell(state, "person", "captiveFreed", { kingdom: kingdomId, name: person.name });
  }
}

/** 해마다 봄: 나가 사는 사람도 나이를 먹는다. state를 직접 바꾼다. */
export function ageAbroad(state: GameState): void {
  if (state.alliance !== undefined) state.alliance.person.age += 1;
  for (const c of state.captives ?? []) c.person.age += 1;
}

/** 보낸 사람이 그 나라에서 산 햇수(찬 해). */
export function yearsAbroad(alliance: AllianceState, now: Clock): number {
  return Math.floor((clockSeasons(now) - clockSeasons(alliance.since)) / SEASONS);
}

export { isAllied };
