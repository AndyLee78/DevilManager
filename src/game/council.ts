import type { AnnualTaskId, Content } from "@content/schema";
import { createRng, type Rng } from "@engine/rng";
import { gainXp, generalSlots, rankAtLeast } from "./levels";
import { fail, ok, type Result } from "./result";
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
 * 계절 과제와 신임(감찰관)은 T73에서 없앴다(Q-041).
 * - 연간 과제: 봄 첫머리에 셋이 나오고(위협도·영토 과제는 함께 나온다), 봄 동안 하나를 고른다.
 *   그해 겨울 끝에 판정한다. 이루면 큰 경험과 특전 하나. 못 이뤄도 벌은 없다.
 * 과제 판정은 그때의 상태, 과제를 고를 때 적어 둔 기준값(base), 전투 표시(marks)를 본다.
 * 난수는 게임 rng에서 갈라 쓰고 게임 rng는 그대로다.
 */

/** 해마다 고르는 연간 과제 수. 구조 상수다. */
export const ANNUAL_PICKS = 1;

const FIRST_SEASON = 0;
const LAST_SEASON = 3;

/** 가지고 있는 특전인가. */
export function perkReady(state: GameState, perk: CouncilPerk): boolean {
  return state.council.perks.includes(perk);
}

/** 받을 수 있는 특전. 「권능 한 번 더」(T121)는 하나 더 쓸 권능이 열린 뒤에만 나온다. */
function perkPool(state: GameState, content: Content): CouncilPerk[] {
  const { unlock, uses } = content.campaign.powers;
  const open = unlock.filter((p) => rankAtLeast(state.lord.rank, p.rank, content)).length;
  return content.campaign.council.perks.filter((p) => p !== "extraPower" || open > uses.base);
}

/** 특전 하나를 쓴다(있으면 하나 지운다). state를 직접 바꾼다. */
export function consumePerk(state: GameState, perk: CouncilPerk): void {
  const i = state.council.perks.indexOf(perk);
  if (i >= 0) state.council.perks.splice(i, 1);
}

/** 새 게임의 평의회 시작값. 과제는 아직 없다. */
export function initialCouncil(): CouncilState {
  return {
    offer: [],
    annual: [],
    perks: [],
    marks: [],
    last: [],
  };
}

/** 전투 표시를 남긴다(expedition.ts). 연간 과제 판정에 쓴다. */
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

function annualBase(state: GameState): CouncilBase {
  return {
    territories: Object.keys(state.territories).length,
    vassals: vassalIds(state),
    familyGenerals: state.player.generals.filter((x) => x.origin === "family").map((x) => x.id),
  };
}

/**
 * 연간 과제 offer개를 뽑는다. 짝(위협도·영토)은 한 덩어리로 세어 함께 나오고, 자리가 하나만 남았으면 건너뛴다.
 * without에 든 과제는 뽑지 않는다. 짝의 하나가 빠지면 남은 하나만 나온다.
 */
export function drawAnnual(
  rng: Rng,
  content: Content,
  without: readonly AnnualTaskId[] = [],
): AnnualTaskId[] {
  const a = content.campaign.council.annual;
  const units: AnnualTaskId[][] = [
    ...a.tasks.filter((t) => !a.pair.includes(t)).map((t) => [t]),
    [...a.pair],
  ]
    .map((u) => u.filter((t) => !without.includes(t)))
    .filter((u) => u.length > 0);
  const out: AnnualTaskId[] = [];
  while (out.length < a.offer && units.length > 0) {
    const [u] = units.splice(rng.int(0, units.length - 1), 1);
    if (out.length + u!.length <= a.offer) out.push(...u!);
  }
  return out;
}

/**
 * 봄 첫머리: 연간 과제 셋을 내고 지난해의 고른 과제와 표시를 비운다. 다른 계절에는 아무 일도 없다.
 * state를 직접 바꾼다. 새 게임과 endSeason이 부른다.
 */
export function openCouncilYear(state: GameState, content: Content): void {
  const c = state.clock;
  if (c.season !== FIRST_SEASON) return;
  const co = state.council;
  // 위협도는 해마다 봄에만 준다. 봄에 이미 목표 이상이면 한 해 내내 지킬 수 없다(T112).
  const lost: AnnualTaskId[] =
    state.lord.threat >= content.campaign.council.goals.lowThreat ? ["lowThreat"] : [];
  co.offer = drawAnnual(createRng(state.rngState).fork(`councilYear:${c.year}`), content, lost);
  co.annual = [];
  co.marks = co.marks.filter((m) => m.when.year >= c.year);
}

/** 지금 더 고를 수 있는 연간 과제 수. 봄이 아니면 0. */
export function annualPicksLeft(state: GameState): number {
  const co = state.council;
  if (state.clock.season !== FIRST_SEASON) return 0;
  return Math.min(
    ANNUAL_PICKS - co.annual.length,
    co.offer.filter((id) => !co.annual.some((a) => a.id === id)).length,
  );
}

/** 연간 과제를 고른다. 봄에만, 제시된 것 중에서 하나. 큰 결정을 쓰지 않는다. */
export function chooseAnnual(state: GameState, id: AnnualTaskId): Result<GameState> {
  const co = state.council;
  if (state.clock.season !== FIRST_SEASON) return fail("councilNotSpring");
  if (!co.offer.includes(id)) return fail("councilNotOffered");
  if (co.annual.some((a) => a.id === id)) return fail("councilChosen");
  if (co.annual.length >= ANNUAL_PICKS) return fail("councilChoiceDone");
  const next = structuredClone(state);
  next.council.annual.push({ id, base: annualBase(next) });
  return ok(next);
}

// ── 판정 ──────────────────────────────────────────────────────

function marked(state: GameState, mark: CouncilMark, when: (c: Clock) => boolean): boolean {
  return state.council.marks.some((m) => m.mark === mark && when(m.when));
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

/**
 * 계절 끝 판정. after(= endSeason의 next, 시계는 아직 그 계절)를 직접 바꾼다.
 * 고른 연간 과제의 「한 해 유지」를 확인하고, 겨울이면 연간 과제를 판정한다.
 */
export function judgeCouncil(before: GameState, after: GameState, content: Content): void {
  const co = after.council;
  const cc = content.campaign.council;
  co.last = [];
  for (const a of co.annual) {
    if (!annualHeld(a.id, before, after, content)) a.failed = true;
  }
  if (after.clock.season !== LAST_SEASON) return;
  const rng = createRng(after.rngState).fork(`councilPerk:${after.clock.year}`);
  for (const a of co.annual) {
    const done = annualTaskDone(a.id, a.base, a.failed === true, after, content);
    co.last.push({ id: a.id, done });
    if (!done) continue;
    gainXp(after, cc.annual.xp);
    co.perks.push(pick(rng, perkPool(after, content)));
  }
  co.annual = [];
  co.offer = [];
}
