import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { CellId, TroopId } from "@engine/battle/types";
import { useBattleStore } from "@ui/battle/battleStore";
import type { FormationUnit, GeneralSlot } from "@ui/formation/store";

const content = loadContent();

function fieldFromTactic(side: "a" | "b", tactic: "bulwark" | "wedge" | "wings"): FormationUnit[] {
  return content.tactics[tactic].map((slot) => ({
    id: `${side}-${slot.cell}`,
    troop: slot.troop as TroopId,
    cell: slot.cell as CellId,
    ability: content.devPresets.unitAbility,
    cohesion: content.devPresets.unitCohesion,
  }));
}

function reserves(side: "a" | "b"): FormationUnit[] {
  return content.devPresets.reserves[side].map((troop, i) => ({
    id: `${side}-res-${i}`,
    troop: troop as TroopId,
    cell: null,
    ability: content.devPresets.unitAbility,
    cohesion: content.devPresets.unitCohesion,
  }));
}

const generals: GeneralSlot[] = content.devPresets.generals.map((g) => ({
  id: g.id,
  ability: content.devPresets.generalAbility,
}));

function startPlaying(): void {
  useBattleStore.getState().beginFromFormation({
    aField: fieldFromTactic("a", "bulwark"),
    bField: fieldFromTactic("b", "wedge"),
    aReserves: reserves("a"),
    bReserves: reserves("b"),
    generals,
  });
}

/** Skip duel scene so the next onSceneEnded runs stepRound with pending orders. */
function finishDuels(): void {
  const store = useBattleStore.getState();
  expect(store.scene).toBe("duels");
  store.onSceneEnded();
  expect(useBattleStore.getState().scene).toBe("round");
}

describe("battle store substitutions", () => {
  beforeEach(() => {
    useBattleStore.getState().reset();
    useBattleStore.setState({ watchMode: "full", speed: 4 });
  });

  it("살아 있는 부대를 빼는 교체가 다음 라운드에 적용된다", () => {
    startPlaying();
    finishDuels();

    const before = useBattleStore.getState();
    const victim = before.session!.units.find((u) => u.side === "a" && u.alive && u.cell === "F3");
    expect(victim).toBeDefined();
    const reserveId = before.session!.reserves.a[0]!.id;

    before.openIntervene();
    before.selectSubTarget("a", "F3");
    expect(useBattleStore.getState().subTarget).toEqual({
      side: "a",
      cell: "F3",
      outUnitId: victim!.id,
    });
    useBattleStore.getState().queueReserveIn(reserveId);

    const queued = useBattleStore.getState();
    expect(queued.pendingSubs).toHaveLength(1);
    expect(queued.pendingSubs[0]).toEqual({
      side: "a",
      outUnitId: victim!.id,
      inReserveId: reserveId,
    });
    expect(queued.subsRemaining("a")).toBe(content.balance.substitution.maxSubs);

    queued.onSceneEnded();

    const after = useBattleStore.getState();
    expect(after.session!.subsUsed.a).toBe(1);
    expect(after.subsRemaining("a")).toBe(content.balance.substitution.maxSubs - 1);
    expect(after.lastSubFailures).toEqual([]);
    const incoming = after.session!.units.find(
      (u) => u.side === "a" && u.alive && u.cell === "F3" && u.id !== victim!.id,
    );
    expect(incoming).toBeDefined();
    expect(after.session!.units.find((u) => u.id === victim!.id)?.alive).toBe(false);
    expect(after.session!.events.some((e) => e.t === "sub" && e.inUnit === incoming!.id)).toBe(
      true,
    );
  });

  it("쓰러진 칸을 메우는 교체가 다음 라운드에 적용되고 outUnitId를 쓰지 않는다", () => {
    startPlaying();
    finishDuels();

    const state = useBattleStore.getState();
    const fallen = state.session!.units.find((u) => u.side === "a" && u.alive && u.cell === "M4");
    expect(fallen).toBeDefined();
    fallen!.alive = false;
    fallen!.hp = 0;

    const reserveId = state.session!.reserves.a[0]!.id;
    state.openIntervene();
    state.selectSubTarget("a", "M4");
    const target = useBattleStore.getState().subTarget;
    expect(target).toEqual({ side: "a", cell: "M4", emptyCell: "M4" });
    expect(target?.outUnitId).toBeUndefined();

    useBattleStore.getState().queueReserveIn(reserveId);
    expect(useBattleStore.getState().pendingSubs[0]).toEqual({
      side: "a",
      emptyCell: "M4",
      inReserveId: reserveId,
    });

    useBattleStore.getState().onSceneEnded();

    const after = useBattleStore.getState();
    expect(after.session!.subsUsed.a).toBe(1);
    expect(after.lastSubFailures).toEqual([]);
    const filler = after.session!.units.find(
      (u) => u.side === "a" && u.alive && u.cell === "M4" && u.id !== fallen!.id,
    );
    expect(filler).toBeDefined();
    const subEv = after.session!.events.find((e) => e.t === "sub" && e.cell === "M4");
    expect(subEv).toBeDefined();
    if (subEv !== undefined && subEv.t === "sub") {
      expect(subEv.outUnit).toBeUndefined();
      expect(subEv.inUnit).toBe(filler!.id);
    }
  });

  it("쓰러진 부대를 outUnitId로 고르지 않는다", () => {
    startPlaying();
    finishDuels();
    const state = useBattleStore.getState();
    const dead = state.session!.units.find((u) => u.side === "a" && u.alive)!;
    dead.alive = false;
    state.openIntervene();
    state.selectSubTarget("a", dead.cell);
    const target = useBattleStore.getState().subTarget;
    expect(target?.emptyCell).toBe(dead.cell);
    expect(target?.outUnitId).toBeUndefined();
  });
});
