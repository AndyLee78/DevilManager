import type { Content } from "@content/schema";
import { BATTLE_KINDS, chronicleNo } from "./chronicle";
import { activeGenerals } from "./generals";
import { commandsOf, successors } from "./succession";
import type { Clock, GameState, GeneralState, NewsItem, UnitState } from "./types";

/** 한 해의 계절 수. 구조 상수다. */
const SEASONS = 4;

function seasonIndex(c: Clock): number {
  return c.year * SEASONS + c.season;
}

/**
 * 이력에서 나오는 사건(T71, 개선 기획서 I-13). 계절 끝에 연대기를 읽어 새 계절의 소식으로 알린다.
 * 이야기만 있다: 능력, 연대, 배속, 무작위를 건드리지 않고 관계 수치도 두지 않는다.
 *
 * 저마다 그 계절에 막 일어난 일이 방아쇠라 같은 일로 두 번 나오지 않는다.
 * - 후임 추천: 이번 봄에 은퇴하며 부대를 내려놓았고, 부대가 없고 열이 맞는 장군이 있다.
 * - 재회: 지난 계절에 장군이 예전에 이끌던 부대로 돌아왔다.
 * - 지휘권 경쟁: 이번 봄에 성년이 된 아이에게 먼저 장군이 된 손위가 있다.
 */
export function historyStories(state: GameState, content: Content): NewsItem[] {
  return [...advice(state, content), ...reunions(state), ...rivalries(state)];
}

function story(state: GameState, key: string, who: number, params: NewsItem["params"]): NewsItem {
  const when = state.clock;
  return {
    id: `news-${when.year}-${when.season}-${key}-${who}`,
    when: { ...when },
    kind: "person",
    textKey: `news.person.${key}`,
    params,
    confirmed: true,
    wrong: false,
  };
}

function unitByNo(state: GameState, no: number): UnitState | undefined {
  return state.player.units.find((u) => chronicleNo(state.chronicle, "unit", u) === no);
}

function generalByNo(state: GameState, no: number): GeneralState | undefined {
  return state.player.generals.find((g) => chronicleNo(state.chronicle, "person", g) === no);
}

function advice(state: GameState, content: Content): NewsItem[] {
  const c = state.chronicle;
  return c.tenures.flatMap((x) => {
    if (x.end !== "retired" || x.to === undefined || seasonIndex(x.to) !== seasonIndex(state.clock))
      return [];
    const unit = unitByNo(state, x.unit);
    const general = generalByNo(state, x.general);
    if (unit === undefined || general === undefined || unit.generalId !== undefined) return [];
    const list = successors(state, unit, content)
      .filter((s) => s.fits)
      .map((s) => s.general);
    // 같은 전투를 지휘한 적이 있는 장군이 먼저다. 없으면 그 부대에 가장 알맞은 장군이다.
    const shared = (g: GeneralState) => {
      const no = chronicleNo(c, "person", g);
      if (no === undefined) return undefined;
      return c.events
        .filter(
          (e) =>
            BATTLE_KINDS.has(e.kind) &&
            e.people?.includes(no) === true &&
            e.people.includes(x.general),
        )
        .at(-1);
    };
    const comrade = list.find((g) => shared(g) !== undefined);
    const heir = comrade ?? list[0];
    if (heir === undefined) return [];
    const params = { name: general.name, unit: unit.name, heir: heir.name };
    const battle = shared(heir);
    return [
      battle === undefined
        ? story(state, "advice", x.general, params)
        : story(state, "adviceComrade", x.general, {
            ...params,
            kingdom: battle.place!,
            year: battle.when.year,
          }),
    ];
  });
}

function reunions(state: GameState): NewsItem[] {
  const c = state.chronicle;
  const last = seasonIndex(state.clock) - 1;
  return c.tenures.flatMap((x) => {
    if (x.to !== undefined || x.from === undefined || seasonIndex(x.from) !== last) return [];
    const unit = unitByNo(state, x.unit);
    const general = generalByNo(state, x.general);
    if (unit === undefined || general === undefined) return [];
    const together = commandsOf(c, x.general).filter(
      ({ tenure }) => tenure.unit === x.unit && tenure.to !== undefined,
    );
    const left = together.at(-1)?.tenure.to;
    // 같은 계절에 뗐다 다시 붙인 것은 재회가 아니다.
    if (left === undefined || seasonIndex(left) >= seasonIndex(x.from)) return [];
    const params = { name: general.name, unit: unit.name };
    const battle = together.flatMap((y) => y.battles).at(-1);
    return [
      battle === undefined
        ? story(state, "reunion", x.general, { ...params, year: left.year })
        : story(state, "reunionBattle", x.general, {
            ...params,
            kingdom: battle.place!,
            year: battle.when.year,
          }),
    ];
  });
}

function rivalries(state: GameState): NewsItem[] {
  const c = state.chronicle;
  const { units } = state.player;
  const grown = c.events
    .filter((e) => e.kind === "grown" && seasonIndex(e.when) === seasonIndex(state.clock))
    .flatMap((e) => e.people ?? []);
  const isNew = new Set(grown);
  const commandOf = (g: GeneralState) => units.find((u) => u.generalId === g.id);
  const elders = activeGenerals(state.player.generals)
    .filter((g) => {
      if (g.origin !== "family") return false;
      const no = chronicleNo(c, "person", g);
      return no === undefined || !isNew.has(no);
    })
    .sort((a, b) => b.age - a.age || a.id.localeCompare(b.id));
  return grown.flatMap((no) => {
    const young = generalByNo(state, no);
    if (young === undefined || commandOf(young) !== undefined) return [];
    const commander = elders.find((g) => commandOf(g) !== undefined);
    if (commander !== undefined) {
      return [
        story(state, "rivalCommand", no, {
          name: young.name,
          elder: commander.name,
          unit: commandOf(commander)!.name,
        }),
      ];
    }
    // 둘 다 부대가 없으면 빈 부대를 두고 겨룬다. 빈 부대가 없으면 겨룰 것이 없다.
    const waiting = elders[0];
    if (waiting === undefined || units.every((u) => u.generalId !== undefined)) return [];
    return [story(state, "rivalFirst", no, { name: young.name, elder: waiting.name })];
  });
}
