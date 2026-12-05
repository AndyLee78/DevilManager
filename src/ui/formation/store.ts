import { create } from "zustand";
import { loadContent } from "@content/load";
import type { CellId, Side, TroopId } from "@engine/battle/types";
import { makeCell } from "@render/layout";

export type TacticId = "bulwark" | "wedge" | "wings";
export type ScreenPhase = "formation" | "battleStub";

export interface FormationUnit {
  id: string;
  troop: TroopId;
  cell: CellId | null;
  ability: number;
  cohesion: number;
  generalId?: string;
}

export interface GeneralSlot {
  id: string;
  ability: number;
}

export interface StartGate {
  ok: boolean;
  reasonKey?: string;
}

interface FormationState {
  phase: ScreenPhase;
  aField: FormationUnit[];
  bField: FormationUnit[];
  aReserves: FormationUnit[];
  bReserves: FormationUnit[];
  generals: GeneralSlot[];
  hideEnemy: boolean;
  editingSide: Side;
  selectedId: string | null;
  hover: { side: Side; cell: CellId } | null;
  focus: { side: Side; cell: CellId };
  heldId: string | null;
  applyTactic: (side: Side, tactic: TacticId) => void;
  setHideEnemy: (value: boolean) => void;
  setEditingSide: (side: Side) => void;
  selectUnit: (id: string | null) => void;
  setHover: (hover: { side: Side; cell: CellId } | null) => void;
  setFocus: (focus: { side: Side; cell: CellId }) => void;
  assignGeneral: (unitId: string, generalId: string | null) => void;
  placeOnCell: (side: Side, cell: CellId) => void;
  moveSelectedToReserve: () => void;
  pickOrPlaceAtFocus: () => void;
  dragDrop: (unitId: string, side: Side, cell: CellId) => void;
  startGate: () => StartGate;
  startBattle: () => void;
  backToFormation: () => void;
  fieldOf: (side: Side) => FormationUnit[];
  reservesOf: (side: Side) => FormationUnit[];
  findUnit: (id: string) => FormationUnit | undefined;
  unitAt: (side: Side, cell: CellId) => FormationUnit | undefined;
  expectedDuelOpponent: (side: Side, cell: CellId) => FormationUnit | undefined;
}

const content = loadContent();
const presets = content.devPresets;

let nextId = 1;
function uid(prefix: string): string {
  const id = `${prefix}-${nextId}`;
  nextId += 1;
  return id;
}

function unitsFromTactic(side: Side, tactic: TacticId): FormationUnit[] {
  const slots = content.tactics[tactic];
  return slots.map((slot) => ({
    id: uid(`${side}-${slot.cell}`),
    troop: slot.troop,
    cell: slot.cell as CellId,
    ability: presets.unitAbility,
    cohesion: presets.unitCohesion,
  }));
}

function defaultReserves(side: Side): FormationUnit[] {
  return presets.reserves[side].map((troop, index) => ({
    id: uid(`${side}-reserve-${index}`),
    troop,
    cell: null,
    ability: presets.unitAbility,
    cohesion: presets.unitCohesion,
  }));
}

function defaultGenerals(): GeneralSlot[] {
  return presets.generals.map((g) => ({
    id: g.id,
    ability: presets.generalAbility,
  }));
}

function mutateList(
  list: FormationUnit[],
  id: string,
  patch: Partial<FormationUnit>,
): FormationUnit[] {
  return list.map((u) => (u.id === id ? { ...u, ...patch } : u));
}

function removeFrom(list: FormationUnit[], id: string): FormationUnit[] {
  return list.filter((u) => u.id !== id);
}

function findEverywhere(
  state: Pick<FormationState, "aField" | "bField" | "aReserves" | "bReserves">,
  id: string,
): { unit: FormationUnit; where: "aField" | "bField" | "aReserves" | "bReserves" } | undefined {
  for (const where of ["aField", "bField", "aReserves", "bReserves"] as const) {
    const unit = state[where].find((u) => u.id === id);
    if (unit !== undefined) {
      return { unit, where };
    }
  }
  return undefined;
}

function sideFieldKey(side: Side): "aField" | "bField" {
  return side === "a" ? "aField" : "bField";
}

function sideReserveKey(side: Side): "aReserves" | "bReserves" {
  return side === "a" ? "aReserves" : "bReserves";
}

function validateSide(units: FormationUnit[]): StartGate {
  const onField = units.filter((u) => u.cell !== null);
  if (onField.length !== 11) {
    return { ok: false, reasonKey: "ui.formation.start.needEleven" };
  }
  const seen = new Set<string>();
  for (const u of onField) {
    if (u.cell === null) {
      continue;
    }
    if (seen.has(u.cell)) {
      return { ok: false, reasonKey: "ui.formation.start.overlap" };
    }
    seen.add(u.cell);
  }
  return { ok: true };
}

function owningSide(where: "aField" | "bField" | "aReserves" | "bReserves"): Side {
  return where.startsWith("a") ? "a" : "b";
}

function placeUnitOnCell(
  state: FormationState,
  unitId: string,
  side: Side,
  cell: CellId,
): Partial<FormationState> {
  const found = findEverywhere(state, unitId);
  if (found === undefined || owningSide(found.where) !== side) {
    return {};
  }
  const fieldKey = sideFieldKey(side);
  const reserveKey = sideReserveKey(side);
  const occupant = state[fieldKey].find((u) => u.cell === cell && u.id !== unitId);

  const lists: Record<typeof found.where, FormationUnit[]> = {
    aField: [...state.aField],
    bField: [...state.bField],
    aReserves: [...state.aReserves],
    bReserves: [...state.bReserves],
  };

  lists[found.where] = removeFrom(lists[found.where], unitId);

  if (occupant !== undefined) {
    lists[fieldKey] = removeFrom(lists[fieldKey], occupant.id);
    if (found.unit.cell !== null && found.where === fieldKey) {
      lists[fieldKey] = [...lists[fieldKey], { ...occupant, cell: found.unit.cell }];
    } else {
      lists[reserveKey] = [...lists[reserveKey], { ...occupant, cell: null }];
    }
  }

  lists[fieldKey] = [...lists[fieldKey], { ...found.unit, cell }];

  return {
    aField: lists.aField,
    bField: lists.bField,
    aReserves: lists.aReserves,
    bReserves: lists.bReserves,
    selectedId: null,
    heldId: null,
  };
}

export const useFormationStore = create<FormationState>((set, get) => ({
  phase: "formation",
  aField: unitsFromTactic("a", "bulwark"),
  bField: unitsFromTactic("b", "wedge"),
  aReserves: defaultReserves("a"),
  bReserves: defaultReserves("b"),
  generals: defaultGenerals(),
  hideEnemy: false,
  editingSide: "a",
  selectedId: null,
  hover: null,
  focus: { side: "a", cell: makeCell("F", 4) },
  heldId: null,

  fieldOf(side) {
    return side === "a" ? get().aField : get().bField;
  },
  reservesOf(side) {
    return side === "a" ? get().aReserves : get().bReserves;
  },
  findUnit(id) {
    return findEverywhere(get(), id)?.unit;
  },
  unitAt(side, cell) {
    return get()
      .fieldOf(side)
      .find((u) => u.cell === cell);
  },
  expectedDuelOpponent(side, cell) {
    const other: Side = side === "a" ? "b" : "a";
    return get().unitAt(other, cell);
  },

  applyTactic(side, tactic) {
    const field = unitsFromTactic(side, tactic);
    const reserves = defaultReserves(side);
    set(
      side === "a"
        ? { aField: field, aReserves: reserves, selectedId: null, heldId: null }
        : { bField: field, bReserves: reserves, selectedId: null, heldId: null },
    );
  },

  setHideEnemy(value) {
    set({ hideEnemy: value });
  },
  setEditingSide(side) {
    set({
      editingSide: side,
      focus: { side, cell: get().focus.cell },
      selectedId: null,
      heldId: null,
    });
  },
  selectUnit(id) {
    set({ selectedId: id, heldId: id });
  },
  setHover(hover) {
    set({ hover });
  },
  setFocus(focus) {
    set({ focus });
  },

  assignGeneral(unitId, generalId) {
    const state = get();
    const found = findEverywhere(state, unitId);
    if (found === undefined) {
      return;
    }
    // Detach general from any other unit first
    const clear = (list: FormationUnit[]) =>
      list.map((u) =>
        u.generalId === generalId && generalId !== null ? { ...u, generalId: undefined } : u,
      );
    let aField = clear(state.aField);
    let bField = clear(state.bField);
    let aReserves = clear(state.aReserves);
    let bReserves = clear(state.bReserves);
    const patch = { generalId: generalId ?? undefined };
    const apply = (list: FormationUnit[]) => mutateList(list, unitId, patch);
    if (found.where === "aField") aField = apply(aField);
    if (found.where === "bField") bField = apply(bField);
    if (found.where === "aReserves") aReserves = apply(aReserves);
    if (found.where === "bReserves") bReserves = apply(bReserves);
    set({ aField, bField, aReserves, bReserves });
  },

  placeOnCell(side, cell) {
    const state = get();
    const id = state.heldId ?? state.selectedId;
    if (id === null) {
      const occupant = state.unitAt(side, cell);
      if (occupant !== undefined) {
        set({
          selectedId: occupant.id,
          heldId: occupant.id,
          editingSide: side,
          focus: { side, cell },
        });
      } else {
        set({ focus: { side, cell } });
      }
      return;
    }
    const held = findEverywhere(state, id);
    // Same-cell tap while held: keep selection for the next destination tap.
    if (held !== undefined && owningSide(held.where) === side && held.unit.cell === cell) {
      set({ focus: { side, cell }, selectedId: id, heldId: id });
      return;
    }
    set(placeUnitOnCell(state, id, side, cell));
  },

  moveSelectedToReserve() {
    const state = get();
    const id = state.heldId ?? state.selectedId;
    if (id === null) {
      return;
    }
    const found = findEverywhere(state, id);
    if (found === undefined) {
      return;
    }
    const side = owningSide(found.where);
    const fieldKey = sideFieldKey(side);
    const reserveKey = sideReserveKey(side);
    if (found.where === reserveKey) {
      return;
    }
    const max = content.balance.substitution.maxReserves;
    if (state[reserveKey].length >= max) {
      return;
    }
    set({
      [fieldKey]: removeFrom(state[fieldKey], id),
      [reserveKey]: [...state[reserveKey], { ...found.unit, cell: null }],
      selectedId: null,
      heldId: null,
    } as Partial<FormationState>);
  },

  pickOrPlaceAtFocus() {
    const state = get();
    const { side, cell } = state.focus;
    state.placeOnCell(side, cell);
  },

  dragDrop(unitId, side, cell) {
    set(placeUnitOnCell(get(), unitId, side, cell));
  },

  startGate() {
    const state = get();
    const a = validateSide(state.aField);
    if (!a.ok) {
      return a;
    }
    const b = validateSide(state.bField);
    if (!b.ok) {
      return b;
    }
    return { ok: true };
  },

  startBattle() {
    if (!get().startGate().ok) {
      return;
    }
    set({ phase: "battleStub", selectedId: null, heldId: null });
  },

  backToFormation() {
    set({ phase: "formation" });
  },
}));

/** Test helper: reset module-level id counter via fresh tactic apply. */
export function __resetFormationIdsForTests(): void {
  nextId = 1;
}
