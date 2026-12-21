import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { t } from "@content/text";
import type { DuelForecast, DuelMark } from "@game/duelForecast";
import { GLYPH_SIZE, glyphDots } from "@render/formation/duelGlyph";
import { DuelStrip } from "@ui/campaign/DuelStrip";

const duel = (cell: DuelForecast["cell"], mark: DuelMark, general = false): DuelForecast => ({
  cell,
  mark,
  ourUnitId: "u1",
  enemyTroop: "shield",
  enemyHasGeneral: general,
});

function strip(duels: DuelForecast[], cell?: DuelForecast["cell"], stale = false) {
  return renderToStaticMarkup(
    createElement(DuelStrip, { duels, cell, stale, unitName: () => "가시단" }),
  );
}

describe("결투 줄", () => {
  it("칸을 가리키지 않으면 곳 수를, 가리키면 그 결투와 까닭을 적는다", () => {
    const duels = [duel("F1", "good"), duel("M2", "bad"), duel("B3", "unknown", true)];
    const all = strip(duels);
    expect(all).toContain(t("ui.duel.count", { n: 3 }));
    expect(all).toContain(t("ui.duel.mark.good"));
    expect(all).not.toContain(t("ui.duel.mark.even"));
    expect(strip(duels, "F1")).toContain(t("ui.duel.row.F"));
    expect(strip(duels, "B3")).toContain(t("ui.duel.why.general"));
    expect(strip([duel("F1", "unknown")], "F1")).toContain(t("ui.duel.why.force"));
    // 겹치지 않은 칸이면 전체를 보인다.
    expect(strip(duels, "F7")).toContain(t("ui.duel.count", { n: 3 }));
  });

  it("겹친 칸이 없음과 낡은 사진을 알린다", () => {
    expect(strip([])).toContain(t("ui.duel.none"));
    expect(strip([duel("F1", "good")], "F1", true)).toContain(t("ui.duel.stale"));
  });

  it("표시는 색이 아니라 모양으로도 다르다", () => {
    const shapes = (["plain", "good", "even", "bad", "unknown"] as const).map((g) => {
      const dots = glyphDots(g);
      expect(dots.every((d) => Math.max(Math.abs(d.x), Math.abs(d.y)) < GLYPH_SIZE / 2)).toBe(true);
      return dots.map((d) => `${d.x},${d.y}`).join(" ");
    });
    expect(new Set(shapes).size).toBe(shapes.length);
  });
});
