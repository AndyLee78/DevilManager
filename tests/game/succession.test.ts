import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { createRng } from "@engine/rng";
import { assignGeneral } from "@game/barracks";
import { chronicleBattle, chronicleName, chronicleNo, syncChronicle } from "@game/chronicle";
import { ageGeneralList } from "@game/generals";
import { atRank } from "@game/levels";
import { sellUnit } from "@game/market";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import { troopRow } from "@game/generals";
import { commandsOf, nextAdults, retireOutlook, successions, successors } from "@game/succession";
import type { GameState } from "@game/types";
import { unitAbility } from "@game/units";
import { RosterScreen } from "@ui/campaign/RosterScreen";

/** T69(개선 기획서 I-09): 은퇴와 계승. */

const content = loadContent();
const aging = content.campaign.aging;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function start(): GameState {
  const s = atRank(newGame(3, content), "demon", content);
  delete s.prologue;
  return s;
}

/** 첫 부대를 첫 장군이 이끌고, 에델과 야전을 치른 뒤 한 해가 지난다. 장군은 강제 은퇴 나이가 된다. */
function retired(): { s: GameState; unitId: string; generalId: string } {
  const s0 = start();
  const unitId = s0.player.units[0]!.id;
  const generalId = s0.player.generals[0]!.id;
  let s = must(assignGeneral(s0, unitId, generalId, content));
  chronicleBattle(s, s, "fieldWon", "edel", new Set([unitId]));
  s.player.generals[0]!.age = aging.forcedRetire - 1;
  const year = s.clock.year;
  while (s.clock.year === year) s = endSeason(s, content);
  return { s, unitId, generalId };
}

describe("은퇴 예고", () => {
  it("알린 확률이 다음 봄의 실제 판정과 같다", () => {
    const base = start().player.generals[0]!;
    for (const age of [30, 43, 44, 50, 53, 54]) {
      const p = retireOutlook({ ...base, age }, content).nextSpring;
      const runs = 2000;
      let n = 0;
      const root = createRng(7);
      for (let i = 0; i < runs; i += 1) {
        const g = structuredClone({ ...base, age });
        ageGeneralList([g], [], content, root.fork(`r${i}`));
        if (g.retired) n += 1;
      }
      if (p === 0 || p === 1) expect(n / runs, String(age)).toBe(p);
      else expect(Math.abs(n / runs - p), String(age)).toBeLessThan(0.04);
    }
    expect(retireOutlook({ ...base, age: 44 }, content).nextSpring).toBe(aging.retireChance);
    expect(retireOutlook({ ...base, age: 54 }, content)).toEqual({
      nextSpring: 1,
      untilRoll: 0,
      untilForced: 1,
    });
  });

  it("지휘관이 판정 나이에 닿기 전에는 목록에 없고, 닿으면 오른다", () => {
    const s0 = start();
    const s = must(assignGeneral(s0, s0.player.units[0]!.id, s0.player.generals[0]!.id, content));
    s.player.generals[0]!.age = aging.retireRollFrom - 2;
    expect(successions(s, content)).toEqual([]);
    s.player.generals[0]!.age = aging.retireRollFrom - 1;
    expect(successions(s, content).map((x) => x.leaving?.general.id)).toEqual([
      s.player.generals[0]!.id,
    ]);
  });
});

describe("후임 후보", () => {
  it("부대가 없는 현역 장군만, 열이 맞는 장군부터 그 병종의 능력이 높은 차례로(T186)", () => {
    const { s, unitId, generalId } = retired();
    const unit = s.player.units.find((u) => u.id === unitId)!;
    const list = successors(s, unit, content);
    expect(list.map((x) => x.general.id)).not.toContain(generalId);
    expect(list.length).toBeGreaterThan(0);
    for (const x of list) {
      expect(x.general.retired).toBe(false);
      expect(x.ability).toBe(unitAbility({ troop: unit.troop, stats: x.general.stats }, content));
    }
    const row = troopRow(unit, content);
    expect(list.map((x) => x.fits)).toEqual(list.map((x) => x.general.naturalRow === row));
    expect(list).toEqual(
      [...list].sort((a, b) => Number(b.fits) - Number(a.fits) || b.ability - a.ability),
    );

    const other = s.player.units.find((u) => u.id !== unitId)!;
    const first = list[0]!.general.id;
    const busy = must(assignGeneral(s, other.id, first, content));
    expect(successors(busy, unit, content).map((x) => x.general.id)).not.toContain(first);
  });

  it("다음으로 성년이 될 아이와 해", () => {
    const s = start();
    expect(nextAdults(s, content)).toBeUndefined();
    const kid = (name: string, age: number) => ({ name, age }) as never;
    s.children = [kid("큰아이", 15), kid("작은아이", 4)];
    const { adultAge } = content.campaign.education;
    expect(nextAdults(s, content)).toEqual({
      names: ["큰아이"],
      year: s.clock.year + adultAge - 15,
    });
  });
});

describe("공동 기록", () => {
  it("은퇴 뒤 빈 자리에 전임 장군과 주요 전투가 남고, 후임을 정하면 목록에서 빠진다", () => {
    const { s, unitId, generalId } = retired();
    const row = successions(s, content).find((x) => x.unit.id === unitId)!;
    expect(row.vacant?.end).toBe("retired");
    const g = s.player.generals.find((x) => x.id === generalId)!;
    expect(chronicleName(s.chronicle, row.vacant!.general)).toBe(g.name);
    const [command] = commandsOf(s.chronicle, row.vacant!.general);
    expect(command!.battles.map((e) => [e.kind, e.place])).toEqual([["fieldWon", "edel"]]);

    const unit = s.player.units.find((u) => u.id === unitId)!;
    const heir = successors(s, unit, content)[0]!.general;
    const next = must(assignGeneral(s, unitId, heir.id, content));
    expect(successions(next, content).some((x) => x.unit.id === unitId)).toBe(false);
    // 전임의 전투는 후임의 기록이 되지 않고, 전임의 기록은 그대로다.
    const heirNo = chronicleNo(next.chronicle, "person", heir)!;
    expect(commandsOf(next.chronicle, heirNo).flatMap((x) => x.battles)).toEqual([]);
    expect(commandsOf(next.chronicle, row.vacant!.general)[0]!.battles).toHaveLength(1);
  });

  it("떼어 낸 자리는 계승이 아니다", () => {
    const s0 = start();
    const id = s0.player.units[0]!.id;
    let s = must(assignGeneral(s0, id, s0.player.generals[0]!.id, content));
    s = endSeason(s, content);
    s = must(assignGeneral(s, id, null, content));
    syncChronicle(s);
    expect(successions(s, content).some((x) => x.unit.id === id)).toBe(false);
  });

  it("부대를 팔고 저장했다 불러와도 은퇴 장군의 지휘 기록이 남는다", () => {
    const { s: s0, unitId, generalId } = retired();
    const name = s0.player.units.find((u) => u.id === unitId)!.name;
    const sold = must(sellUnit(s0, unitId, content));
    const s = must(parseSave(serializeGame(sold), content));
    const g = s.player.generals.find((x) => x.id === generalId)!;
    const [command] = commandsOf(s.chronicle, chronicleNo(s.chronicle, "person", g)!);
    expect(chronicleName(s.chronicle, command!.tenure.unit)).toBe(name);
    expect(command!.battles).toHaveLength(1);
  });
});

describe("명부 화면", () => {
  it("빈 자리, 후보, 공동 기록과 은퇴 장군의 지휘 기록이 보인다", () => {
    const { s, generalId } = retired();
    const html = renderToStaticMarkup(createElement(RosterScreen, { game: s }));
    const name = s.player.generals.find((g) => g.id === generalId)!.name;
    expect(html).toContain(t("ui.succession.vacant.retired", { name }));
    expect(html).toContain(t("ui.succession.shared"));
    expect(html.slice(html.indexOf("roster-retired"))).toContain(t("ui.succession.record"));
    expect(html).toContain(t("chronicle.fieldWon", { place: t("kingdom.edel") }));
    const calm = renderToStaticMarkup(createElement(RosterScreen, { game: start() }));
    expect(calm).toContain(t("ui.succession.none", { age: aging.retireRollFrom }));
  });
});
