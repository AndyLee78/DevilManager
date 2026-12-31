import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { LOCALES, setLocale, t } from "@content/text";
import { newGame } from "@game/newGame";
import { BarracksScreen } from "@ui/campaign/BarracksScreen";
import { CampBand } from "@ui/campaign/CampBand";
import { HqScreen } from "@ui/campaign/HqScreen";
import {
  GUIDE_WORDS,
  RANK_WORDS,
  splitWords,
  useWordStore,
  WORDS,
  wordName,
  wordText,
} from "@ui/campaign/wordBook";
import { Word, WordNote, WordText } from "@ui/campaign/Words";

/** T159: 처음 보는 말을 누르면 한 줄 풀이가 뜬다. */

const content = loadContent();
const html = (el: ReactElement) => renderToStaticMarkup(el);
const plain = (page: string) => page.replace(/<[^>]+>/g, "");
function game() {
  const s = newGame(1, content);
  delete s.prologue;
  return s;
}
/** 단추 안에 단추가 들면 누를 때 둘이 엉킨다. */
function nested(page: string): boolean {
  let depth = 0;
  for (const m of page.matchAll(/<(\/?)button\b/g)) {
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

describe("말의 풀이", () => {
  it("모든 말에 두 언어의 이름과 풀이가 있고, 빈 자리표시자가 남지 않는다", () => {
    for (const locale of LOCALES) {
      setLocale(locale);
      for (const id of WORDS) {
        expect(wordName(id), id).not.toMatch(/^(word|rank)\./);
        expect(wordText(id), id).not.toMatch(/^word\.|[{}]/);
      }
    }
  });

  it("등급의 풀이에 적힌 레벨은 데이터와 같고, 데이터의 등급을 모두 다룬다", () => {
    const { ranks } = content.campaign.levels;
    expect(ranks.map((r) => r.id)).toEqual([...RANK_WORDS]);
    ranks.slice(1).forEach((r) => {
      expect(wordText(r.id)).toContain(`레벨 ${r.level}부터`);
    });
    expect(wordText("ember")).toContain(`레벨 ${ranks[1]!.level}`);
    expect(wordText("fiend")).toContain(`레벨 ${ranks[2]!.level}`);
  });

  it("등급의 풀이는 그 등급이 여는 왕국의 크기와 맞다", () => {
    const sizes = content.campaign.levels.kingdomSizeRank;
    for (const [size, rank] of Object.entries(sizes)) {
      if (rank === null) throw new Error(size);
      expect(wordText(rank), size).toContain(t(`size.${size}`));
    }
    expect(content.campaign.levels.finaleRank).toBe("overlord");
  });
});

describe("문장에서 말 찾기", () => {
  it("긴 이름을 먼저 고르고, 같은 말은 처음 한 번만 고르며, 글은 그대로다", () => {
    const text = "상급 악마가 되셨습니다. 연대는 연대다.";
    const pieces = splitWords(text, GUIDE_WORDS);
    expect(pieces.flatMap((p) => (p.word === undefined ? [] : [p.word]))).toEqual([
      "archdemon",
      "cohesion",
    ]);
    expect(pieces.map((p) => p.text).join("")).toBe(text);
  });

  it("영어는 대소문자를 가리지 않고, 낱말 가운데는 고르지 않는다", () => {
    setLocale("en");
    const words = (s: string) => splitWords(s, GUIDE_WORDS).flatMap((p) => p.word ?? []);
    expect(words("Winning units gain cohesion.")).toEqual(["cohesion"]);
    expect(words("a disunrested land")).toEqual([]);
    expect(splitWords("three major decisions, my lord", GUIDE_WORDS)[1]).toEqual({
      text: "major decisions",
      word: "decision",
    });
  });

  it("고를 말이 없으면 문장을 그대로 낸다", () => {
    expect(splitWords("연대", [])).toEqual([{ text: "연대" }]);
  });
});

describe("화면", () => {
  it("누른 말의 풀이만 아래에 뜨고, 다시 누르면 닫힌다", () => {
    expect(html(createElement(WordNote))).toBe("");
    expect(html(createElement(Word, { id: "cohesion", children: "연대" }))).toContain(
      'aria-expanded="false"',
    );
    // 서버 렌더링은 처음 상태만 그린다. 켜고 닫는 것은 store로 확인한다.
    useWordStore.getState().show("cohesion");
    expect(useWordStore.getState().open).toBe("cohesion");
    useWordStore.getState().show(null);
    expect(useWordStore.getState().open).toBeNull();
  });

  it("문장 안의 말만 단추가 된다", () => {
    const page = html(
      createElement(WordText, { text: t("tutorial.kingdomWar"), words: GUIDE_WORDS }),
    );
    expect(plain(page)).toBe(t("tutorial.kingdomWar"));
    expect(page.match(/class="word"/g)).toHaveLength(1);
  });

  it("띠, 본부, 병영에 풀이가 붙고 단추 안에 단추가 들지 않는다", () => {
    const s = game();
    const band = html(
      createElement(CampBand, { game: s, canEnd: true, error: null, onSettings: () => undefined }),
    );
    expect(band.match(/class="word"/g)).toHaveLength(2);
    const hq = html(createElement(HqScreen, { game: s }));
    expect(hq).toMatch(/class="word"[^>]*>잔불</);
    const barracks = html(createElement(BarracksScreen, { game: s }));
    expect(barracks).toContain('class="word"');
    for (const page of [band, hq, barracks]) expect(nested(page)).toBe(false);
  });
});
