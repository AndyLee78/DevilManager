import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { openCouncilYear } from "@game/council";
import { detectChance } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import { addThreat, settleThreat, threatFloor, threatOutlook } from "@game/threat";
import type { GameState } from "@game/types";

/** T112: 위협도의 규칙(기획서 21.1절, Q-053). */

const content = loadContent();
const th = content.campaign.threat;

/** 멸망 영지와 속국을 둔 게임. unrest는 속국의 불만. */
function withLand(ruined: string[], vassals: string[], unrest = 0): GameState {
  const s = atRank(newGame(3, content), "demon", content);
  for (const id of ruined) {
    s.territories[id] = { kingdomId: id, status: "ruined", since: { ...s.clock }, garrison: [] };
    s.kingdoms[id]!.units = [];
    s.kingdoms[id]!.formation = { cells: {}, reserves: [] };
  }
  for (const id of vassals) {
    s.territories[id] = {
      kingdomId: id,
      status: "vassal",
      since: { ...s.clock },
      garrison: [],
      unrest,
      tax: content.campaign.conquest.vassalTax,
    };
  }
  return s;
}

function toSpring(s: GameState): GameState {
  const y = s.clock.year;
  let next = s;
  while (next.clock.year === y) next = endSeason(next, content);
  return next;
}

describe("봄의 위협도", () => {
  it("5 줄고 0 아래로 내려가지 않는다", () => {
    const s = newGame(3, content);
    s.lord.threat = 7;
    settleThreat(s, content);
    expect(s.lord.threat).toBe(2);
    settleThreat(s, content);
    expect(s.lord.threat).toBe(0);
  });

  it("가진 땅의 바닥 아래로 내려가지 않는다", () => {
    const s = withLand(["bern", "edel"], ["kron"]);
    const floor = 2 * th.floor.ruin + th.floor.vassal;
    expect(threatFloor(s, content)).toBe(floor);
    s.lord.threat = floor + 3;
    settleThreat(s, content);
    expect(s.lord.threat).toBe(floor);
  });

  it("속국 불만의 평균이 네 계절 모두 낮았으면 3 더 줄고, 센 것을 지운다", () => {
    for (const [seasons, extra] of [
      [3, 0],
      [4, th.calm.amount],
    ] as const) {
      const s = newGame(3, content);
      s.lord.threat = 50;
      s.lord.calmSeasons = seasons;
      settleThreat(s, content);
      expect(s.lord.threat).toBe(50 - th.yearlyDecay - extra);
      expect(s.lord.calmSeasons).toBeUndefined();
    }
  });

  it("속국이 없으면 잠잠한 해가 아니다", () => {
    const s = withLand(["bern"], []);
    s.lord.threat = 50;
    expect(toSpring(s).lord.threat).toBe(50 - th.yearlyDecay);
  });

  it("0~100으로 자른다", () => {
    const s = newGame(3, content);
    s.lord.threat = 98;
    addThreat(s, 8, content);
    expect(s.lord.threat).toBe(100);
    addThreat(s, -300, content);
    expect(s.lord.threat).toBe(0);
  });
});

describe("옛 저장", () => {
  it("바닥보다 낮으면 연 직후에는 그대로이고 다음 봄에 바닥으로 오른다", () => {
    const s = withLand(["bern", "edel"], []);
    s.lord.threat = 0;
    const loaded = parseSave(serializeGame(s), content);
    if (!loaded.ok) throw new Error("열리지 않는다");
    expect(loaded.state.lord.threat).toBe(0);
    expect(endSeason(loaded.state, content).lord.threat).toBe(0);
    expect(toSpring(loaded.state).lord.threat).toBe(2 * th.floor.ruin);
  });

  it("센 계절이 저장되고 이어진다", () => {
    const s = newGame(3, content);
    s.lord.calmSeasons = 2;
    const loaded = parseSave(serializeGame(s), content);
    expect(loaded.ok && loaded.state.lord.calmSeasons).toBe(2);
  });
});

describe("다음 봄의 예상값", () => {
  it.each([
    ["영지 없음", [], [], 0, 20],
    ["멸망만", ["bern"], [], 0, 30],
    ["바닥에 닿음", ["bern", "edel"], [], 0, 13],
    ["잠잠한 속국", [], ["bern"], 0, 50],
    ["마지막 계절에 들끓는 속국", [], ["bern"], 39, 50],
  ] as const)("%s: 겨울의 예상값이 실제와 같다", (name, ruined, vassals, unrest, threat) => {
    const s = withLand([...ruined], [...vassals], unrest);
    s.clock.season = 3;
    s.lord.threat = threat;
    if (vassals.length > 0) s.lord.calmSeasons = 3;
    const o = threatOutlook(s, content);
    expect(o.calm).toBe(name === "잠잠한 속국" ? th.calm.amount : 0);
    const next = endSeason(s, content);
    expect(next.rebellions).toHaveLength(0);
    expect(Object.keys(next.territories)).toEqual(Object.keys(s.territories));
    expect(next.lord.threat).toBe(o.next);
  });

  it("올해 한 계절이라도 놓쳤으면 잠잠한 해로 치지 않는다", () => {
    const s = withLand([], ["bern"], 0);
    s.lord.threat = 50;
    s.clock.season = 2;
    s.lord.calmSeasons = 1;
    expect(threatOutlook(s, content).calm).toBe(0);
    s.lord.calmSeasons = 2;
    expect(threatOutlook(s, content).calm).toBe(th.calm.amount);
  });
});

describe("대륙의 경계", () => {
  it("문턱부터 정찰 발각 확률이 오른다", () => {
    const s = newGame(3, content);
    s.lord.threat = th.wary.at - 1;
    const calm = detectChance(s, 0.1, "edel", content);
    s.lord.threat = th.wary.at;
    expect(detectChance(s, 0.1, "edel", content)).toBeCloseTo(calm + th.wary.detect, 10);
  });
});

describe("평의회의 lowThreat", () => {
  it("봄의 위협도가 목표 이상이면 나오지 않고, 짝인 newTerritory는 나온다", () => {
    const goal = content.campaign.council.goals.lowThreat;
    let low = 0;
    let alone = 0;
    for (let i = 0; i < 60; i += 1) {
      for (const threat of [goal - 1, goal]) {
        const s = newGame(i + 1, content);
        s.lord.threat = threat;
        openCouncilYear(s, content);
        expect(s.council.offer).toHaveLength(content.campaign.council.annual.offer);
        if (threat < goal) low += s.council.offer.includes("lowThreat") ? 1 : 0;
        else {
          expect(s.council.offer).not.toContain("lowThreat");
          alone += s.council.offer.includes("newTerritory") ? 1 : 0;
        }
      }
    }
    expect(low).toBeGreaterThan(0);
    expect(alone).toBeGreaterThan(0);
  });
});
