import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { assignGeneral } from "@game/barracks";
import { barracksCapacity, foundCost, foundUnit } from "@game/facilities";
import { seasonSettleTotal } from "@game/forecast";
import { atRank, generalSlots } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { endSeason } from "@game/season";
import { troopRow } from "@game/generals";
import { staffAdvice } from "@game/staffAdvice";
import type { GameState, GeneralState } from "@game/types";
import { StaffScreen } from "@ui/campaign/StaffScreen";
import { TerritoryScreen } from "@ui/campaign/TerritoryScreen";

/** T67(개선 기획서 I-07): 참모의 후임·보충 추천. */

const content = loadContent();
const aging = content.campaign.aging;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function start(): GameState {
  const s = newGame(3, content);
  delete s.prologue;
  // 후임 후보가 첫 부대와 열이 맞게 둔다(T186).
  const row = troopRow(s.player.units[0]!, content);
  for (const g of s.player.generals) Object.assign(g, { age: 25, naturalRow: row });
  return s;
}

function addGeneral(s: GameState, id: string, over: Partial<GeneralState> = {}): void {
  s.player.generals.push({
    ...structuredClone(s.player.generals[0]!),
    id,
    name: `장군-${id}`,
    ...over,
  });
}

describe("후임 추천", () => {
  it("손볼 것이 없으면 추천도 없다", () => {
    expect(staffAdvice(start(), content)).toEqual({ successors: [] });
  });

  it("은퇴가 가까운 지휘관의 후임을, 은퇴한 뒤에는 빈 자리의 후임을 권하고 실제로 맡길 수 있다", () => {
    const s0 = start();
    const unit = s0.player.units[0]!.id;
    const old = s0.player.generals[0]!.id;
    let s = must(assignGeneral(s0, unit, old, content));
    s.player.generals[0]!.age = aging.forcedRetire - 1;
    expect(staffAdvice(s, content).successors).toMatchObject([
      { unit: { id: unit }, leaving: { general: { id: old } } },
    ]);
    const { year } = s.clock;
    while (s.clock.year === year) s = endSeason(s, content);
    const [advice] = staffAdvice(s, content).successors;
    expect(advice).toMatchObject({ unit: { id: unit }, vacant: { end: "retired" } });
    expect(advice!.leaving).toBeUndefined();
    const done = must(assignGeneral(s, unit, advice!.successor.general.id, content));
    expect(staffAdvice(done, content).successors).toEqual([]);
  });

  it("열이 맞는 장군만 권한다. 능력이 높아도 열이 다르면 권하지 않는다(T186)", () => {
    const s0 = start();
    const unit = s0.player.units[0]!;
    const row = troopRow(unit, content);
    const other = row === "B" ? "F" : "B";
    const s = must(assignGeneral(s0, unit.id, s0.player.generals[0]!.id, content));
    s.player.generals = s.player.generals.slice(0, 1);
    s.player.generals[0]!.age = aging.forcedRetire - 1;
    addGeneral(s, "strong", { age: 25, naturalRow: other });
    expect(staffAdvice(s, content).successors).toEqual([]);
    addGeneral(s, "fits", { age: 25, naturalRow: row });
    const fits = s.player.generals.at(-1)!;
    for (const k of Object.keys(fits.stats) as (keyof typeof fits.stats)[]) fits.stats[k] = 1;
    expect(staffAdvice(s, content).successors.map((x) => x.successor.general.id)).toEqual(["fits"]);
  });

  it("같은 장군을 두 부대에 권하지 않고, 장군 슬롯이 없으면 빈 자리에 권하지 않는다", () => {
    let s = start();
    s.player.generals = s.player.generals.slice(0, 2);
    const [g1, g2] = s.player.generals;
    const [u1, u2] = s.player.units;
    s = must(assignGeneral(s, u1!.id, g1!.id, content));
    s = must(assignGeneral(s, u2!.id, g2!.id, content));
    for (const g of s.player.generals) g.age = aging.forcedRetire - 1;
    addGeneral(s, "only", { age: 25 });
    expect(staffAdvice(s, content).successors).toHaveLength(1);
    addGeneral(s, "more", { age: 25 });
    const ids = staffAdvice(s, content).successors.map((x) => x.successor.general.id);
    expect(new Set(ids)).toEqual(new Set(["only", "more"]));

    // 두 자리가 빈 뒤 슬롯을 모두 채우면 권하지 않는다.
    const { year } = s.clock;
    while (s.clock.year === year) s = endSeason(s, content);
    const slots = generalSlots(s, content);
    for (let i = 0; i < slots; i += 1) {
      addGeneral(s, `x${i}`, { age: 25, retired: false });
      s.player.units[i + 2]!.generalId = `x${i}`;
    }
    expect(staffAdvice(s, content).successors).toEqual([]);
  });
});

describe("보충 추천", () => {
  /** 첫 부대 하나를 잃은 상태. */
  function short(): GameState {
    const s = start();
    const n = s.player.units.length - 10;
    const lost = s.player.units.splice(0, n).map((u) => u.id);
    const f = s.player.formation;
    f.reserves = f.reserves.filter((id) => !lost.includes(id));
    for (const [cell, id] of Object.entries(f.cells)) {
      if (lost.includes(id)) delete f.cells[cell as keyof typeof f.cells];
    }
    s.tribute = 1000;
    return s;
  }

  it("출전 11칸을 못 채울 때만 빈 칸의 병종을 권하고, 창설하면 사라진다", () => {
    const s = short();
    const advice = staffAdvice(s, content).reinforce!;
    expect(advice).toMatchObject({ short: 1, cost: foundCost(s, content) });
    expect(advice.block).toBeUndefined();
    const done = must(foundUnit(s, advice.troop, content));
    expect(staffAdvice(done, content).reinforce).toBeUndefined();
  });

  it("공물이나 정원이 모자라면 까닭을 알린다", () => {
    const poor = short();
    poor.tribute = 0;
    expect(staffAdvice(poor, content).reinforce?.block).toBe("notEnoughTribute");
    // 모두 주둔으로 빠져 있으면 정원은 찼는데 출전할 부대가 없다.
    const full = start();
    full.tribute = 1000;
    while (full.player.units.length < barracksCapacity(full, content)) {
      const u = structuredClone(full.player.units[0]!);
      full.player.units.push({ ...u, id: `z${full.player.units.length}` });
    }
    const away = full.player.units.slice(0, full.player.units.length - 10).map((u) => u.id);
    full.territories["edel"] = { kingdomId: "edel", status: "vassal", garrison: away } as never;
    expect(staffAdvice(full, content).reinforce).toMatchObject({ short: 1, block: "barracksFull" });
  });

  it("추천만 한다: 상태를 건드리지 않고, 계절이 지나도 공물과 부대를 쓰지 않는다", () => {
    const s = short();
    const before = structuredClone(s);
    staffAdvice(s, content);
    expect(s).toEqual(before);
    const after = endSeason(s, content);
    expect(after.player.units).toHaveLength(10);
    expect(after.log.some((e) => e.kind === "found.unit")).toBe(false);
  });
});

describe("참모 화면", () => {
  it("추천이 있을 때만 추천 창이 보인다", () => {
    const html = (s: GameState) => renderToStaticMarkup(createElement(StaffScreen, { game: s }));
    expect(html(start())).not.toContain("staff-advice");
    const s0 = start();
    const s = must(assignGeneral(s0, s0.player.units[0]!.id, s0.player.generals[0]!.id, content));
    s.player.generals[0]!.age = aging.forcedRetire - 1;
    expect(html(s)).toContain("staff-advice");
    // 설명은 「?」로 접는다(T98).
    expect(html(s)).toContain("help-btn");
    expect(html(s)).not.toContain(t("ui.staff.advice.note"));
  });
});

describe("빚 (Q-052)", () => {
  const html = (s: GameState) => renderToStaticMarkup(createElement(StaffScreen, { game: s }));

  it("계절 끝 잔액이 0 아래로 예상될 때만 알리고, 그때 실제로 연대가 떨어진다", () => {
    const s = start();
    for (const u of s.player.units) u.cohesion = 50;
    const settle = seasonSettleTotal(s, content);
    s.tribute = -settle;
    expect(staffAdvice(s, content).debt).toBeUndefined();
    expect(endSeason(s, content).player.units.every((u) => u.cohesion >= 50)).toBe(true);
    s.tribute = -settle - 1;
    expect(staffAdvice(s, content).debt).toEqual({ endBalance: -1, canSell: false });
    expect(endSeason(s, content).player.units[0]!.cohesion).toBe(
      50 + content.campaign.economy.bankruptCohPerSeason,
    );
  });

  it("시장이 열렸으면 부대 팔기로, 아니면 던전으로 이끈다", () => {
    const s = start();
    s.tribute = -500;
    expect(html(s)).toContain(t("ui.staff.advice.debtDungeon"));
    expect(html(s)).not.toContain(t("ui.staff.advice.toMarket"));
    const fiend = atRank(s, "fiend", content);
    fiend.tribute = -500;
    expect(html(fiend)).toContain(t("ui.staff.advice.debtSell"));
    expect(html(fiend)).toContain(t("ui.staff.advice.toMarket"));
    fiend.tribute = 1000;
    expect(html(fiend)).not.toContain(t("ui.staff.advice.debt"));
  });
});

describe("영지 화면의 주둔 고르기 (Q-052)", () => {
  it("규칙, 부대마다의 눈금·능력·연대, 이번 계절 끝의 불만이 보인다", () => {
    const s = start();
    s.territories.bern = {
      kingdomId: "bern",
      status: "vassal",
      since: { ...s.clock },
      garrison: [],
      unrest: 40,
      tax: 0.5,
    };
    const out = renderToStaticMarkup(createElement(TerritoryScreen, { game: s }));
    expect(out).toContain(t("ui.terr.guardRule"));
    expect(out).toContain(t("ui.terr.guard.none"));
    expect(out).toContain(t("ui.terr.guardNext", { now: 40, next: 54 }));
    expect(out.match(/garrison-unit/g)).toHaveLength(s.player.units.length);
  });
});
