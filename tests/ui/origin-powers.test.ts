import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { setLocale, t } from "@content/text";
import { startBattle } from "@engine/battle/simulate";
import type { ArmyInput, CellId, PowerId, Side, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { deployView } from "@game/deployView";
import { duelForecast } from "@game/duelForecast";
import { advanceWeek, declareExpedition } from "@game/expedition";
import { openReport } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { GameState, LineageId } from "@game/types";
import { unitsAt } from "@render/battle/timeline";
import { barsAt, duelTrack } from "@render/duel/plan";
import { battleReview } from "@ui/battle/battleReview";
import { BattleReviewPanel } from "@ui/battle/BattleReviewPanel";
import { useBattleStore } from "@ui/battle/battleStore";
import { duelText } from "@ui/battle/duelText";
import { powerEffectText, powerOptions, powerTargets } from "@ui/battle/powerMenu";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { DuelStrip } from "@ui/campaign/DuelStrip";
import { PowerLoad } from "@ui/campaign/PowerLoad";

/** T126: 출신 권능의 화면. */

const content = loadContent();
const k = content.balance.powers;
const battle = () => useBattleStore.getState();
const html = (el: ReactNode) => renderToStaticMarkup(el);
const LOADED: PowerId[] = ["fireRain", "ironWall", "gale", "deception"];

function army(side: Side, powers?: ArmyInput["powers"]): ArmyInput {
  return {
    units: content.tactics.wings.map((s) => ({
      id: `${side}-${s.cell}`,
      troop: s.troop as TroopId,
      cell: s.cell as CellId,
      ability: 65,
      cohesion: 50,
    })),
    reserves: [],
    ...(powers === undefined ? {} : { powers }),
  };
}

/** 플레이어가 player 진영에 서는 전투. */
function begin(player: Side, deceive?: CellId, uses = 2): void {
  battle().reset();
  useBattleStore.setState({ watchMode: "full", speed: 4 });
  const powers = { loaded: LOADED, uses, ...(deceive === undefined ? {} : { deceive }) };
  const input = {
    a: army("a", player === "a" ? powers : undefined),
    b: army("b", player === "b" ? powers : undefined),
    recordEvents: true,
  };
  battle().beginFromSession(startBattle(input, content, createRng(5)), player);
}
const shown = () => unitsAt(battle().displayUnits, battle().timeline, battle().timeMs);

function endScene(): void {
  while (!battle().tick(100));
  battle().onSceneEnded();
}

/** 대악마가 원정지에 닿았고, 적의 칸까지 안다. */
function atGate(lineage: LineageId, level: 2 | 3 = 3): GameState {
  let s = atRank(newGame(3, content, lineage), "greatDemon", content);
  delete s.prologue;
  s.lord.powers = lineage === "shadow" ? ["deception", "dreadCry"] : ["dreadCry", "bloodPact"];
  const f = s.player.formation;
  const declared = declareExpedition(
    s,
    { kind: "kingdom", id: "edel" },
    Object.values(f.cells) as string[],
    f.reserves,
    content,
  );
  if (!declared.ok) throw new Error(declared.error);
  s = declared.state;
  while (s.expeditions[0]!.phase !== "battle") {
    const r = advanceWeek(s, "continue", content);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  openReport(s, "edel", level, content, createRng(1));
  return s;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  battle().reset();
});
afterEach(() => {
  setLocale("ko");
  battle().reset();
  useCampaignStore.setState({ game: null, screen: "keep" });
});

describe("배치의 권능 탭", () => {
  it.each(["ko", "en"] as const)("%s: 제 출신의 권능만 보이고 빈칸이 남지 않는다", (locale) => {
    setLocale(locale);
    const own = { ember: 0, ironhorn: 1, shadow: 2, windmane: 3 } as const;
    const names = (["fireRain", "ironWall", "deception", "gale"] as const).map((p) =>
      powerEffectText(p, content.balance),
    );
    for (const [lineage, i] of Object.entries(own)) {
      const s = atRank(newGame(3, content, lineage as LineageId), "fiend", content);
      const page = html(createElement(PowerLoad, { game: s }));
      expect(names.map((n) => page.includes(n))).toEqual(names.map((_, n) => n === i));
      expect(page).not.toMatch(/[{}]/);
    }
  });

  it("기만은 겹친 결투에서 고르고, 적의 칸을 모르거나 겹침이 없으면 까닭을 말한다", () => {
    const s = atGate("shadow");
    const view = deployView(s, content)!;
    const duels = duelForecast(s, view, view.formation.cells, content);
    expect(duels.length).toBeGreaterThan(0);
    const page = (over: { seesCells?: boolean; none?: boolean; game?: GameState }) =>
      html(
        createElement(PowerLoad, {
          game: over.game ?? s,
          deceive: {
            duels: over.none === true ? [] : duels,
            seesCells: over.seesCells ?? true,
            chosen: duels[0]!.cell,
            unitName: () => undefined,
            onChoose: () => undefined,
          },
        }),
      );
    expect(page({})).toContain(t("ui.deceive.note"));
    expect(page({})).toContain(t("ui.deceive.clear"));
    expect(page({ none: true })).toContain(t("ui.deceive.noDuel"));
    expect(page({ none: true, seesCells: false })).toContain(t("ui.deceive.noIntel"));
    const unloaded = structuredClone(s);
    unloaded.lord.powers = ["dreadCry", "bloodPact"];
    expect(page({ game: unloaded })).not.toContain(t("ui.deceive.title"));
  });

  it("고른 결투는 결투 줄에 유불리 대신 기만으로 적힌다", () => {
    const duel = {
      cell: "F4" as const,
      mark: "deceived" as const,
      ourUnitId: "u",
      enemyTroop: "shield" as const,
      enemyHasGeneral: true,
    };
    const strip = (cell?: CellId) =>
      html(
        createElement(DuelStrip, { duels: [duel], cell, unitName: () => undefined, stale: false }),
      );
    expect(strip()).toContain(t("ui.duel.mark.deceived"));
    expect(strip("F4")).toContain(t("ui.duel.why.deceived"));
  });

  it("고른 칸이 전투에 실리고, 고를 수 없는 칸은 버린다", () => {
    const fight = (s: GameState, pick: (cells: CellId[]) => CellId) => {
      const view = deployView(s, content)!;
      const cells = view.formation.cells;
      useCampaignStore.setState({ game: s });
      const same = Object.keys(cells).filter(
        (c) => c in s.kingdoms.edel!.formation.cells,
      ) as CellId[];
      const cell = pick(same);
      expect(useCampaignStore.getState().fight(cells, view.formation.reserves, cell)).toBe(true);
      return { cell, session: battle().session! };
    };
    const good = fight(atGate("shadow"), (c) => c[0]!);
    expect(good.session.powersUsed).toMatchObject([{ power: "deception", cell: good.cell }]);
    const blind = fight(atGate("shadow", 2), (c) => c[0]!);
    expect(blind.session.powersUsed).toEqual([]);
    expect(blind.session.lastPowerFailures).toEqual([]);
    const other = fight(atGate("ember"), (c) => c[0]!);
    expect(other.session.powersUsed).toEqual([]);
  });
});

describe("전투의 권능 창", () => {
  it.each(["a", "b"] as const)("플레이어 %s: 셋은 우리 쪽 전장을 눌러 고른다", (player) => {
    begin(player);
    battle().openPowers();
    const cases = [
      ["fireRain", "B", k.fireRain.rangedMult - 1],
      ["ironWall", "F", 1 - k.ironWall.takenMult],
      ["gale", "F", k.gale.chargeMult - 1],
    ] as const;
    for (const [power, row, ratio] of cases) {
      battle().pickPower(power);
      const targets = powerTargets(shown(), power, content.balance);
      expect(targets.length).toBeGreaterThan(0);
      for (const { aim, changes, cells } of targets) {
        expect(cells).toEqual([{ side: "a", cell: `${row}${aim.lane}` }]);
        expect(changes).toMatchObject([{ stat: power, delta: Math.round(ratio * 100) }]);
        if (power === "gale") expect([1, 2, 6, 7]).toContain(aim.lane);
      }
      const { lane } = targets[0]!.aim;
      battle().aimPowerAt("b", `${row}${lane}` as CellId);
      expect(battle().powerPick).toEqual({ power });
      battle().aimPowerAt("a", `${row}${lane}` as CellId);
      expect(battle().powerPick).toEqual({ power, lane });
    }
    battle().queuePower();
    battle().togglePause();
    endScene();
    expect(battle().session!.powersUsed).toMatchObject([{ side: player, power: "gale", round: 1 }]);
  });

  it("기만은 전투가 시작되면 고를 수 없고 까닭이 보인다", () => {
    begin("a");
    const state = () =>
      powerOptions(battle().session!, "a", []).find((o) => o.power === "deception")!.state;
    expect(state()).toBe("onlyBefore");
    battle().openPowers();
    battle().pickPower("deception");
    expect(battle().powerPick).toBeNull();
    begin("a", "F2");
    expect(state()).toBe("used");
  });
});

describe("기만의 장면과 기록", () => {
  it.each(["a", "b"] as const)("플레이어 %s: 우리 쪽 허상이 베이고 막대는 그대로다", (player) => {
    begin(player, "F2");
    const { timeline, session, displayUnits } = battle();
    const duels = timeline!.cues.filter((c) => c.kind === "duel");
    const cue = duels.find((c) => c.cell === "F2")!;
    expect(cue).toMatchObject({ deceived: "a", result: "draw" });
    expect(duels.filter((c) => c.deceived !== undefined)).toHaveLength(1);
    expect(barsAt(cue, 100, cue.dur)).toMatchObject({ aHp: 100, bHp: 100 });
    // 허상은 제자리에 서 있고 상대만 벤다.
    expect(new Set(duelTrack(cue, "a", 100).map((x) => x.pose))).not.toContain("recoil");
    expect(duelTrack(cue, "b", 100).map((x) => x.pose)).toContain("slash");
    const heard = timeline!.sounds.filter((s) => s.at >= cue.at && s.at < cue.at + cue.dur);
    expect(heard.map((s) => s.id)).toEqual(["sfx.power.deception", "sfx.duel.draw"]);
    expect(duelText(cue, displayUnits, content.balance.duel, {}).outcome).toBe(
      t("ui.duelStage.deceived", { pct: Math.round(content.balance.duel.drawHpRatio * 100) }),
    );
    const review = battleReview(session!, player);
    const record = review.wings.flatMap((w) => w.duels).find((d) => d.cell === "F2")!;
    expect(record).toMatchObject({ result: "draw", deceived: true, ourLeft: 100, enemyLeft: 100 });
    // 0라운드는 라운드별 기록에 서지 않는다.
    expect(review.rounds.map((r) => r.round)).not.toContain(0);
    expect(html(createElement(BattleReviewPanel, { review }))).toContain(t("power.deception"));
  });

  it("헛짚으면 전투가 열릴 때 까닭이 보이고 횟수가 남는다", () => {
    const used = content.tactics.wings.map((s) => s.cell);
    begin(
      "a",
      (["F4", "M1", "B4", "F3"] as CellId[]).find((c) => !used.includes(c))!,
    );
    const { session, lastPowerFailures } = battle();
    expect(lastPowerFailures).toMatchObject([{ reason: "noDuel" }]);
    expect(t("ui.power.fail.noDuel")).not.toBe("ui.power.fail.noDuel");
    expect(session!.powersUsed).toEqual([]);
  });
});
