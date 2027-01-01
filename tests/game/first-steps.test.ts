import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { chooseAnnual } from "@game/council";
import { defaultSortie } from "@game/expedition";
import { foundUnit } from "@game/facilities";
import { markGuideSeen, nextGuide } from "@game/guide";
import { atRank } from "@game/levels";
import { buySoldiers, buyUnit, hireMercenary, rollMarket } from "@game/market";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import type { GameState } from "@game/types";

/** T176: 처음 하는 사람이 겪은 작은 불편. */

const content = loadContent();
const MAX = content.balance.substitution.maxReserves;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 탈환전을 마치고 공물이 넉넉한 판. */
function rich(s = newGame(3, content)): GameState {
  delete s.prologue;
  s.tribute = 1e6;
  s.player.facilities.barracks = 5;
  return s;
}

const lastId = (s: GameState) => s.player.units.at(-1)!.id;

describe("새로 들어온 부대는 예비대에 선다", () => {
  it("창설한 부대가 다음 원정에 예비대로 따라간다", () => {
    const s = must(foundUnit(rich(), "shield", content));
    expect(s.player.formation.reserves).toContain(lastId(s));
    expect(defaultSortie(s, content)!.reserves).toContain(lastId(s));
  });

  it("예비대가 차면 더 넣지 않고, 있던 예비대는 그대로다", () => {
    let s = rich();
    const before = [...s.player.formation.reserves];
    for (let i = 0; i < MAX + 2; i += 1) s = must(foundUnit(s, "shield", content));
    expect(s.player.formation.reserves).toHaveLength(MAX);
    expect(s.player.formation.reserves.slice(0, before.length)).toEqual(before);
    expect(s.player.formation.reserves).not.toContain(lastId(s));
  });

  it("출전 칸이 비어 있으면 예비대에 묶지 않는다", () => {
    const s0 = rich();
    const cells = s0.player.formation.cells;
    delete cells[Object.keys(cells)[0] as keyof typeof cells];
    const s = must(foundUnit(s0, "shield", content));
    expect(s.player.formation.reserves).not.toContain(lastId(s));
  });

  it("시장에서 산 부대, 흩어 산 병사, 용병도 같다", () => {
    const s = rich(atRank(newGame(3, content), "archdemon", content));
    rollMarket(s, content);
    const listing = { ...s.market.listings[0]! };
    delete listing.contract;
    s.market.listings = [listing];
    for (const buy of [buyUnit, buySoldiers]) {
      const next = must(buy(s, listing.id, content));
      expect(next.player.formation.reserves).toContain(lastId(next));
    }
    s.market.listings = [{ ...listing, contract: { seasons: 2 } }];
    const hired = must(hireMercenary(s, listing.id, content));
    expect(hired.player.formation.reserves).toContain(lastId(hired));
  });
});

describe("평의회 안내는 고를 수 있는 봄에 뜬다", () => {
  /** 본부 첫 안내를 읽은 첫해의 봄. */
  const spring = () => markGuideSeen(rich(), "hqFirst");

  it("첫해 봄 본부에서 훈련 안내를 기다리지 않는다", () => {
    expect(nextGuide(spring(), "hq", content)).toBe("councilFirst");
  });

  it("과제를 이미 골랐거나 봄이 지나면 본부에서 뜨지 않는다", () => {
    const s = spring();
    const chosen = must(chooseAnnual(s, s.council.offer[0]!));
    expect(nextGuide(chosen, "hq", content)).not.toBe("councilFirst");
    for (const season of [1, 2, 3] as const) {
      const late = markGuideSeen({ ...s, clock: { ...s.clock, season } }, "trainingPolicy");
      expect(nextGuide(late, "hq", content)).not.toBe("councilFirst");
    }
  });

  it("이듬해 봄에는 미룰 수 있는 다른 안내보다 먼저다", () => {
    const s = atRank(spring(), "fiend", content);
    s.clock = { ...s.clock, year: s.clock.year + 1 };
    expect(nextGuide(s, "hq", content)).toBe("councilFirst");
  });
});
