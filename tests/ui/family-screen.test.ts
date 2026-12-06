import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { newGame } from "@game/newGame";
import type { Child, GameState } from "@game/types";
import { FamilyScreen } from "@ui/campaign/FamilyScreen";

/** 4단계 T46 완료 기준: 아이 화면에 얼굴 초상과 외모 문구가 없다(작업 지시서 4단계 수위 규칙). */

const content = loadContent();

function child(n: number, age: number): Child {
  const v = 51.234;
  return {
    id: `edel-r9-c${n}`,
    motherId: "edel-r9",
    name: `아이${n}`,
    sex: n % 2 === 0 ? "f" : "m",
    age,
    bornAt: { year: 0, season: 0, week: 0 },
    traits: ["riding"],
    seed: {
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    shownRange: Math.max(0, 20 - 1.5 * age),
    ...(age >= 12 ? { aptitude: "B" as const } : {}),
  };
}

function game(): GameState {
  const s = newGame(1, content);
  s.children = [child(1, 0), child(2, 7), child(3, 13), child(4, 17)];
  return s;
}

describe("가문 화면의 아이 (작업 지시서 T46)", () => {
  const html = renderToStaticMarkup(createElement(FamilyScreen, { game: game() }));
  const table = html.slice(html.indexOf("family-children"));

  it("아이마다 이름·나이·가문 문장·교육 기록이 보인다", () => {
    for (const n of [1, 2, 3, 4]) expect(table).toContain(`아이${n}`);
    expect(table.split("family-crest").length - 1).toBe(4);
    expect(table).toContain(t("ui.family.col.edu"));
  });

  it("아이 줄에 초상 그림(img, portrait)이 없다", () => {
    expect(table).not.toContain("<img");
    expect(table).not.toContain("portrait");
  });

  it("시드 정확값이 화면에 없다", () => {
    expect(html).not.toContain("51.234");
    expect(html).not.toContain("51.2");
  });
});
