import type { Content } from "@content/schema";
import { BATTLE_KINDS, chronicleNo } from "./chronicle";
import { canLead, isSlacking, troopRow } from "./generals";
import type {
  ChronicleEvent,
  ChronicleState,
  ChronicleTenure,
  GameState,
  GeneralState,
  UnitState,
} from "./types";
import { unitAbility } from "./units";

/**
 * 은퇴와 계승(T69, 개선 기획서 I-09): 은퇴 예고, 후임 후보, 장군과 부대의 공동 기록.
 * 읽기만 한다. 은퇴 판정(generals.ts)과 배속 규칙은 그대로이고, 능력 상속은 없다.
 */

export interface RetireOutlook {
  /** 다음 봄에 은퇴할 확률. 0이면 아직 판정이 없다. */
  nextSpring: number;
  /** 은퇴 판정이 시작되는 나이까지 남은 해. 이미 지났으면 0. */
  untilRoll: number;
  /** 반드시 은퇴하는 나이까지 남은 해. */
  untilForced: number;
}

/** 봄에는 나이를 먼저 더하고 판정한다(generals.ts의 ageGeneralList와 같은 차례). */
export function retireOutlook(general: GeneralState, content: Content): RetireOutlook {
  const a = content.campaign.aging;
  const age = general.age + 1;
  return {
    nextSpring: age >= a.forcedRetire ? 1 : age >= a.retireRollFrom ? a.retireChance : 0,
    untilRoll: Math.max(0, a.retireRollFrom - general.age),
    untilForced: Math.max(0, a.forcedRetire - general.age),
  };
}

export interface Successor {
  general: GeneralState;
  /** 그 부대 병종의 주 능력으로 본 장군 능력. 부대 능력에 섞이는 값이다(기획서 7.1절). */
  ability: number;
  /** 장군과 부대의 열이 맞는가. 다르면 부대가 오히려 약해질 수 있다(기획서 7.1절). */
  fits: boolean;
}

/** 지금 맡길 수 있는 장군(은퇴하지 않았고 부대가 없다. 태업 중이면 뺀다). 열이 맞는 장군부터, 그 부대에 맞는 능력이 높은 차례. */
export function successors(state: GameState, unit: UnitState, content: Content): Successor[] {
  const busy = new Set(state.player.units.map((u) => u.generalId));
  const row = troopRow(unit, content);
  return state.player.generals
    .filter((g) => canLead(g, content) && !isSlacking(g, content) && !busy.has(g.id))
    .map((general) => ({
      general,
      ability: unitAbility({ troop: unit.troop, stats: general.stats }, content),
      fits: general.naturalRow === row,
    }))
    .sort(
      (a, b) =>
        Number(b.fits) - Number(a.fits) ||
        b.ability - a.ability ||
        a.general.id.localeCompare(b.general.id),
    );
}

/** 다음으로 성년이 되어 후보에 오를 아이. 같은 해면 모두. */
export function nextAdults(
  state: GameState,
  content: Content,
): { names: string[]; year: number } | undefined {
  const adult = content.campaign.education.adultAge;
  const children = state.children ?? [];
  if (children.length === 0) return undefined;
  const oldest = Math.max(...children.map((c) => c.age));
  return {
    names: children.filter((c) => c.age === oldest).map((c) => c.name),
    year: state.clock.year + (adult - oldest),
  };
}

export interface Succession {
  unit: UnitState;
  /** 다음 봄에 은퇴할 수 있는 지금 지휘관. */
  leaving?: { general: GeneralState; outlook: RetireOutlook };
  /** 은퇴나 전사로 비었고 아직 채우지 않은 자리의 마지막 재임. */
  vacant?: ChronicleTenure;
}

/** 후임을 정할 부대: 지휘관이 곧 은퇴할 수 있거나, 은퇴·전사로 자리가 비었다. 빈 자리가 앞이다. */
export function successions(state: GameState, content: Content): Succession[] {
  const c = state.chronicle;
  const vacant: Succession[] = [];
  const leaving: Succession[] = [];
  for (const unit of state.player.units) {
    if (unit.generalId === undefined) {
      const no = chronicleNo(c, "unit", unit);
      const last = c.tenures.filter((x) => x.unit === no).at(-1);
      if (last?.end === "retired" || last?.end === "fell") vacant.push({ unit, vacant: last });
      continue;
    }
    const general = state.player.generals.find((g) => g.id === unit.generalId);
    if (general === undefined) continue;
    const outlook = retireOutlook(general, content);
    if (outlook.nextSpring > 0) leaving.push({ unit, leaving: { general, outlook } });
  }
  return [...vacant, ...leaving];
}

/** 한 장군이 한 부대를 이끈 기간과, 그동안 함께 치른 왕국과의 전투. */
export interface Command {
  tenure: ChronicleTenure;
  battles: ChronicleEvent[];
}

/** 장군의 지휘 기록(연대기 번호). 은퇴하거나 전사한 뒤에도, 부대가 떠난 뒤에도 남는다. */
export function commandsOf(c: ChronicleState, general: number): Command[] {
  return c.tenures
    .filter((x) => x.general === general)
    .map((tenure) => ({
      tenure,
      battles: c.events.filter(
        (e) =>
          BATTLE_KINDS.has(e.kind) &&
          e.units?.includes(tenure.unit) === true &&
          e.people?.includes(general) === true &&
          within(e.when, tenure),
      ),
    }));
}

function within(when: ChronicleEvent["when"], x: ChronicleTenure): boolean {
  // 계절마다 주의 수가 다를 수 있어 차례대로 견준다.
  const before = (a: typeof when, b: typeof when) =>
    a.year !== b.year
      ? a.year < b.year
      : a.season !== b.season
        ? a.season < b.season
        : a.week < b.week;
  return (
    !(x.from !== undefined && before(when, x.from)) && !(x.to !== undefined && before(x.to, when))
  );
}
