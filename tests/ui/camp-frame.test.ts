import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { newGame } from "@game/newGame";
import type { GameState } from "@game/types";
import { CampBand } from "@ui/campaign/CampBand";
import { NAV_GROUPS, groupOf } from "@ui/campaign/campNav";

/** T99(기획서 22장): 메뉴는 여섯 묶음, 「계절 끝내기」는 위 띠에 늘 보인다. */

const content = loadContent();

function game(): GameState {
  const s = newGame(1, content);
  delete s.prologue;
  return s;
}

const band = (s: GameState, canEnd = true, error: string | null = null) =>
  renderToStaticMarkup(
    createElement(CampBand, { game: s, canEnd, error, onSettings: () => undefined }),
  );

describe("메뉴 묶음", () => {
  it("거점의 장소에서 들어가는 화면이 모두 한 묶음에만 든다", () => {
    const inKeep = content.keep.places.flatMap((p) => p.screens);
    const grouped = NAV_GROUPS.flatMap((g) => g.screens).filter((s) => s !== "keep");
    expect(NAV_GROUPS).toHaveLength(6);
    expect([...grouped].sort()).toEqual([...inKeep].sort());
  });

  it("묶음마다 이름이 있다", () => {
    for (const g of NAV_GROUPS) expect(content.strings[`ui.camp.group.${g.id}`], g.id).toBeTruthy();
  });

  it("배치는 원정의 묶음에 든다", () => {
    expect(groupOf("deploy")).toBe(groupOf("expedition"));
    expect(groupOf("dev")).toBeUndefined();
  });
});

describe("거절된 까닭", () => {
  it("화면을 내려도 붙어 있는 띠에 나온다(T127)", () => {
    expect(band(game())).not.toContain("camp-error");
    expect(band(game(), true, "heroesPending")).toContain(t("error.heroesPending"));
  });
});

describe("계절 끝내기", () => {
  it("띠에 있고, 탈환전과 배치에서는 없다", () => {
    expect(band(game())).toContain(t("ui.hq.endSeason"));
    expect(band(game(), false)).not.toContain(t("ui.hq.endSeason"));
  });

  it("반란이 있으면 막혀 있음을 알린다", () => {
    expect(band(game())).toContain('aria-disabled="false"');
    const s = game();
    s.rebellions = [{}] as unknown as GameState["rebellions"];
    expect(band(s)).toContain('aria-disabled="true"');
  });
});
