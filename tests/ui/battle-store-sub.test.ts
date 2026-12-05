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
  it("들어온 부대가 입장 라운드의 표시 스냅숏과 타임라인에 있다", () => {
    startPlaying();
    finishDuels();
    const state = useBattleStore.getState();
    const victim = state.session!.units.find((u) => u.side === "a" && u.alive && u.cell === "F3")!;
    const reserveId = state.session!.reserves.a[0]!.id;
    state.openIntervene();
    state.selectSubTarget("a", "F3");
    useBattleStore.getState().queueReserveIn(reserveId);
    useBattleStore.getState().onSceneEnded();

    const after = useBattleStore.getState();
    const sub = after.session!.events.find((e) => e.t === "sub" && e.outUnit === victim.id);
    expect(sub).toBeDefined();
    if (sub === undefined || sub.t !== "sub") return;
    const shown = after.displayUnits.find((u) => u.id === sub.inUnit);
    expect(shown).toBeDefined();
    expect(shown!.cell).toBe("F3");
    expect(shown!.hp).toBe(sub.hp);
    expect(shown!.maxHp).toBe(sub.maxHp);
    expect(shown!.morale).toBe(sub.morale);
    expect(after.timeline!.cues.some((c) => c.kind === "sub" && c.inUnit === sub.inUnit)).toBe(
      true,
    );
  });

  it("같은 예비대는 두 번 예약되지 않고, 같은 칸 예약은 새 것으로 바뀐다", () => {
    startPlaying();
    finishDuels();
    const state = useBattleStore.getState();
    const [r0, r1] = state.session!.reserves.a;

    state.openIntervene();
    useBattleStore.getState().selectSubTarget("a", "F3");
    useBattleStore.getState().queueReserveIn(r0!.id);
    useBattleStore.getState().openIntervene();
    useBattleStore.getState().selectSubTarget("a", "F4");
    useBattleStore.getState().queueReserveIn(r0!.id);
    expect(useBattleStore.getState().pendingSubs).toHaveLength(1);

    useBattleStore.getState().openIntervene();
    useBattleStore.getState().selectSubTarget("a", "F3");
    useBattleStore.getState().queueReserveIn(r1!.id);
    const pending = useBattleStore.getState().pendingSubs;
    expect(pending).toHaveLength(1);
    expect(pending[0]!.inReserveId).toBe(r1!.id);
  });
});
