import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { setLocale, t } from "@content/text";
import { endingNow, type EndingSummary } from "@game/ending";
import { newGame } from "@game/newGame";
import { shouldAutosave } from "@game/save";
import type { GameState } from "@game/types";
import { ChronicleScreen } from "@ui/campaign/ChronicleScreen";
import { EndingRecord } from "@ui/campaign/EndingScreen";
import { FinaleBanner } from "@ui/campaign/FinaleBanner";

/** 최종전과 엔딩 화면(T109). */

const content = loadContent();

function ended(): GameState {
  const s = newGame(5, content);
  s.ending = { kind: "ruins", when: { ...s.clock }, kingdomId: "arden", ruined: 8, vassal: 4 };
  s.chronicle.names = [
    { no: 1, kind: "unit", id: "u", name: "선봉" },
    { no: 2, kind: "person", id: "g", name: "카로스" },
    { no: 3, kind: "person", id: "c", name: "아이" },
  ];
  return s;
}

const FULL: EndingSummary = {
  kind: "ruins",
  years: 21,
  kingdomId: "arden",
  ruined: 8,
  vassal: 4,
  vassals: [],
  oldestUnit: { no: 1, battles: 12 },
  commanders: [2],
  children: [3],
};

const record = (sum: EndingSummary) =>
  renderToStaticMarkup(createElement(EndingRecord, { game: ended(), sum }));

afterEach(() => {
  setLocale("ko");
});

describe("이 판의 기록", () => {
  it("항목마다 한 줄이다", () => {
    const html = record(FULL);
    expect(html.match(/<dt/g)).toHaveLength(6);
    expect(html).toContain(t("ui.ending.realmsValue", { ruined: 8, vassal: 4 }));
    for (const name of ["선봉", "카로스", "아이"]) expect(html).toContain(name);
  });

  it("자식 장군, 부대, 장군이 없으면 그 줄이 통째로 없다", () => {
    const { oldestUnit, ...rest } = FULL;
    expect(oldestUnit).toBeDefined();
    const html = record({ ...rest, commanders: [], children: [] });
    expect(html.match(/<dt/g)).toHaveLength(3);
    for (const key of ["oldest", "commanders", "children"]) {
      expect(html).not.toContain(t(`ui.ending.${key}`));
    }
    expect(html).not.toMatch(/<dd><\/dd>/);
  });
});

describe("엔딩을 다시 여는 길", () => {
  it("엔딩이 정해지면 저장하고, 그 주에 이어하면 엔딩 화면이다", () => {
    const after = ended();
    const before = structuredClone(after);
    delete before.ending;
    expect(shouldAutosave(before, after)).toBe(true);
    expect(endingNow(after)).toBe(true);
    expect(endingNow(before)).toBe(false);
    after.clock = { ...after.clock, week: after.clock.week + 1 };
    expect(endingNow(after)).toBe(false);
  });

  it("연대기의 다시 보기 단추는 엔딩이 있을 때만 있다", () => {
    const label = t("ui.ending.replay", { ending: t("ending.ruins") });
    const html = (game: GameState) =>
      renderToStaticMarkup(createElement(ChronicleScreen, { game }));
    expect(html(ended())).toContain(label);
    expect(html(newGame(5, content))).not.toContain("chron-ending");
  });
});

describe("최종전 깃발", () => {
  it("나라 이름만 말한다: 왕국 부대, 장군, 숫자가 없다", () => {
    const s = newGame(5, content);
    const html = renderToStaticMarkup(createElement(FinaleBanner, { kingdomId: "arden" }));
    const text = html.replace(/<[^>]*>/g, "");
    expect(text).toContain(t("kingdom.arden"));
    const k = s.kingdoms.arden!;
    for (const x of [...k.units, ...k.generals]) expect(text).not.toContain(x.name);
    expect(text).not.toMatch(/\d/);
  });
});
