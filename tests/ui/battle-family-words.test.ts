import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { LOCALES, setLocale, t } from "@content/text";
import { AURA_IDS } from "@game/family";
import { newGame } from "@game/newGame";
import { traitStats } from "@game/royals";
import type { FamilyMember, GameState } from "@game/types";
import type { BattleBoard } from "@ui/battle/battleBoard";
import { BattleBoardPanel, JudgeRows } from "@ui/battle/BattleBoardPanel";
import type { BattleReview } from "@ui/battle/battleReview";
import { BattleReviewPanel } from "@ui/battle/BattleReviewPanel";
import { FamilyScreen } from "@ui/campaign/FamilyScreen";
import { GUIDE_WORDS, useWordStore, WORDS, wordName, wordText } from "@ui/campaign/wordBook";

/** T170: 전투 화면과 가문 화면의 말도 누르면 풀이가 뜬다. 풀이의 수는 데이터와 같다. */

const content = loadContent();
const html = (el: ReactElement) => renderToStaticMarkup(el);
const words = (page: string) =>
  [...page.matchAll(/class="word"[^>]*>([^<]*)</g)].map((m) => m[1]!.trim());

/** 단추나 접는 줄 안에 단추가 들면 누를 때 둘이 엉킨다. */
function nested(page: string): boolean {
  let depth = 0;
  for (const m of page.matchAll(/<(\/?)(?:button|summary)\b/g)) {
    depth += m[1] === "/" ? -1 : 1;
    if (depth > 1) return true;
  }
  return false;
}

beforeEach(() => {
  setLocale("ko");
});
afterEach(() => {
  setLocale("ko");
  useWordStore.getState().show(null);
});

describe("풀이의 수", () => {
  const { family, marriage, birth, education, lineages } = content.campaign;

  it("패주의 기준과 마지막 라운드는 전투의 데이터와 같다", () => {
    const { routAtOrBelow, maxRounds } = content.balance.outcome;
    expect(wordText("rout")).toContain(`${routAtOrBelow} 이하`);
    for (const id of ["frontLanes", "hpLeft", "gate"] as const) {
      expect(wordText(id)).toContain(`${maxRounds}라운드`);
    }
  });

  it("친밀, 상성, 원한, 적성의 수는 가문의 데이터와 같다", () => {
    expect(wordText("affinity")).toContain(`${marriage.minAffinity} 이상`);
    expect(wordText("grudge")).toContain(`친밀 ${family.grudge.prideAt}`);
    expect(wordText("aptitude")).toContain(`${education.aptitudeAge}세`);
    for (const p of Object.values(birth.compat.chance)) {
      expect(wordText("compat")).toContain(`${Math.round(p * 100)}%`);
    }
  });

  it("오라마다 이로운 값과 원한일 때의 값을 함께 적는다", () => {
    for (const locale of LOCALES) {
      setLocale(locale);
      for (const aura of AURA_IDS) {
        const text = wordText(`aura.${aura}`);
        for (const x of family.auras[aura]) {
          const n = Math.abs(x) < 1 ? Math.round(Math.abs(x) * 100) : Math.abs(x);
          // 늘면 +, 줄면 −. 정찰은 들킬 확률이라 이로운 쪽이 −다.
          expect(text, aura).toContain(`${x < 0 ? "−" : "+"}${n}`);
        }
        expect(wordName(`aura.${aura}`)).toContain(t(`aura.${aura}`));
      }
    }
  });

  it("혈통마다 아이에게 오르는 능력을 적고, 데이터의 혈통을 모두 다룬다", () => {
    for (const { trait } of lineages) {
      expect(WORDS).toContain(`trait.${trait}`);
      for (const s of traitStats(trait, content)) {
        expect(wordText(`trait.${trait}`)).toContain(t(`stat.${s}`));
      }
    }
  });

  it("가신의 안내에는 전투와 가문의 말이 저절로 붙지 않는다", () => {
    expect(GUIDE_WORDS).not.toContain("morale");
    expect(GUIDE_WORDS).not.toContain("aptitude");
    expect(GUIDE_WORDS).toContain("cohesion");
  });
});

const pair = (ours: number, theirs: number) => ({ ours, theirs });
const board: BattleBoard = {
  units: pair(9, 7),
  toRout: pair(5, 3),
  front: pair(4, 3),
  hp: pair(900, 700),
  wings: [],
  verdict: { win: true, reason: "frontLanes" },
};

describe("전투 화면", () => {
  it("전황판의 패주, 전열 레인, 남은 체력에 풀이가 붙는다", () => {
    const page = html(createElement(BattleBoardPanel, { board }));
    expect(words(page)).toEqual([
      t("ui.board.toRout", { n: 5 }),
      t("ui.board.front"),
      t("ui.board.hp"),
    ]);
    expect(nested(page)).toBe(false);
  });

  it("공성의 성문과 던전의 우두머리에도 붙는다(두 언어)", () => {
    for (const locale of LOCALES) {
      setLocale(locale);
      const page = html(
        createElement(BattleBoardPanel, {
          board: { ...board, gate: { hp: 100, max: 300 }, boss: 0.5 },
        }),
      );
      const found = words(page).map((w) => w.toLowerCase());
      expect(found).toContain(wordName("gate").toLowerCase());
      expect(found).toContain(wordName("boss").toLowerCase());
    }
  });

  it("결과의 판정과 복기에 붙고, 접는 줄 안에는 넣지 않는다", () => {
    const judge = html(createElement(JudgeRows, { board, reason: "hpSum" }));
    expect(words(judge)).toEqual([t("ui.board.front"), t("ui.board.hp")]);
    const review: BattleReview = {
      wings: [
        {
          wing: "left",
          lanes: [1, 2],
          won: 1,
          lost: 0,
          draw: 0,
          duels: [
            {
              cell: "F1",
              result: "won",
              rout: true,
              ourUnit: "u1",
              ourTroop: "shield",
              ourLeft: 80,
              enemyTroop: "shield",
              enemyLeft: 0,
            },
          ],
        },
      ],
      firstOut: {
        round: 2,
        units: [{ ours: true, cell: "F3", troop: "shield", cause: "morale" }],
      },
      rounds: [
        {
          round: 3,
          subs: [],
          powers: [],
          bypassed: 2,
          bypassLanes: [3],
          outs: [],
        },
      ],
      notes: [{ kind: "openLane", lane: 3, hits: 2 }],
    } as unknown as BattleReview;
    for (const locale of LOCALES) {
      setLocale(locale);
      const page = html(createElement(BattleReviewPanel, { review }));
      const found = words(page).map((w) => w.toLowerCase());
      for (const id of ["duelRout", "morale", "bypass"] as const) {
        expect(found, `${locale} ${id}`).toContain(wordName(id).toLowerCase());
      }
      expect(nested(page)).toBe(false);
    }
  });
});

describe("가문 화면", () => {
  function game(over: Partial<FamilyMember> = {}): GameState {
    const s = newGame(1, content);
    s.family = [
      {
        id: "edel-r1",
        kingdomId: content.kingdoms[0]!.id,
        age: 20,
        affinity: 30,
        joinedBy: "hostage",
        joinedAt: { year: 0, season: 0, week: 0 },
        profile: {
          name: "리에나",
          traits: ["spear", "riding"],
          aura: "finance",
          stats: { hp: 50, def: 50, thr: 50, atk: 50, crit: 50, mind: 50, spd: 50, sup: 50 },
          lead: 50,
          neg: 50,
          portraitId: "none",
        },
        ...over,
      } as unknown as FamilyMember,
    ];
    return s;
  }
  const page = (s: GameState) => html(createElement(FamilyScreen, { game: s }));

  it("친밀, 오라, 혈통, 상성, 원한에 풀이가 붙고 단추 안에 단추가 들지 않는다", () => {
    const shown = page(game({ grudge: true }));
    expect(words(shown)).toEqual([
      t("ui.family.grudge"),
      t("ui.family.affinity"),
      t("aura.finance"),
      t("trait.spear"),
      t("trait.riding"),
      t("ui.family.compat"),
    ]);
    expect(nested(shown)).toBe(false);
  });

  it("원한을 넘어선 사람에게는 비틀린 긍지의 풀이가 붙는다", () => {
    const found = words(page(game({ twistedPride: true })));
    expect(found).toContain(t("ui.family.twistedPride"));
    expect(found).not.toContain(t("ui.family.grudge"));
  });
});
