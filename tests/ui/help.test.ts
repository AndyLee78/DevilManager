import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { newGame } from "@game/newGame";
import { FamilyScreen } from "@ui/campaign/FamilyScreen";
import { HqScreen } from "@ui/campaign/HqScreen";
import { StaffScreen } from "@ui/campaign/StaffScreen";
import { HelpButton } from "@ui/theme/Help";
import { Win } from "@ui/theme/Win";

/** T98(기획서 24.1.1절): 설명은 「?」로 접고, 금테는 중요한 창에만 두른다. */

const content = loadContent();
const html = (el: ReactElement) => renderToStaticMarkup(el);
function game() {
  const s = newGame(1, content);
  delete s.prologue;
  return s;
}

describe("「?」 설명", () => {
  it("처음에는 접혀 있고, 접혀 있음을 알린다", () => {
    const page = html(createElement(Win, { title: "창", help: "긴 설명" }));
    expect(page).not.toContain("긴 설명");
    expect(page).toContain('aria-expanded="false"');
    expect(page).toContain(`aria-label="${t("ui.help.show")}"`);
  });

  it("펼침 상태를 단추에 적는다", () => {
    const page = html(createElement(HelpButton, { open: true, onToggle: () => undefined }));
    expect(page).toContain('aria-expanded="true"');
  });

  it("설명이 없는 창에는 단추가 없다", () => {
    expect(html(createElement(Win, { title: "창" }))).not.toContain("help-btn");
  });

  it("참모와 가문 화면의 규칙 설명은 접히고, 앉힐 사람이 없는 이유는 한 번만 보인다", () => {
    const staff = html(createElement(StaffScreen, { game: game() }));
    expect(staff).not.toContain(t("staff.duty.drill"));
    expect(staff.split(t("ui.staff.noRetired"))).toHaveLength(2);
    const family = html(createElement(FamilyScreen, { game: game() }));
    expect(family).not.toContain(t("ui.family.childNote"));
    expect(family).not.toContain(t("ui.family.expensesNote"));
  });
});

describe("금테", () => {
  it("중요하다고 한 창에만 두른다", () => {
    expect(html(createElement(Win, { title: "창" }))).not.toContain("win-key");
    expect(html(createElement(Win, { title: "창", important: true }))).toContain("win-key");
  });

  it("본부에서는 큰 결정 창 하나만 금테다", () => {
    const page = html(createElement(HqScreen, { game: game() }));
    expect(page.match(/win-key/g)).toHaveLength(1);
    expect(page).toContain("win win-key hq-decisions");
  });
});
