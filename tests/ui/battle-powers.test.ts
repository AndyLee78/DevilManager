import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { setLocale, t } from "@content/text";
import { startBattle } from "@engine/battle/simulate";
import type { ArmyInput, CellId, PowerId, Side, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { unitsAt, type UnitSnapshot } from "@render/battle/timeline";
import { battleReview } from "@ui/battle/battleReview";
import { useBattleStore, type WatchMode } from "@ui/battle/battleStore";
import { PowerPanel } from "@ui/battle/PowerPanel";
import { changesText, changeText, powerTarget, powerTargets } from "@ui/battle/powerMenu";

/** T122: 전투 화면의 권능. 화면은 재생된 것만 읽고, 고른 것은 다음 라운드에 듣는다. */

const content = loadContent();
const k = content.balance.powers;
const store = () => useBattleStore.getState();
const ALL: PowerId[] = ["dreadCry", "bloodPact", "shadowVeil", "dominion"];

function army(side: Side): ArmyInput {
  return {
    units: content.tactics.bulwark.map((s) => ({
      id: `${side}-${s.cell}`,
      troop: s.troop as TroopId,
      cell: s.cell as CellId,
      ability: 65,
      cohesion: 50,
    })),
    reserves: [],
  };
}

function begin(mode: WatchMode, player: Side = "a", uses = 2, loaded = ALL): void {
  store().reset();
  useBattleStore.setState({ watchMode: mode, speed: 4 });
  const input = { a: army("a"), b: army("b"), recordEvents: true };
  input[player] = { ...input[player], powers: { loaded, uses } };
  store().beginFromSession(startBattle(input, content, createRng(5)), player);
}

function endScene(): void {
  while (!store().tick(100));
  store().onSceneEnded();
}

const shown = () => unitsAt(store().displayUnits, store().timeline, store().timeMs);

/** 권능 창을 열어 처음 쓸 수 있는 곳에 쓴다. */
function use(power: PowerId): void {
  store().openPowers();
  store().pickPower(power);
  store().aimPower(powerTargets(shown(), power, content.balance)[0]!.aim);
  store().queuePower();
}

const snap = (over: Partial<UnitSnapshot> = {}): UnitSnapshot => ({
  id: "b-F2",
  side: "b",
  cell: "F2",
  troop: "shield",
  hp: 100,
  maxHp: 200,
  morale: 63,
  alive: true,
  ...over,
});

beforeEach(() => store().reset());
afterEach(() => setLocale("ko"));

describe("권능을 쓰고 거두기", () => {
  it.each([
    ["full", "a"],
    ["full", "b"],
    ["highlight", "a"],
    ["highlight", "b"],
  ] as const)("%s, 플레이어 %s: 고른 권능이 다음 라운드에 듣고 예약이 비워진다", (mode, player) => {
    begin(mode, player);
    use("dreadCry");
    expect(store().phase).toBe("paused");
    expect(store().pendingPowers).toHaveLength(1);
    store().togglePause();
    endScene();
    const s = store();
    expect(s.session!.powersUsed).toMatchObject([{ side: player, power: "dreadCry" }]);
    expect(s.pendingPowers).toEqual([]);
    expect(s.lastPowerFailures).toEqual([]);
    // 플레이어는 화면에서 늘 a다.
    const cue = s.timeline!.cues.find((c) => c.kind === "power");
    expect(cue).toMatchObject({ side: "a", power: "dreadCry" });
  });

  it.each(["full", "highlight"] as const)("%s: 거두면 쓰지 않은 것과 같은 전투다", (mode) => {
    begin(mode);
    endScene();
    const plain = structuredClone(store().session!.units);
    begin(mode);
    use("dreadCry");
    store().cancelPower("dreadCry");
    expect(store().pendingPowers).toEqual([]);
    store().togglePause();
    endScene();
    expect(store().session!.units).toEqual(plain);
    expect(store().session!.powersUsed).toEqual([]);
  });

  it("「결과만」으로 바꾸면 고른 권능까지 쓰고, 남은 지시 없이 끝난다", () => {
    begin("full");
    use("dreadCry");
    store().openPowers();
    store().pickPower("dominion");
    store().setWatchMode("result");
    const s = store();
    expect(s.phase).toBe("finished");
    expect(s.pendingPowers).toEqual([]);
    expect(s.powerOpen).toBe(false);
    expect(s.powerPick).toBeNull();
    expect(s.result()!.powersUsed).toMatchObject([{ power: "dreadCry" }]);
  });

  it("거둔 뒤 「결과만」으로 바꾸면 권능 없이 끝난다", () => {
    begin("full");
    use("dreadCry");
    store().cancelPower("dreadCry");
    store().setWatchMode("result");
    expect(store().phase).toBe("finished");
    expect(store().result()!.powersUsed ?? []).toEqual([]);
  });

  it("예약한 것도 횟수로 세고, 예약하거나 쓴 권능은 다시 고를 수 없다", () => {
    begin("full", "a", 1);
    use("dreadCry");
    store().openPowers();
    for (const p of ALL) {
      store().pickPower(p);
      expect(store().powerPick).toBeNull();
    }
    store().cancelPower("dreadCry");
    store().pickPower("dominion");
    expect(store().powerPick).toEqual({ power: "dominion" });
  });

  it("전장을 눌러 레인을 고른다. 아군 쪽이나 적이 없는 레인은 듣지 않는다", () => {
    begin("full");
    store().openPowers();
    store().pickPower("dreadCry");
    store().aimPowerAt("a", "F4");
    expect(store().powerPick).toEqual({ power: "dreadCry" });
    store().queuePower();
    expect(store().pendingPowers).toEqual([]);
    store().aimPowerAt("b", "M4");
    expect(store().powerPick).toEqual({ power: "dreadCry", lane: 4 });
  });

  it("권능을 쓰지 않으면 창이 뜨거나 멈추지 않고 끝까지 간다", () => {
    begin("full");
    for (let i = 0; i < 400 && store().phase !== "finished"; i += 1) {
      expect(store().phase).toBe("playing");
      expect(store().powerOpen).toBe(false);
      endScene();
    }
    expect(store().phase).toBe("finished");
  });
});

describe("권능 창이 보이는 숫자", () => {
  it("사기 막대가 없는 적의 사기는 숫자로도 문장으로도 새지 않는다", () => {
    const texts = [51, 63, 88].map((morale) =>
      changesText(
        powerTarget([snap({ morale })], "dreadCry", { lane: 2 }, content.balance).changes,
      ),
    );
    expect(new Set(texts).size).toBe(1);
    expect(texts[0]).toContain(`−${k.dreadCry.morale}`);
    const c = powerTarget([snap()], "dreadCry", { lane: 2 }, content.balance).changes[0]!;
    expect(c.from).toBeUndefined();
    expect(c.to).toBeUndefined();
  });

  it("사기 막대가 떠 있으면 지금과 뒤의 값을 보인다. 0 아래로는 적지 않는다", () => {
    const at = (morale: number) =>
      powerTarget([snap({ morale })], "dreadCry", { lane: 2 }, content.balance).changes[0]!;
    expect(at(40)).toMatchObject({ from: 40, to: 40 - k.dreadCry.morale });
    expect(at(5)).toMatchObject({ from: 5, to: 0 });
  });

  it("창의 글에는 세션이 미리 안 라운드의 끝이 나오지 않는다", () => {
    begin("full");
    endScene();
    store().openPowers();
    store().pickPower("dreadCry");
    const s = store();
    const page = () =>
      renderToStaticMarkup(
        createElement(PowerPanel, {
          options: [{ power: "dreadCry", state: "ready" }],
          left: 1,
          pick: store().powerPick,
          units: shown(),
          balance: content.balance,
          unitName: (id: string) => id,
          onPick: () => undefined,
          onAim: () => undefined,
          onUse: () => undefined,
          onCancel: () => undefined,
          onClose: () => undefined,
        }),
      );
    const before = page();
    // 세션의 부대를 마구 바꿔도 창은 그대로다.
    for (const u of s.session!.units) Object.assign(u, { hp: 1, morale: 1, alive: false });
    expect(page()).toBe(before);
    // 적의 이름과 능력은 적지 않는다.
    expect(before).not.toContain("b-F");
    expect(before).not.toContain("%");
  });

  it("핏빛 계약은 체력이 빈 아군만 고르고, 창의 숫자가 전투에 들어간 값과 같다", () => {
    begin("full");
    const full = [snap({ side: "a", hp: 200 }), snap({ side: "a", id: "x", hp: 0, alive: false })];
    expect(powerTargets(full, "bloodPact", content.balance)).toEqual([]);
    // 라운드의 끝까지 보고 고른다.
    endScene();
    while (!store().tick(100));
    const target = powerTargets(shown(), "bloodPact", content.balance)[0]!;
    const change = target.changes[0]!;
    store().openPowers();
    store().pickPower("bloodPact");
    store().aimPower(target.aim);
    store().queuePower();
    store().onSceneEnded();
    const e = store().session!.events.find((x) => x.t === "power")!;
    expect(e.t === "power" && Math.round(e.targets[0]!.hp)).toBe(change.to);
    expect(changeText(change)).toContain(`${change.from} → ${change.to}`);
  });

  it("장막은 양옆 레인의 후열까지 밝히고, 군림은 부대 수로 묶어 적는다", () => {
    const back = [1, 2, 3, 5].map((l) => snap({ id: `b-B${l}`, cell: `B${l}` as CellId }));
    const veil = powerTarget(back, "shadowVeil", { lane: 2 }, content.balance);
    expect(veil.cells.map((c) => c.cell)).toEqual(["B1", "B2", "B3"]);
    expect(veil.changes).toHaveLength(3);
    const ours = back.map((u) => ({ ...u, side: "a" as const }));
    const all = powerTarget(ours, "dominion", {}, content.balance);
    expect(changesText(all.changes)).toBe(
      t("ui.power.change.group", { n: 4, d: `+${k.dominion.morale}` }),
    );
  });
});

describe("복기", () => {
  it("쓴 라운드에 권능이 적힌다", () => {
    begin("full");
    use("dreadCry");
    store().setWatchMode("result");
    const review = battleReview(store().session!, "a");
    expect(review.rounds.flatMap((r) => r.powers)).toMatchObject([
      { power: "dreadCry", side: "a" },
    ]);
  });
});
