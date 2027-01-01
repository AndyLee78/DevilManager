import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { setLocale, t } from "@content/text";
import { startBattle } from "@engine/battle/simulate";
import type { ArmyInput, CellId, Side, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { BattleScreen } from "@ui/battle/BattleScreen";
import { useBattleStore } from "@ui/battle/battleStore";

/** T173: 휴대폰에서 메뉴를 열지 않고 쓰는 권능과 교체. */

const content = loadContent();
const store = () => useBattleStore.getState();

const army = (side: Side): ArmyInput => ({
  units: content.tactics.bulwark.map((s) => ({
    id: `${side}-${s.cell}`,
    troop: s.troop as TroopId,
    cell: s.cell as CellId,
    ability: 60,
    cohesion: 50,
  })),
  reserves: [],
});

function begin(powers: boolean) {
  store().reset();
  useBattleStore.setState({ watchMode: "full", speed: 1 });
  const a = army("a");
  if (powers) a.powers = { loaded: ["dreadCry"], uses: 1 };
  store().beginFromSession(
    startBattle({ a, b: army("b"), recordEvents: true }, content, createRng(5)),
    "a",
  );
}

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

const quick = (html: string) =>
  /<div class="battle-quick-orders">(.*?)<\/div>/.exec(html)?.[1] ?? "";

beforeEach(() => store().reset());
afterEach(() => setLocale("ko"));

describe("메뉴 밖의 권능과 교체", () => {
  it("교체·지시는 늘 있고, 권능은 장전했을 때만 남은 횟수와 함께 있다", () => {
    begin(false);
    expect(quick(screen())).toContain(t("ui.battle.intervene"));
    expect(quick(screen()).match(/<button/g)).toHaveLength(1);
    begin(true);
    expect(quick(screen())).toContain(t("ui.power.button", { n: 1 }));
  });

  it.each(["ko", "en"] as const)("%s: 걸어 둔 권능을 메뉴 밖에서도 알린다", (lang) => {
    setLocale(lang);
    begin(true);
    expect(screen()).not.toContain("battle-quick-notes");
    store().openPowers();
    store().pickPower("dreadCry");
    store().aimPower({ lane: 4 });
    store().queuePower();
    const html = screen();
    const note = /<p class="battle-quick-notes".*?<\/p>/.exec(html)?.[0] ?? "";
    expect(note).toContain(t("power.dreadCry"));
    expect(quick(html)).toContain(t("ui.power.button", { n: 0 }));
  });

  it("걸어 둔 중열 지시를 알린다", () => {
    begin(false);
    const mid = store().session!.units.find((u) => u.side === "a" && u.cell.startsWith("M"))!;
    store().openIntervene();
    store().queueMiddle(mid.cell, "attack");
    store().closeIntervene();
    expect(screen()).toContain(t("ui.battle.pendingMiddle"));
  });

  it("끝난 전투에는 없다", () => {
    begin(true);
    store().setWatchMode("result");
    expect(quick(screen())).toBe("");
  });
});
