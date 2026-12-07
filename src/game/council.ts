import type { AnnualTaskId, Content, SeasonTaskId } from "@content/schema";
import { createRng, type Rng } from "@engine/rng";
import { homeIncome } from "./family";
import { gainXp, generalSlots } from "./levels";
import { fail, ok, type Result } from "./result";
import { territoryIncome } from "./territory";
import type {
  Clock,
  CouncilBase,
  CouncilMark,
  CouncilPerk,
  CouncilState,
  GameState,
} from "./types";

/**
 * 마계 평의회(5단계 T58). 기획서 5.3절, 작업 지시서 5단계 부록 A. 데이터 명세 11.9절.
 * - 계절 과제: 계절 첫머리에 하나 나온다. 받아들이는 절차는 없고(선택적), 계절 끝에 이뤘으면 경험·공물·신임을 준다.
 *   못 이뤄도 벌은 없다.
 * - 연간 과제: 봄 첫머리에 셋이 나오고(위협도·영토 과제는 함께 나온다), 봄 동안 하나(신임 80 이상이면 둘)를 고른다.
 *   그해 겨울 끝에 판정한다. 이루면 큰 경험, 특전 하나, 신임 +10. 못 이루면 신임 −10.
 * - 신임 30 아래: 감찰관이 수입(본거지·영지)의 10%를 걷고, 특전을 받지도 쓰지도 못한다.
 * 과제 판정은 그때의 상태, 과제가 나올 때 적어 둔 기준값(base), 공물 내역, 전투 표시(marks)를 본다.
 * 난수는 게임 rng에서 갈라 쓰고 게임 rng는 그대로다.
 */

/** 출전 수. 구조 상수다. */
const SORTIE = 11;

const FIRST_SEASON = 0;
const LAST_SEASON = 3;

function sameSeason(a: Clock, b: Clock): boolean {
  return a.year === b.year && a.season === b.season;
}

function clampTrust(v: number, content: Content): number {
  return Math.min(content.campaign.council.trust.max, Math.max(0, v));
}

/** 감찰관이 와 있는가(신임 30 아래). 특전도 막힌다. */
export function inspectorActive(state: GameState, content: Content): boolean {
  return state.council.trust < content.campaign.council.trust.inspectorBelow;
}

/** 올해 고를 수 있는 연간 과제 수: 1, 신임 80 이상이면 2. */
export function annualPicks(state: GameState, content: Content): number {
  return state.council.trust >= content.campaign.council.trust.extraPickAt ? 2 : 1;
}

/** 감찰관이 걷는 몫(음수, 0이면 없음). 본거지·영지 수입 × inspectorCut, 내림. */
export function inspectorCut(state: GameState, content: Content): number {
  if (!inspectorActive(state, content)) return 0;
  const income =
    homeIncome(state, content) + territoryIncome(state, content).reduce((a, [, v]) => a + v, 0);
  return -Math.floor(Math.max(0, income) * content.campaign.council.inspectorCut);
}

/** 쓸 수 있는 특전인가(가지고 있고 감찰관이 없다). */
export function perkReady(state: GameState, perk: CouncilPerk, content: Content): boolean {
  return state.council.perks.includes(perk) && !inspectorActive(state, content);
}

/** 특전 하나를 쓴다(있으면 하나 지운다). state를 직접 바꾼다. */
export function consumePerk(state: GameState, perk: CouncilPerk): void {
  const i = state.council.perks.indexOf(perk);
  if (i >= 0) state.council.perks.splice(i, 1);
}

/** 새 게임과 세이브 이전의 평의회 시작값. 과제는 아직 없다. */
export function initialCouncil(content: Content): CouncilState {
  return {
    trust: content.campaign.council.trust.start,
    season: null,
    offer: [],
    annual: [],
    perks: [],
    marks: [],
    last: [],
  };
}

/** 전투 표시를 남긴다(expedition.ts). 연간 과제·계절 과제 판정에 쓴다. */
export function markCouncil(state: GameState, mark: CouncilMark): void {
  state.council.marks.push({ mark, when: { ...state.clock } });
}

// ── 과제 뽑기 ──────────────────────────────────────────────────

function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[rng.int(0, items.length - 1)]!;
}

function vassalIds(state: GameState): string[] {
  return Object.values(state.territories)
    .filter((t) => t.status === "vassal")
    .map((t) => t.kingdomId)
    .sort();
}

function seasonBase(state: GameState, content: Content): CouncilBase {
  const g = content.campaign.council.goals;
  const unrest: Record<string, number> = {};
  for (const id of vassalIds(state)) unrest[id] = state.territories[id]!.unrest ?? 0;
  return {
    below60: state.player.units.filter((u) => u.cohesion < g.cohesion60).map((u) => u.id),
    unrest,
  };
}

function annualBase(state: GameState): CouncilBase {
  return {
    territories: Object.keys(state.territories).length,
    vassals: vassalIds(state),
    familyGenerals: state.player.generals.filter((x) => x.origin === "family").map((x) => x.id),
  };
}

/**
 * 연간 과제 offer개를 뽑는다. 짝(위협도·영토)은 한 덩어리로 세어 함께 나오고, 자리가 하나만 남았으면 건너뛴다.
 */
export function drawAnnual(rng: Rng, content: Content): AnnualTaskId[] {
  const a = content.campaign.council.annual;
  const units: AnnualTaskId[][] = [
    ...a.tasks.filter((t) => !a.pair.includes(t)).map((t) => [t]),
    [...a.pair],
  ];
  const out: AnnualTaskId[] = [];
  while (out.length < a.offer && units.length > 0) {
    const [u] = units.splice(rng.int(0, units.length - 1), 1);
    if (out.length + u!.length <= a.offer) out.push(...u!);
  }
  return out;
}

/**
 * 계절 첫머리: 계절 과제를 뽑고 기준값을 적는다. 봄이면 연간 과제 셋을 내고 지난해의 고른 과제와 표시를 비운다.
 * 속국이 없으면 calmVassal은 뽑지 않는다(TODO(Q-035)). state를 직접 바꾼다. 새 게임과 endSeason이 부른다.
 */
export function openCouncilSeason(state: GameState, content: Content): void {
  const c = state.clock;
  const co = state.council;
  const root = createRng(state.rngState);
  if (c.season === FIRST_SEASON) {
    co.offer = drawAnnual(root.fork(`councilYear:${c.year}`), content);
    co.annual = [];
    co.marks = co.marks.filter((m) => m.when.year >= c.year);
  }
  const tasks = content.campaign.council.season.tasks.filter(
    (t) => t !== "calmVassal" || vassalIds(state).length > 0,
  );
  const id = pick(root.fork(`council:${c.year}.${c.season}`), tasks);
  co.season = { id, base: seasonBase(state, content) };
}

/** 연간 과제를 고른다. 봄에만, 제시된 것 중에서, 고를 수 있는 수까지. 큰 결정을 쓰지 않는다. */
export function chooseAnnual(
  state: GameState,
  id: AnnualTaskId,
  content: Content,
): Result<GameState> {
  const co = state.council;
  if (state.clock.season !== FIRST_SEASON) return fail("councilNotSpring");
  if (!co.offer.includes(id)) return fail("councilNotOffered");
  if (co.annual.some((a) => a.id === id)) return fail("councilChosen");
  if (co.annual.length >= annualPicks(state, content)) return fail("councilChoiceDone");
  const next = structuredClone(state);
  next.council.annual.push({ id, base: annualBase(next) });
  return ok(next);
}

// ── 판정 ──────────────────────────────────────────────────────

function marked(state: GameState, mark: CouncilMark, when: (c: Clock) => boolean): boolean {
  return state.council.marks.some((m) => m.mark === mark && when(m.when));
}

function loggedThisSeason(state: GameState, kind: string, c: Clock): boolean {
  return state.log.some((e) => e.kind === kind && sameSeason(e.when, c));
}

/** 이번 계절에 새로 찍힌 리포트. */
function freshReports(state: GameState, c: Clock) {
  return Object.values(state.intel).filter((r) => sameSeason(r.takenAt, c));
}

/**
 * 계절 과제를 이뤘는가. before는 계절 끝 처리 전(플레이어가 둔 그대로), after는 처리 뒤(시계는 아직 그 계절)다.
 */
export function seasonTaskDone(
  id: SeasonTaskId,
  base: CouncilBase,
  before: GameState,
  after: GameState,
  content: Content,
): boolean {
  const g = content.campaign.council.goals;
  const c = after.clock;
  const thisSeason = (w: Clock) => sameSeason(w, c);
  switch (id) {
    case "scout3":
      return freshReports(after, c).some((r) => r.takenLevel >= g.scout3);
    case "scoutTwo":
      return freshReports(after, c).length >= g.scoutTwo;
    case "dungeonClear":
      return marked(after, "dungeonClear", thisSeason);
    case "fieldWin":
      return marked(after, "fieldWin", thisSeason);
    case "cleanWin":
      return marked(after, "cleanWin", thisSeason);
    case "cohesion60":
      return after.player.units.some(
        (u) => (base.below60 ?? []).includes(u.id) && u.cohesion >= g.cohesion60,
      );
    case "foundUnit":
      return loggedThisSeason(after, "found.unit", c);
    case "buyUnit":
      return loggedThisSeason(after, "market.buy", c);
    case "sellUnit":
      return loggedThisSeason(after, "market.sell", c);
    case "cutSupply":
      return Object.values(after.kingdoms).some(
        (k) => k.supplyCutUntil !== undefined && sameSeason(k.supplyCutUntil, c),
      );
    case "calmVassal":
      return Object.entries(base.unrest ?? {}).some(([k, was]) => {
        const t = after.territories[k];
        return t?.status === "vassal" && was - (t.unrest ?? 0) >= g.calmVassal;
      });
    case "trainAll": {
      const cells = Object.values(before.player.formation.cells).filter(
        (x): x is string => x !== undefined,
      );
      return (
        cells.length >= SORTIE &&
        cells.every((id) => before.player.units.find((u) => u.id === id)?.drill != null)
      );
    }
  }
}

/** 한 해 내내 지켜야 하는 과제를 이 계절에 지켰는가(lowThreat, fullSlots). 그 밖의 과제는 true. */
function annualHeld(id: AnnualTaskId, before: GameState, after: GameState, content: Content) {
  const g = content.campaign.council.goals;
  switch (id) {
    case "lowThreat":
      return after.lord.threat < g.lowThreat;
    case "fullSlots":
      return (
        before.player.units.filter((u) => u.generalId !== undefined).length >=
        generalSlots(before, content)
      );
    default:
      return true;
  }
}

/** 연간 과제를 이뤘는가(그해 겨울 끝). failed는 annualHeld가 한 번이라도 거짓이었는가. */
export function annualTaskDone(
  id: AnnualTaskId,
  base: CouncilBase,
  failed: boolean,
  after: GameState,
  content: Content,
): boolean {
  const g = content.campaign.council.goals;
  const year = after.clock.year;
  switch (id) {
    case "vassalSea":
      return vassalIds(after).some(
        (k) =>
          !(base.vassals ?? []).includes(k) &&
          content.kingdoms.find((d) => d.id === k)?.cultures.includes(g.seaCulture) === true,
      );
    case "twoVeterans":
      return after.player.units.filter((u) => u.cohesion >= g.veteranCohesion).length >= g.veterans;
    case "adultGeneral":
      return after.player.generals.some(
        (x) => x.origin === "family" && !(base.familyGenerals ?? []).includes(x.id),
      );
    case "newTerritory":
      return Object.keys(after.territories).length > (base.territories ?? 0);
    case "marriage":
      return after.family.some((m) => m.marriedAt?.year === year);
    case "middleWin":
      return marked(after, "middleWin", (w) => w.year === year);
    case "treasury":
      return after.tribute >= g.treasury;
    case "lowThreat":
    case "fullSlots":
      return !failed;
  }
}

function reward(state: GameState, tribute: number): void {
  if (tribute === 0) return;
  state.log.push({ when: { ...state.clock }, kind: "council.reward", amount: tribute });
  state.tribute += tribute;
}

/**
 * 계절 끝 판정. after(= endSeason의 next, 시계는 아직 그 계절)를 직접 바꾼다.
 * 계절 과제를 판정하고, 고른 연간 과제의 「한 해 유지」를 확인하고, 겨울이면 연간 과제를 판정한다.
 */
export function judgeCouncil(before: GameState, after: GameState, content: Content): void {
  const co = after.council;
  const cc = content.campaign.council;
  co.last = [];
  if (co.season !== null) {
    const done = seasonTaskDone(co.season.id, co.season.base, before, after, content);
    co.last.push({ kind: "season", id: co.season.id, done });
    if (done) {
      gainXp(after, cc.season.xp);
      reward(after, cc.season.tribute);
      co.trust = clampTrust(co.trust + cc.season.trust, content);
    }
    co.season = null;
  }
  for (const a of co.annual) {
    if (!annualHeld(a.id, before, after, content)) a.failed = true;
  }
  if (after.clock.season !== LAST_SEASON) return;
  const rng = createRng(after.rngState).fork(`councilPerk:${after.clock.year}`);
  for (const a of co.annual) {
    const done = annualTaskDone(a.id, a.base, a.failed === true, after, content);
    co.last.push({ kind: "annual", id: a.id, done });
    if (done) {
      gainXp(after, cc.annual.xp);
      co.trust = clampTrust(co.trust + cc.annual.trust, content);
      // 특전: 감찰관이 와 있으면 받지 못한다(신임을 올린 뒤에 본다).
      if (!inspectorActive(after, content)) co.perks.push(pick(rng, cc.perks));
    } else {
      co.trust = clampTrust(co.trust + cc.annual.failTrust, content);
    }
  }
  co.annual = [];
  co.offer = [];
}
