import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { CellId, TroopId } from "@engine/battle/types";
import { useBattleStore, type WatchMode } from "@ui/battle/battleStore";
import type { FormationUnit, GeneralSlot } from "@ui/formation/store";

/**
 * T10 완료 기준: 기본 전술 3×3 조합이 세 시청 모드 모두에서 끝까지 재생된다.
 * 화면이 부르는 것과 같이 tick → onSceneEnded를 되풀이해 재생 상태 기계를 끝까지 돌린다.
 */

const content = loadContent();
type Tactic = "bulwark" | "wedge" | "wings";
const TACTICS: Tactic[] = ["bulwark", "wedge", "wings"];
const MODES: WatchMode[] = ["full", "highlight", "result"];
const FRAME_MS = 16;
/** 한 판이 끝나지 않을 때 무한 반복을 막는 상한(1× 기준 수십 분 분량). */
const MAX_FRAMES = 200_000;

function field(side: "a" | "b", tactic: Tactic): FormationUnit[] {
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

function playToEnd(a: Tactic, b: Tactic, mode: WatchMode) {
  const store = useBattleStore.getState();
  store.reset();
  store.setWatchMode(mode);
  store.setSpeed(4);
  store.beginFromFormation({
    aField: field("a", a),
    bField: field("b", b),
    aReserves: reserves("a"),
    bReserves: reserves("b"),
    generals,
  });
  let frames = 0;
  while (useBattleStore.getState().phase !== "finished" && frames < MAX_FRAMES) {
    const s = useBattleStore.getState();
    if (s.tick(FRAME_MS)) s.onSceneEnded();
    frames += 1;
  }
  const end = useBattleStore.getState();
  return { phase: end.phase, result: end.result() };
}

describe("T10 시청 모드", () => {
  beforeEach(() => {
    useBattleStore.getState().reset();
  });

  for (const a of TACTICS) {
    for (const b of TACTICS) {
      it(`${a} 대 ${b}: 세 모드 모두 끝나고 같은 결과다`, () => {
        const results = MODES.map((mode) => playToEnd(a, b, mode));
        for (const r of results) {
          expect(r.phase).toBe("finished");
          expect(r.result).toBeDefined();
        }
        const [full, ...rest] = results;
        for (const r of rest) expect(r.result).toEqual(full!.result);
      });
    }
  }
});
