import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { __resetFormationIdsForTests, useFormationStore } from "@ui/formation/store";

describe("formation store", () => {
  beforeEach(() => {
    __resetFormationIdsForTests();
    useFormationStore.setState({
      phase: "formation",
      aField: [],
      bField: [],
      aReserves: [],
      bReserves: [],
      selectedId: null,
      heldId: null,
      hideEnemy: false,
      editingSide: "a",
    });
  });

  it("전술 버튼이 fixture와 같은 칸을 채운다", () => {
    const content = loadContent();
    const store = useFormationStore.getState();
    store.applyTactic("a", "bulwark");
    store.applyTactic("b", "wedge");

    const aCells = useFormationStore
      .getState()
      .aField.map((u) => ({ cell: u.cell, troop: u.troop }))
      .sort((x, y) => String(x.cell).localeCompare(String(y.cell)));
    const bCells = useFormationStore
      .getState()
      .bField.map((u) => ({ cell: u.cell, troop: u.troop }))
      .sort((x, y) => String(x.cell).localeCompare(String(y.cell)));

    const expectA = [...content.tactics.bulwark]
      .map((s) => ({ cell: s.cell, troop: s.troop }))
      .sort((x, y) => x.cell.localeCompare(y.cell));
    const expectB = [...content.tactics.wedge]
      .map((s) => ({ cell: s.cell, troop: s.troop }))
      .sort((x, y) => x.cell.localeCompare(y.cell));

    expect(aCells).toEqual(expectA);
    expect(bCells).toEqual(expectB);
  });

  it("11개가 아니면 시작 버튼이 꺼진다", () => {
    const store = useFormationStore.getState();
    store.applyTactic("a", "bulwark");
    store.applyTactic("b", "wedge");
    expect(store.startGate().ok).toBe(true);

    const aField = useFormationStore.getState().aField.slice(0, 10);
    useFormationStore.setState({ aField });
    expect(useFormationStore.getState().startGate()).toEqual({
      ok: false,
      reasonKey: "ui.formation.start.needEleven",
    });
  });

  it("겹친 칸이면 시작할 수 없다", () => {
    useFormationStore.getState().applyTactic("a", "bulwark");
    useFormationStore.getState().applyTactic("b", "wedge");
    const field = useFormationStore.getState().aField;
    const firstCell = field[0]?.cell;
    if (firstCell === null || firstCell === undefined) {
      throw new Error("empty field");
    }
    const aField = field.map((u, i) => (i === 1 ? { ...u, cell: firstCell } : u));
    useFormationStore.setState({ aField });
    expect(useFormationStore.getState().startGate().reasonKey).toBe("ui.formation.start.overlap");
  });

  it("같은 칸의 상대를 예상 결투 상대로 돌려준다", () => {
    useFormationStore.getState().applyTactic("a", "bulwark");
    useFormationStore.getState().applyTactic("b", "wedge");
    // F2 is on both bulwark and wedge
    const foe = useFormationStore.getState().expectedDuelOpponent("a", "F2");
    expect(foe?.cell).toBe("F2");
    expect(foe?.troop).toBe("shield");
  });

  it("전투 스텁으로 넘어가도 필드 칸이 유지된다", () => {
    useFormationStore.getState().applyTactic("a", "bulwark");
    useFormationStore.getState().applyTactic("b", "wings");
    const before = useFormationStore
      .getState()
      .aField.map((u) => u.cell)
      .sort()
      .join(",");
    useFormationStore.getState().startBattle();
    expect(useFormationStore.getState().phase).toBe("battleStub");
    const after = useFormationStore
      .getState()
      .aField.map((u) => u.cell)
      .sort()
      .join(",");
    expect(after).toBe(before);
  });

  it("예비대 5개와 능력·연대·장군 능력을 프리셋에서 읽는다", () => {
    const content = loadContent();
    useFormationStore.getState().applyTactic("a", "bulwark");
    useFormationStore.getState().applyTactic("b", "wedge");
    const state = useFormationStore.getState();
    expect(state.aReserves).toHaveLength(5);
    expect(state.bReserves).toHaveLength(5);
    expect(state.aReserves.map((u) => u.troop)).toEqual(content.devPresets.reserves.a);
    expect(state.aField[0]?.ability).toBe(content.devPresets.unitAbility);
    expect(state.aField[0]?.cohesion).toBe(content.devPresets.unitCohesion);
    expect(state.generals.every((g) => g.ability === content.devPresets.generalAbility)).toBe(true);
  });

  it("탭 선택 → 빈 칸 탭 → 이동한다", () => {
    useFormationStore.getState().applyTactic("a", "bulwark");
    useFormationStore.getState().applyTactic("b", "wedge");
    const unit = useFormationStore.getState().unitAt("a", "F2");
    if (unit === undefined) {
      throw new Error("missing F2");
    }
    expect(useFormationStore.getState().unitAt("a", "F4")).toBeUndefined();

    useFormationStore.getState().selectUnit(unit.id);
    useFormationStore.getState().placeOnCell("a", "F2"); // same-cell tap keeps selection
    expect(useFormationStore.getState().selectedId).toBe(unit.id);

    useFormationStore.getState().placeOnCell("a", "F4");
    expect(useFormationStore.getState().unitAt("a", "F4")?.id).toBe(unit.id);
    expect(useFormationStore.getState().unitAt("a", "F2")).toBeUndefined();
  });

  it("탭 선택 → 찬 칸 탭 → 맞바꾼다", () => {
    useFormationStore.getState().applyTactic("a", "bulwark");
    useFormationStore.getState().applyTactic("b", "wedge");
    const first = useFormationStore.getState().unitAt("a", "F2");
    const second = useFormationStore.getState().unitAt("a", "F3");
    if (first === undefined || second === undefined) {
      throw new Error("missing units");
    }

    useFormationStore.getState().selectUnit(first.id);
    useFormationStore.getState().placeOnCell("a", "F3");
    expect(useFormationStore.getState().unitAt("a", "F3")?.id).toBe(first.id);
    expect(useFormationStore.getState().unitAt("a", "F2")?.id).toBe(second.id);
  });
});
