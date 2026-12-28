import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { BattleResult } from "@engine/battle/types";
import { chronicleName } from "@game/chronicle";
import { conquer, conquestNetIncome, type ConquestChoice } from "@game/conquest";
import { endingKind, endingSummary } from "@game/ending";
import {
  advanceWeek,
  declareExpedition,
  defaultSortie,
  resolveExpeditionBattle,
} from "@game/expedition";
import { isFinale } from "@game/finale";
import { currentGoal } from "@game/guide";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import type { Clock, GameState } from "@game/types";
import { t } from "@content/text";
import { ChronicleScreen } from "@ui/campaign/ChronicleScreen";

/** 엔딩의 판정과 기록(T108, 기획서 21장, Q-046). */

const content = loadContent();
/** 본거지에서 바로 닿는 두 왕국. */
const LAST = "edel";
const OTHER = "bern";

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** free만 독립이고, 나머지는 앞에서부터 ruined곳이 멸망, 그 밖은 속국인 마왕의 판. */
function world(ruined: number, ...free: string[]): GameState {
  const s = atRank(newGame(3, content), "overlord", content);
  delete s.prologue;
  s.tribute = 10_000;
  s.player.generals.forEach((g, i) => {
    s.player.units[i]!.generalId = g.id;
  });
  content.kingdoms
    .filter((k) => !free.includes(k.id))
    .forEach((k, i) => {
      s.territories[k.id] = {
        kingdomId: k.id,
        since: { ...s.clock },
        garrison: [],
        ...(i < ruined ? { status: "ruined" } : { status: "vassal", unrest: 10, tax: 0.5 }),
      };
    });
  return s;
}

/** 플레이어가 이긴 전투. 공성에서는 플레이어가 b다. */
function won(siege: boolean): BattleResult {
  return {
    winner: siege ? "b" : "a",
    reason: "rout",
    endRound: 4,
    duels: [],
    survivors: { a: 11, b: 11 },
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
  };
}

/** id로 원정해 야전과 공성을 이기고 점령 선택에 선다. */
function atChoice(s0: GameState, id: string): GameState {
  const sortie = defaultSortie(s0, content)!;
  let s = must(
    declareExpedition(s0, { kind: "kingdom", id }, sortie.units, sortie.reserves, content),
  );
  const exp = () => s.expeditions.find((e) => e.targetId === id)!;
  for (let i = 0; exp().phase !== "conquest"; i++) {
    if (i > 40) throw new Error(`점령에 닿지 못했다: ${exp().phase}`);
    const siege = exp().phase === "siege" && exp().weeksLeftInPhase <= 0;
    const fight = exp().phase === "battle" || siege;
    s = must(
      fight ? resolveExpeditionBattle(s, won(siege), content) : advanceWeek(s, "continue", content),
    );
  }
  return s;
}

const take = (s: GameState, id: string, choice: ConquestChoice) =>
  must(conquer(atChoice(s, id), choice, content));

describe("엔딩 판정", () => {
  it.each([
    [12, 0, "ruins"],
    [8, 4, "ruins"],
    [7, 5, "twoThrones"],
    [6, 6, "twoThrones"],
    [5, 7, "twoThrones"],
    [4, 8, "bloodline"],
    [0, 12, "bloodline"],
  ] as const)("멸망 %i, 속국 %i → %s", (ruined, vassal, kind) => {
    const s = world(ruined);
    expect(Object.keys(s.territories)).toHaveLength(ruined + vassal);
    expect(endingKind(s, content)).toBe(kind);
  });
});

describe("엔딩 기록", () => {
  it("마지막 왕국에 고른 것까지 세어 정한다", () => {
    const s = atChoice(world(7, LAST), LAST);
    const ruin = must(conquer(s, "ruin", content));
    expect(ruin.ending).toEqual({
      kind: "ruins",
      when: s.clock,
      kingdomId: LAST,
      ruined: 8,
      vassal: 4,
    });
    expect(must(conquer(s, "vassal", content)).ending).toMatchObject({
      kind: "twoThrones",
      ruined: 7,
      vassal: 5,
    });
    // 선택 전 예상 계산은 원래 판에 엔딩을 남기지 않는다.
    conquestNetIncome(s, "ruin", content);
    expect(s.ending).toBeUndefined();
  });

  it("최종전이 아닌 점령에서는 생기지 않는다", () => {
    const s = take(world(8, LAST, OTHER), LAST, "ruin");
    expect(s.ending).toBeUndefined();
    expect(endingSummary(s)).toBeUndefined();
    expect(s.chronicle.events.some((e) => e.kind === "finale")).toBe(false);
  });

  it("연대기에 최종전에 선 부대와 장군을 남긴다. 야전에서 쓰러진 장군도 있다", () => {
    const s = atChoice(world(8, LAST), LAST);
    const field = s.chronicle.events.find((e) => e.kind === "fieldWon")!;
    const siege = s.chronicle.events.find((e) => e.kind === "siegeWon")!;
    // 공성 전에 빠진 장군이 있는 판.
    const gone = siege.people!.pop()!;
    expect(field.people).toContain(gone);
    const events = must(conquer(s, "ruin", content)).chronicle.events;
    const finale = events.filter((e) => e.kind === "finale");
    expect(finale).toHaveLength(1);
    expect(finale[0]!.place).toBe(LAST);
    expect([...finale[0]!.units!].sort()).toEqual([...field.units!].sort());
    expect(finale[0]!.people).toContain(gone);
  });

  it("연대기 화면에 최종전이 한 줄로 나온다", () => {
    const game = take(world(8, LAST), LAST, "ruin");
    const html = renderToStaticMarkup(createElement(ChronicleScreen, { game }));
    expect(html).toContain(t("chronicle.finale", { place: t(`kingdom.${LAST}`) }));
  });

  it("한 번만 정한다: 속국이 독립했다가 다시 점령돼도 그대로다", () => {
    const first = take(world(0, LAST), LAST, "vassal");
    expect(first.ending!.kind).toBe("bloodline");
    const s = structuredClone(first);
    s.expeditions = [];
    s.clock = { year: s.clock.year + 1, season: 0, week: 0 };
    s.decisionsLeft = 3;
    delete s.territories[OTHER];
    // 엔딩을 본 뒤에는 최종전이 다시 없다.
    expect(isFinale(s, OTHER, content)).toBe(false);
    expect(currentGoal(s, content)).toMatchObject({ key: "goal.demonMore", params: { n: 1 } });
    const again = take(s, OTHER, "ruin");
    expect(again.ending).toEqual(first.ending);
    expect(again.chronicle.events.filter((e) => e.kind === "finale")).toHaveLength(1);
    expect(endingSummary(again)).toEqual(endingSummary(first));
  });

  it("저장하고 불러와도 같다", () => {
    const s = take(world(8, LAST), LAST, "ruin");
    const back = must(parseSave(serializeGame(s), content));
    expect(back).toEqual(s);
    expect(endingSummary(back)).toEqual(endingSummary(s));
  });
});

describe("엔딩 요약", () => {
  it("연대기에서 햇수, 가장 오래된 부대, 최종전의 장군, 자식 장군을 읽는다", () => {
    const s0 = world(8, LAST);
    s0.clock = { year: 21, season: 1, week: 0 };
    const s1 = atChoice(s0, LAST);
    const c = s1.chronicle;
    const veteran = c.events.find((e) => e.kind === "fieldWon")!.units!.at(-1)!;
    c.events.unshift({
      id: "old",
      when: { year: 2, season: 0, week: 0 },
      kind: "fieldLost",
      place: OTHER,
      units: [veteran],
    });
    const no = c.names.length + 1;
    c.names.push({ no, kind: "person", id: "kid", name: "아이" });
    c.events.unshift({
      id: "kid",
      when: { year: 20, season: 0, week: 0 },
      kind: "grown",
      people: [no],
    });
    const s = must(conquer(s1, "ruin", content));
    // 엔딩 뒤에 자란 아이는 들어가지 않는다.
    s.chronicle.events.push({ id: "late", when: { ...s.clock }, kind: "grown", people: [1] });
    const sum = endingSummary(s)!;
    expect(sum).toMatchObject({ kind: "ruins", years: 21, ruined: 9, vassal: 3 });
    expect(sum.oldestUnit).toEqual({ no: veteran, battles: 3 });
    expect(sum.children).toEqual([no]);
    expect(sum.commanders.length).toBeGreaterThan(0);
    expect(sum.commanders.every((n) => chronicleName(s.chronicle, n) !== "")).toBe(true);
  });

  it("속국은 연대기를 따라 센다: 독립했거나 멸망한 곳은 빠진다", () => {
    const s = atChoice(world(8, LAST), LAST);
    const when: Clock = { year: 2, season: 0, week: 0 };
    const event = (kind: "vassal" | "independence" | "ruined", place: string) => ({
      id: `${kind}-${place}`,
      when,
      kind,
      place,
    });
    s.chronicle.events.unshift(
      event("vassal", "kron"),
      event("vassal", "rin"),
      event("vassal", OTHER),
      event("independence", "rin"),
      event("ruined", OTHER),
    );
    const end = must(conquer(s, "vassal", content));
    expect(endingSummary(end)!.vassals).toEqual(["kron", LAST]);
  });

  it("자식 장군이 없으면 빈 목록이다", () => {
    expect(endingSummary(take(world(8, LAST), LAST, "ruin"))!.children).toEqual([]);
  });
});
