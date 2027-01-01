import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { createRng } from "@engine/rng";
import { autoRun } from "@game/autoplay";
import { assignGeneral } from "@game/barracks";
import { advanceWeek, declareExpedition, startExpeditionBattle } from "@game/expedition";
import { seasonForecast } from "@game/forecast";
import {
  ageAllGenerals,
  applyGeneralDeaths,
  awakeningRoll,
  rollAwakenings,
  tickAdaptation,
} from "@game/generals";
import { projectReport } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { endSeason, setDrill } from "@game/season";
import type { GameState, GeneralState } from "@game/types";
import { generalAbility, generalFromAbility, unitAbility } from "@game/units";

/** 3단계 T29: 장군 노화, 은퇴, 적응, 사망, 각성. 기획서 6.1, 6.2, 7.1절. */

const content = loadContent();
const aging = content.campaign.aging;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 확률을 바꾼 콘텐츠(판정 결과를 고정해 효과만 본다). */
function withAwakening(chance: number): Content {
  const c = structuredClone(content);
  c.campaign.awakening.chance = chance;
  return c;
}

const PHYSICAL = new Set<string>(aging.physicalStats);

describe("노화와 은퇴 (기획서 6.2절)", () => {
  it("30세 가신 하나를 30년 늙히면 35세부터 신체 능력만 떨어지고, 55세가 되기 전에 반드시 은퇴한다(시드 100개)", () => {
    const retiredAt: number[] = [];
    for (let seed = 1; seed <= 100; seed += 1) {
      const s = newGame(seed, content);
      s.player.generals = [{ ...s.player.generals[0]!, age: 30 }];
      const start = structuredClone(s.player.generals[0]!);
      let prev = structuredClone(start);
      for (let year = 1; year <= 30; year += 1) {
        ageAllGenerals(s, content, createRng(seed).fork(`aging:${year}`));
        const g = s.player.generals[0]!;
        if (g.retired) {
          if (!prev.retired) retiredAt.push(g.age);
          prev = structuredClone(g);
          continue;
        }
        expect(g.age).toBe(start.age + year);
        const drop =
          g.age >= aging.decline2From
            ? aging.decline2
            : g.age >= aging.declineFrom
              ? aging.decline1
              : 0;
        for (const [stat, v] of Object.entries(g.stats)) {
          const before = prev.stats[stat as keyof typeof g.stats];
          expect(v).toBeCloseTo(PHYSICAL.has(stat) ? Math.max(0, before - drop) : before, 9);
        }
        expect(g.lead).toBe(start.lead);
        expect(g.neg).toBe(start.neg);
        prev = structuredClone(g);
      }
      const g = s.player.generals[0]!;
      expect(g.retired).toBe(true);
      expect(g.age).toBeLessThanOrEqual(aging.forcedRetire);
    }
    expect(retiredAt).toHaveLength(100);
    expect(Math.min(...retiredAt)).toBeGreaterThanOrEqual(aging.retireRollFrom);
    expect(Math.max(...retiredAt)).toBe(aging.forcedRetire);
    // 45~54세에 해마다 20%라, 대부분은 55세 전에 은퇴한다.
    expect(retiredAt.filter((a) => a < aging.forcedRetire).length).toBeGreaterThan(70);
  });

  it("신체 능력은 0 아래로 내려가지 않는다", () => {
    const s = newGame(1, content);
    const g = s.player.generals[0]!;
    g.age = 44;
    g.stats.hp = 1;
    ageAllGenerals(s, content, createRng(1));
    expect(g.stats.hp).toBe(0);
  });

  it("은퇴하면 부대에서 떨어지고 연대는 그대로다. 봉급, 배속, 리포트에서 빠진다", () => {
    const s = must(assignGeneral(newGame(2, content), "p-u1", "p-g1", content));
    const coh = s.player.units[0]!.cohesion;
    s.player.generals[0]!.age = aging.forcedRetire - 1;
    ageAllGenerals(s, content, createRng(2));
    expect(s.player.generals[0]!.retired).toBe(true);
    expect(s.player.units[0]!.generalId).toBeUndefined();
    expect(s.player.units[0]!.cohesion).toBe(coh);
    expect(assignGeneral(s, "p-u2", "p-g1", content)).toEqual({
      ok: false,
      error: "generalRetired",
    });
    const salary = seasonForecast(s, content).lines.find((l) => l.kind === "upkeep.salary")!;
    expect(salary.count).toBe(1);

    const k = s.kingdoms.edel!;
    const kg = k.generals[0]!;
    kg.age = aging.forcedRetire - 1;
    ageAllGenerals(s, content, createRng(3));
    expect(kg.retired).toBe(true);
    expect(k.units.some((u) => u.generalId === kg.id)).toBe(false);
    const view = projectReport(k, 4, content, createRng(4));
    if (view.level !== 4) throw new Error("level");
    expect(view.generals.some((g) => g.name === kg.name)).toBe(false);
    expect(view.exact.generals.some((g) => g.id === kg.id)).toBe(false);
  });

  it("세월 넘기기: 나이는 봄 계절 턴 시작에만 한 살씩 오르고, 왕국 장군도 늙는다", () => {
    const s0 = newGame(5, content);
    const r = autoRun(s0, 9, "idle", content);
    const ages = (s: GameState) => s.player.generals.map((g) => g.age);
    const years = r.state.clock.year - s0.clock.year;
    expect(years).toBe(2);
    expect(ages(r.state)).toEqual(ages(s0).map((a) => a + years));
    const k0 = s0.kingdoms.edel!.generals[0]!;
    expect(r.state.kingdoms.edel!.generals.find((g) => g.id === k0.id)!.age).toBe(k0.age + years);
  });
});

describe("적응 (기획서 7.1절)", () => {
  function assigned(seed = 1): GameState {
    return must(assignGeneral(newGame(seed, content), "p-u1", "p-g1", content));
  }

  it("배속하면 연대 −12, 적응 12주", () => {
    const s0 = newGame(1, content);
    const s = assigned();
    expect(s.player.units[0]!.cohesion).toBe(
      Math.max(0, s0.player.units[0]!.cohesion + content.campaign.roster.assignGeneralCoh),
    );
    expect(s.player.generals[0]!.adaptWeeksLeft).toBe(content.campaign.attach.adaptWeeks);
  });

  it("주마다 1씩, 합동 훈련 중이면 2씩 준다. 원정에 나간 주는 합동 훈련이 없다", () => {
    const plain = assigned();
    tickAdaptation(plain, 5, new Set(), content);
    expect(plain.player.generals[0]!.adaptWeeksLeft).toBe(7);

    const joint = must(setDrill(assigned(), "p-u1", "joint", content));
    tickAdaptation(joint, 5, new Set(), content);
    expect(joint.player.generals[0]!.adaptWeeksLeft).toBe(2);
    tickAdaptation(joint, 5, new Set(), content);
    expect(joint.player.generals[0]!.adaptWeeksLeft).toBe(0);

    const away = must(setDrill(assigned(), "p-u1", "joint", content));
    tickAdaptation(away, 5, new Set(["p-u1"]), content);
    expect(away.player.generals[0]!.adaptWeeksLeft).toBe(7);
  });

  it("원정 주는 주마다, 계절 끝에는 남은 주만 센다(합동 훈련이어도 원정 주는 1)", () => {
    let s = must(setDrill(assigned(3), "p-u1", "joint", content));
    const units = Object.values(s.player.formation.cells) as string[];
    s = must(declareExpedition(s, { kind: "dungeon", id: "ruinedWatch" }, units, [], content));
    s = must(advanceWeek(s, "continue", content));
    s = must(advanceWeek(s, "continue", content));
    const left = (x: GameState) => x.player.generals.find((g) => g.id === "p-g1")!.adaptWeeksLeft;
    expect(s.clock.week).toBe(2);
    expect(left(s)).toBe(10);
    // 원정이 끝나지 않은 채 계절을 넘기면 남은 10주도 원정 주라 1씩 센다.
    const crossing = structuredClone(s);
    crossing.player.generals[0]!.adaptWeeksLeft = 20;
    expect(left(endSeason(crossing, content))).toBe(10);
    // 원정이 끝났으면 남은 10주는 본거지 합동 훈련이라 2씩.
    const home = structuredClone(s);
    home.expeditions[0]!.phase = "done";
    home.player.generals[0]!.adaptWeeksLeft = 20;
    expect(left(endSeason(home, content))).toBe(0);
  });

  it("적응 중인 장군은 전투 입력에 adapting으로 들어가고, 끝나면 빠진다", () => {
    const go = (s: GameState) => {
      let cur = must(
        declareExpedition(
          s,
          { kind: "dungeon", id: "ruinedWatch" },
          Object.values(s.player.formation.cells) as string[],
          [],
          content,
        ),
      );
      while (cur.expeditions[0]!.phase !== "battle")
        cur = must(advanceWeek(cur, "continue", content));
      return startExpeditionBattle(cur, content).input.a.units.find((u) => u.id === "p-u1")!;
    };
    const s = assigned();
    expect(go(s).general).toMatchObject({ id: "p-g1", adapting: true });
    const adapted = structuredClone(s);
    adapted.player.generals[0]!.adaptWeeksLeft = 0;
    expect(go(adapted).general?.adapting).toBeUndefined();
  });
});

describe("전사 (기획서 13장, 7장 표)", () => {
  it("diedRoll이면 장군을 지우고 그 부대 연대 −30. 쓰러지기만 하면 그대로다", () => {
    const s = must(assignGeneral(newGame(4, content), "p-u1", "p-g1", content));
    s.player.units[0]!.cohesion = 50;
    applyGeneralDeaths(s, [{ generalId: "p-g1", side: "a" }], undefined, content);
    expect(s.player.generals.some((g) => g.id === "p-g1")).toBe(true);
    expect(s.news.filter((n) => n.textKey === "news.person.generalDied")).toEqual([]);
    const name = s.player.generals.find((g) => g.id === "p-g1")!.name;
    applyGeneralDeaths(s, [{ generalId: "p-g1", side: "a", diedRoll: true }], undefined, content);
    // 전사는 소식에 남는다(T183).
    expect(s.news.at(-1)).toMatchObject({
      textKey: "news.person.generalDied",
      params: { name, unit: s.player.units[0]!.name },
      when: s.clock,
      confirmed: true,
    });
    expect(s.player.generals.some((g) => g.id === "p-g1")).toBe(false);
    expect(s.player.units[0]!.generalId).toBeUndefined();
    expect(s.player.units[0]!.cohesion).toBe(50 + content.campaign.roster.generalDeathCoh);

    const k = s.kingdoms.bern!;
    const kg = k.generals[0]!;
    const host = k.units.find((u) => u.generalId === kg.id)!;
    const before = host.cohesion;
    applyGeneralDeaths(s, [{ generalId: kg.id, side: "b", diedRoll: true }], "bern", content);
    expect(k.generals.some((g) => g.id === kg.id)).toBe(false);
    // 적 장군의 전사는 소식에 쓰지 않는다.
    expect(s.news.filter((n) => n.textKey === "news.person.generalDied")).toHaveLength(1);
    expect(host.cohesion).toBe(Math.max(0, before + content.campaign.roster.generalDeathCoh));
  });
});

describe("각성 (기획서 6.1절)", () => {
  it("판정 확률: 100,000번에 0.4% ± 0.1%p", () => {
    const rng = createRng(2026);
    let hits = 0;
    const n = 100_000;
    for (let i = 0; i < n; i += 1) if (awakeningRoll(rng, content)) hits += 1;
    expect(Math.abs(hits / n - content.campaign.awakening.chance)).toBeLessThanOrEqual(0.001);
  });

  it("각성 장군: 부대 능력 + 5(상한 70), 병종의 자연 열, 나이 20~26, 곧바로 배속, 연대 하락·적응 없음", () => {
    const c = withAwakening(1);
    const s = newGame(8, c);
    const before = structuredClone(s.player.units);
    for (const u of before) u.cohesion = 60;
    const shield = before.find((u) => u.troop === "shield")!;
    const cohesionBefore = s.player.units.find((u) => u.id === shield.id)!.cohesion;
    const archer = before.find((u) => u.troop === "archer")!;
    const born = rollAwakenings(s, [shield, archer], c, createRng(8));
    expect(born).toHaveLength(2);
    const [g1, g2] = born as [GeneralState, GeneralState];
    expect(generalAbility(g1, c)).toBeCloseTo(Math.min(70, unitAbility(shield, c) + 5), 9);
    expect(g1.naturalRow).toBe("F");
    expect(g2.naturalRow).toBe("B");
    for (const g of born) {
      expect(g.origin).toBe("awakened");
      expect(g.age).toBeGreaterThanOrEqual(20);
      expect(g.age).toBeLessThanOrEqual(26);
      expect(g.adaptWeeksLeft).toBe(0);
    }
    const unit = s.player.units.find((u) => u.id === shield.id)!;
    expect(unit.generalId).toBe(g1.id);
    expect(unit.cohesion).toBe(cohesionBefore);
    expect(new Set(s.player.generals.map((g) => g.id)).size).toBe(s.player.generals.length);
  });

  it("능력 상한 70, 경기병은 전열, 연대 60 미만은 판정하지 않는다", () => {
    const c = withAwakening(1);
    const s = newGame(9, c);
    const strong = structuredClone(s.player.units[0]!);
    for (const k of Object.keys(strong.stats) as (keyof typeof strong.stats)[])
      strong.stats[k] = 90;
    strong.cohesion = 80;
    const weak = { ...structuredClone(s.player.units[1]!), cohesion: 59 };
    const born = rollAwakenings(s, [strong, weak], c, createRng(9));
    expect(born).toHaveLength(1);
    expect(generalAbility(born[0]!, c)).toBe(70);
    const cav = { ...structuredClone(s.player.units[2]!), troop: "cavalry" as const, cohesion: 70 };
    s.player.units[2]!.troop = "cavalry";
    const [g] = rollAwakenings(s, [cav], c, createRng(10));
    expect(g!.naturalRow).toBe("F");
  });

  it("장군 슬롯이 가득이거나 이미 장군이 있으면 배속하지 않고 명부에서 기다린다", () => {
    const c = withAwakening(1);
    let s = must(assignGeneral(newGame(10, c), "p-u1", "p-g1", c));
    s = must(assignGeneral(s, "p-u2", "p-g2", c));
    const u3 = { ...structuredClone(s.player.units[2]!), cohesion: 70 };
    const [waiting] = rollAwakenings(s, [u3], c, createRng(11));
    expect(waiting).toBeDefined();
    expect(s.player.units[2]!.generalId).toBeUndefined();
    // 흉마귀(슬롯 3)라도 이미 장군이 붙은 부대에는 붙지 않는다.
    const f = atRank(s, "fiend", c);
    const u1 = { ...structuredClone(f.player.units[0]!), cohesion: 70 };
    rollAwakenings(f, [u1], c, createRng(12));
    expect(f.player.units[0]!.generalId).toBe("p-g1");
  });

  it("확률 0이면 아무 일도 없다(기본 게임의 전투 뒤 처리와 같다)", () => {
    const c = withAwakening(0);
    const s = newGame(11, c);
    const before = structuredClone(s.player.units).map((u) => ({ ...u, cohesion: 100 }));
    expect(rollAwakenings(s, before, c, createRng(1))).toEqual([]);
  });
});

describe("generalFromAbility 확인", () => {
  it("시작 가신은 은퇴하지 않았고 적응도 없다", () => {
    const g = generalFromAbility({ id: "x", name: "x", ability: 60, naturalRow: "F" }, content);
    expect(g).toMatchObject({ retired: false, adaptWeeksLeft: 0 });
  });
});
