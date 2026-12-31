import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { autoSeason } from "@game/autoplay";
import { bonusOffer, takeBonus } from "@game/bonus";
import { CURRENT_SAVE_VERSION } from "@game/migrations";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import type { BonusKind, GameState } from "@game/types";
import { noMeridanRoad } from "../helpers/prototypeWorld";

const content = loadContent();
const rule = content.campaign.bonus;

/** 덤을 받을 수 있는 첫해의 봄. */
function start(): GameState {
  const s = autoPrologue(newGame(1, content), content, 20);
  s.clock = { year: rule.fromYear, season: 0, week: 0 };
  s.log = [];
  return s;
}
function reward(s: GameState, amount: number, week: number): GameState {
  return {
    ...s,
    clock: { ...s.clock, week },
    log: [...s.log, { when: { ...s.clock, week }, kind: "reward.dungeon", amount }],
  };
}
function take(s: GameState, kind: BonusKind): GameState {
  const r = takeBonus(s, kind, content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("덤 spoils", () => {
  it("이번 계절에 받은 보상에 몫만큼 얹고, 보상 하나에 한 번만 준다", () => {
    const s = reward(start(), 100, 3);
    expect(bonusOffer(s, "spoils", content)?.amount).toBe(100 * rule.spoils.rate);
    const got = take(s, "spoils");
    expect(got.tribute - s.tribute).toBe(100 * rule.spoils.rate);
    expect(got.log.at(-1)).toMatchObject({ kind: "bonus.spoils" });
    expect(bonusOffer(got, "spoils", content)).toBeUndefined();
    // 한 주가 지나도 같은 보상에는 다시 주지 않는다.
    const later = { ...got, clock: { ...got.clock, week: 4 } };
    expect(takeBonus(later, "spoils", content)).toMatchObject({ ok: false, error: "noBonus" });
  });

  it("한 해의 횟수를 넘지 않고, 해가 바뀌면 다시 받는다", () => {
    let s = start();
    for (let i = 0; i < rule.spoils.perYear; i += 1) s = take(reward(s, 20, i + 1), "spoils");
    expect(bonusOffer(reward(s, 20, 9), "spoils", content)).toBeUndefined();
    const next = reward({ ...s, clock: { year: s.clock.year + 1, season: 0, week: 0 } }, 20, 1);
    const got = take(next, "spoils");
    // 지난해의 기록은 지운다.
    expect(got.bonuses).toEqual([{ kind: "spoils", at: next.clock }]);
  });

  it("보상이 없거나, 지난 계절 것이거나, 돌려준 배상이면 없다", () => {
    const s = start();
    expect(bonusOffer(s, "spoils", content)).toBeUndefined();
    const old = reward(s, 20, 1);
    expect(
      bonusOffer({ ...old, clock: { ...old.clock, season: 1 } }, "spoils", content),
    ).toBeUndefined();
    const back: GameState = {
      ...old,
      log: [
        { when: old.clock, kind: "reward.kingdom", amount: 60 },
        { when: old.clock, kind: "reward.kingdom", amount: -60 },
      ],
    };
    expect(bonusOffer(back, "spoils", content)).toBeUndefined();
  });
});

describe("덤 relief", () => {
  it("공물이 모자랄 때만, 한 해의 횟수까지 준다", () => {
    const s = start();
    expect(bonusOffer({ ...s, tribute: 0 }, "relief", content)).toBeUndefined();
    let poor: GameState = { ...s, tribute: -10 };
    for (let i = 0; i < rule.relief.perYear; i += 1) {
      const got = take(poor, "relief");
      expect(got.tribute).toBe(-10 + rule.relief.amount);
      poor = { ...got, tribute: -10 };
    }
    expect(bonusOffer(poor, "relief", content)).toBeUndefined();
  });
});

describe("덤과 나머지 규칙", () => {
  it("첫해와 탈환전에는 없다", () => {
    const s = { ...start(), tribute: -10 };
    expect(bonusOffer(s, "relief", content)).toBeDefined();
    const first = { ...s, clock: { ...s.clock, year: rule.fromYear - 1 } };
    expect(bonusOffer(first, "relief", content)).toBeUndefined();
    expect(bonusOffer({ ...s, prologue: { attempts: 0 } }, "relief", content)).toBeUndefined();
  });

  it("공물과 기록 말고는 바꾸지 않고, 저장했다 불러와도 남는다", () => {
    const s = reward(start(), 20, 2);
    const got = take(s, "spoils");
    const { bonuses, ...rest } = got;
    expect(bonuses).toHaveLength(1);
    expect({ ...rest, tribute: s.tribute, log: s.log }).toEqual(s);
    const loaded = parseSave(serializeGame(got), content);
    expect(loaded.ok && loaded.state.bonuses).toEqual(bonuses);
    expect(endSeason(got, content).bonuses).toEqual(bonuses);
  });

  it("늘 받는 자동 진행은 덤을 받고, 방침이 없으면 받지 않는다", () => {
    const run = (bonus: boolean) => {
      let s = autoPrologue(newGame(2, content), content, 20);
      let kinds = 0;
      for (let i = 0; i < 16; i += 1) {
        const { clock } = s;
        s = autoSeason(s, "conquestRuin", content, undefined, {
          growth: "default",
          council: "ignore",
          exiles: false,
          ...(bonus ? { bonus: true as const } : {}),
        }).state;
        kinds += s.log.filter(
          (l) =>
            l.kind.startsWith("bonus.") &&
            l.when.year === clock.year &&
            l.when.season === clock.season,
        ).length;
      }
      return { kinds, state: s };
    };
    expect(run(true).kinds).toBeGreaterThan(0);
    const without = run(false);
    expect(without.kinds).toBe(0);
    expect(without.state.bonuses).toBeUndefined();
  });
});

/**
 * v29-year7.json은 덤이 없던 코드(T156)로 저장한 7년 차 세이브, v29-year7.next.json은 같은 코드로 2계절 더 돌린 결과다.
 */
describe("세이브 29 → 30", () => {
  const old = noMeridanRoad(content);
  const read = (name: string) => readFileSync(`tests/fixtures/saves/${name}.json`, "utf8");
  it("덤을 받지 않으면 덤이 없던 코드와 똑같이 흐른다", () => {
    expect((JSON.parse(read("v29-year7")) as { saveVersion: number }).saveVersion).toBe(29);
    const r = parseSave(read("v29-year7"), old);
    if (!r.ok) throw new Error(r.error);
    let s = r.state;
    for (let i = 0; i < 2; i += 1) {
      s = autoSeason(s, "conquestRuin", old, undefined, undefined, {
        formation: "advice",
        defend: true,
        train: "potential",
      }).state;
    }
    expect(JSON.parse(serializeGame(s))).toEqual({
      ...(JSON.parse(read("v29-year7.next")) as object),
      saveVersion: CURRENT_SAVE_VERSION,
    });
  });
});
