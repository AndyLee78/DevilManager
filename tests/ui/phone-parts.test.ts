import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { newGame } from "@game/newGame";
import type { ChronicleEvent, GameState } from "@game/types";
import { BarracksScreen } from "@ui/campaign/BarracksScreen";
import { ChronicleScreen } from "@ui/campaign/ChronicleScreen";
import { FamilyScreen } from "@ui/campaign/FamilyScreen";
import { HqScreen } from "@ui/campaign/HqScreen";
import { Part, Parts } from "@ui/campaign/Parts";

/** T100(기획서 22장): 휴대폰에서는 긴 화면을 탭으로 나눈다. 넓은 화면은 CSS가 모두 편다. */

function game(): GameState {
  const s = newGame(1, loadContent());
  delete s.prologue;
  return s;
}

const html = (el: ReactElement) => renderToStaticMarkup(el);
const count = (s: string, x: string) => s.split(x).length - 1;

const parts = (value?: string) =>
  html(
    createElement(Parts, {
      className: "x",
      tabs: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
      ...(value === undefined ? {} : { value }),
      children: [
        createElement(Part, { key: 1, id: "a", children: "one" }),
        createElement(Part, { key: 2, id: "b", children: "two" }),
        createElement(Part, { key: 3, id: "a", children: "three" }),
      ],
    }),
  );

describe("부분 탭", () => {
  it("고른 부분만 켜고, 나머지도 화면에는 남긴다(PC에서 모두 보이게)", () => {
    expect(parts()).toContain('<div class="part on">one</div><div class="part">two</div>');
    expect(parts()).toContain('<div class="part on">three</div>');
    expect(parts("b")).toContain('<div class="part">one</div><div class="part on">two</div>');
  });

  it("없어진 탭을 고르고 있었으면 첫 부분으로 돌아간다", () => {
    expect(parts("gone")).toContain('<div class="part on">one</div>');
  });

  it("감싸는 탭이 없으면 늘 보인다", () => {
    expect(html(createElement(Part, { id: "a", children: "one" }))).toBe(
      '<div class="part on">one</div>',
    );
  });
});

describe("긴 화면", () => {
  it.each([
    ["본부", HqScreen],
    ["병영", BarracksScreen],
    ["가문", FamilyScreen],
  ])("%s: 탭이 셋이고 하나만 켜져 있다", (_name, Screen) => {
    const out = html(createElement(Screen, { game: game() }));
    const tabs = out.slice(out.indexOf("parts-tabs"), out.indexOf("</div>"));
    expect(count(tabs, "<button")).toBe(3);
    expect(count(tabs, 'aria-pressed="true"')).toBe(1);
    expect(out).toContain('class="part on"');
    expect(out).toContain('class="part"');
  });

  it("연대기: 최근 세 해 앞은 접어 두고 펴는 단추를 둔다", () => {
    const s = game();
    const events = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: i + 1,
        kind: "ruined",
        when: { year: i + 1, season: 0, week: 0 },
        place: "edel",
      })) as unknown as ChronicleEvent[];
    s.chronicle.events = events(5);
    const five = html(createElement(ChronicleScreen, { game: s }));
    expect(count(five, "chron-old")).toBe(2);
    expect(five).toContain("chron-more");
    s.chronicle.events = events(3);
    expect(html(createElement(ChronicleScreen, { game: s }))).not.toContain("chron-more");
  });
});
