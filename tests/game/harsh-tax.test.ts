import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import { territoryIncome } from "@game/territory";
import type { GameState, RankId } from "@game/types";
import { setVassalTax, unrestFactors, unrestOutlook, vassalTaxRate } from "@game/vassal";

/** 5단계 T52: 가혹 징수. 기획서 19장 불만 표, 20장 수입. */

const content = loadContent();
const c = content.campaign.conquest;
const V = "bern";

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** bern을 속국으로 둔 그 등급의 새 게임. */
function withVassal(rank: RankId, seed = 3): GameState {
  const s = atRank(newGame(seed, content), rank, content);
  s.territories[V] = {
    kingdomId: V,
    status: "vassal",
    since: { ...s.clock },
    garrison: [],
    unrest: c.vassalStartUnrest,
    tax: c.vassalTax,
  };
  return s;
}

describe("가혹 징수 (작업 지시서 T52)", () => {
  it("세율은 기본과 초안 표의 값만, 기본 위는 상급 악마부터, 큰 결정을 쓰지 않는다", () => {
    expect(c.vassalTax).toBe(0.5);
    expect(c.harshTax.rates).toEqual([0.55, 0.6, 0.65]);
    const demon = withVassal("demon");
    expect(setVassalTax(demon, V, 0.6, content)).toEqual({
      ok: false,
      error: "rankTooLowForHarshTax",
    });
    expect(must(setVassalTax(demon, V, 0.5, content)).territories[V]!.tax).toBe(0.5);

    const arch = withVassal("archdemon");
    for (const rate of c.harshTax.rates) {
      const next = must(setVassalTax(arch, V, rate, content));
      expect(vassalTaxRate(next, V, content)).toBe(rate);
      expect(next.decisionsLeft).toBe(arch.decisionsLeft);
    }
    // 기본 아래로 내리는 선택은 기획서에 없다. 표에 없는 값도 거부.
    expect(setVassalTax(arch, V, 0.4, content)).toEqual({ ok: false, error: "badTaxRate" });
    expect(setVassalTax(arch, V, 0.7, content)).toEqual({ ok: false, error: "badTaxRate" });
    expect(setVassalTax(arch, "edel", 0.6, content)).toEqual({ ok: false, error: "notVassal" });
    const rebel = structuredClone(arch);
    rebel.rebellions = [{ kingdomId: V, formation: null }];
    expect(setVassalTax(rebel, V, 0.6, content)).toEqual({
      ok: false,
      error: "rebellionPending",
    });
  });

  it("기본보다 높게 둔 계절마다 불만 +8, 기본이면 요인이 없다", () => {
    const base = withVassal("archdemon");
    expect(unrestFactors(base, V, content).some((f) => f.kind === "harshTax")).toBe(false);
    for (const rate of c.harshTax.rates) {
      const s = must(setVassalTax(base, V, rate, content));
      expect(unrestFactors(s, V, content)).toContainEqual({
        kind: "harshTax",
        amount: c.harshTax.unrest,
      });
      expect(unrestOutlook(s, V, content).next).toBe(
        unrestOutlook(base, V, content).next + c.harshTax.unrest,
      );
    }
    // 계절 끝 판정도 같다(반란 문턱 아래라 반란은 없다).
    const harsh = must(setVassalTax(base, V, 0.65, content));
    const a = endSeason(base, content).territories[V]!.unrest!;
    const b = endSeason(harsh, content).territories[V]!.unrest!;
    expect(b - a).toBe(c.harshTax.unrest);
  });

  it("수입은 생산 × 세율이다(65%까지)", () => {
    const s = must(setVassalTax(withVassal("archdemon"), V, 0.65, content));
    const production = content.kingdoms.find((k) => k.id === V)!.production;
    expect(new Map(territoryIncome(s, content)).get(V)).toBeCloseTo(production * 0.65);
  });

  it("고른 세율은 저장하고 불러와도 남는다", () => {
    const s = must(setVassalTax(withVassal("archdemon"), V, 0.55, content));
    expect(must(parseSave(serializeGame(s), content)).territories[V]!.tax).toBe(0.55);
  });
});
