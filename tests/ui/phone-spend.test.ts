import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { CellId, TroopId } from "@engine/battle/types";
import { newGame } from "@game/newGame";
import type { Clock } from "@game/types";
import { BattleScreen } from "@ui/battle/BattleScreen";
import { useBattleStore } from "@ui/battle/battleStore";
import { BarracksScreen } from "@ui/campaign/BarracksScreen";
import { reportToOpen } from "@ui/campaign/reportPick";
import { SpendConfirm } from "@ui/campaign/SpendConfirm";
import type { FormationUnit } from "@ui/formation/store";

/** T167: 세로 화면의 첫 30분에서 나온 세 곳. */

const content = loadContent();
const store = () => useBattleStore.getState();

function units(side: "a" | "b"): FormationUnit[] {
  return content.tactics.bulwark.map((s) => ({
    id: `${side}-${s.cell}`,
    troop: s.troop as TroopId,
    cell: s.cell as CellId,
    ability: 60,
    cohesion: 50,
  }));
}

function fight(reserves: FormationUnit[]) {
  store().reset();
  useBattleStore.setState({ watchMode: "full", speed: 4 });
  store().beginFromFormation({
    aField: units("a"),
    bField: units("b"),
    aReserves: reserves,
    bReserves: [],
    generals: [],
  });
}

const spare: FormationUnit = { ...units("a")[0]!, id: "a-spare", cell: null };

/** 서버 그리기는 저장소의 처음 상태를 읽으므로 그동안만 지금 상태를 넣는다. */
function screen(): string {
  const first = useBattleStore.getInitialState();
  const saved = { ...first };
  Object.assign(first, store());
  try {
    return renderToStaticMarkup(createElement(BattleScreen, { onBack: () => undefined }));
  } finally {
    Object.assign(first, saved);
  }
}

describe("쓰기 전에 묻는다", () => {
  it("창설과 시설은 단추 모양이고, 묻는 창에는 쓰는 것과 그만두기가 있다", () => {
    const s = newGame(1, content);
    delete s.prologue;
    const page = renderToStaticMarkup(createElement(BarracksScreen, { game: s }));
    expect(page.match(/menu boxed barracks-menu/g)).toHaveLength(2);
    const ask = renderToStaticMarkup(
      createElement(SpendConfirm, {
        summary: "S",
        note: "N",
        yes: "Y",
        onYes: () => undefined,
        onNo: () => undefined,
      }),
    );
    for (const x of ["S", "N", "Y", t("ui.spend.cancel")]) expect(ask).toContain(x);
  });
});

describe("교체·지시 창", () => {
  beforeEach(() => {
    fight([]);
    store().openIntervene();
  });

  it("예비대가 없으면 교체하라고 하지 않는다", () => {
    expect(screen()).toContain(t("ui.battle.subNoReserve"));
    expect(screen()).not.toContain(t("ui.battle.subPickTarget"));
    store().selectSubTarget("a", "F4");
    expect(screen()).not.toContain(t("ui.battle.subPickReserve"));
    expect(screen()).toContain(t("ui.battle.subsLeft", { a: 0, b: 3 }));

    fight([spare]);
    store().openIntervene();
    expect(screen()).toContain(t("ui.battle.subPickTarget"));
    expect(screen()).not.toContain(t("ui.battle.subNoReserve"));
  });

  it("지시를 골라도 창이 남고, 고른 것이 표시된다. 자동은 지시를 거둔다", () => {
    const cell = units("a").find((u) => u.cell!.startsWith("M"))!.cell!;
    const on = () => screen().match(/class="active" aria-pressed="true">([^<]+)/g) ?? [];
    const before = on().length;
    expect(before).toBeGreaterThan(0);
    expect(on().some((x) => x.endsWith(t("ui.battle.middle.attack")))).toBe(false);
    store().queueMiddle(cell, "attack");
    expect(store()).toMatchObject({ intervening: true, pendingMiddle: { [cell]: "attack" } });
    expect(on().filter((x) => x.endsWith(t("ui.battle.middle.attack")))).toHaveLength(1);
    expect(on()).toHaveLength(before);
    store().queueMiddle(cell, "auto");
    expect(store().pendingMiddle).toEqual({});
    store().queueMiddle(cell, "heal");
    store().closeIntervene();
    expect(store()).toMatchObject({ phase: "playing", pendingMiddle: { [cell]: "heal" } });
  });
});

describe("리포트 화면이 처음 펼 곳", () => {
  const at = (year: number, season: number, week: number) => ({
    takenAt: { year, season, week } as Clock,
  });
  const reports: Record<string, { takenAt: Clock }> = {
    sael: at(1, 1, 6),
    lin: at(1, 0, 11),
  };
  const open = (selected: string | null, urgent?: string) =>
    reportToOpen(selected, ["heroes", "edel", "lin", "sael"], urgent, (k) => reports[k]);

  it("고른 왕국이 먼저, 던전을 골랐으면 가장 최근에 찍은 곳이다", () => {
    expect(open("edel")).toBe("edel");
    expect(open("ruinedWatch")).toBe("sael");
    expect(open(null)).toBe("sael");
    expect(open(null, "heroes")).toBe("heroes");
    expect(reportToOpen(null, ["edel", "lin"], undefined, () => undefined)).toBe("edel");
  });
});
