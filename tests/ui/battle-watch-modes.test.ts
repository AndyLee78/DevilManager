import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { CellId, TroopId } from "@engine/battle/types";
import { nextSpeed, useBattleStore, type WatchMode } from "@ui/battle/battleStore";
import { useSettings } from "@ui/theme/settings";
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

function begin(a: Tactic, b: Tactic, mode: WatchMode) {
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
}

/** 화면의 한 프레임. */
function step() {
  const s = useBattleStore.getState();
  if (s.tick(FRAME_MS)) s.onSceneEnded();
}

function playToEnd(a: Tactic, b: Tactic, mode: WatchMode) {
  begin(a, b, mode);
  let frames = 0;
  while (useBattleStore.getState().phase !== "finished" && frames < MAX_FRAMES) {
    step();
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

  // T110에서 찾음. 기획서 13.5절: 결과만은 바로 결과 화면이다.
  it("전투 중에 「결과만」을 누르면 바로 끝나고, 끝까지 본 것과 결과가 같다", () => {
    const full = playToEnd("bulwark", "wedge", "full");
    for (const at of ["duels", "round"] as const) {
      begin("bulwark", "wedge", "full");
      while (useBattleStore.getState().scene !== at) step();
      step();
      useBattleStore.getState().setWatchMode("result");
      const end = useBattleStore.getState();
      expect(end.phase).toBe("finished");
      expect(end.result()).toEqual(full.result);
    }
  });

  it("멈춘 채 「결과만」을 눌러도 끝난다. 예약한 지시는 다음 라운드에 쓰인다", () => {
    begin("bulwark", "wedge", "full");
    useBattleStore.getState().openIntervene();
    useBattleStore.getState().queueMiddle("M4", "attack");
    useBattleStore.getState().setWatchMode("result");
    const end = useBattleStore.getState();
    expect(end.phase).toBe("finished");
    expect(end.intervening).toBe(false);
    expect(end.pendingMiddle).toEqual({});
  });
});

describe("지시 창을 그냥 닫으면 열기 전의 흐름으로 돌아간다 (T151)", () => {
  const store = () => useBattleStore.getState();

  it("흐르던 전투는 다시 흐르고, 손으로 멈춘 전투는 멈춘 채다", () => {
    begin("bulwark", "wedge", "full");
    store().openIntervene();
    expect(store().phase).toBe("intervening");
    store().closeIntervene();
    expect(store().phase).toBe("playing");

    store().togglePause();
    store().openIntervene();
    store().closeIntervene();
    expect(store().phase).toBe("paused");
  });

  it("권능 창으로 넘어갔다가 닫아도 처음의 흐름이다", () => {
    begin("bulwark", "wedge", "full");
    store().openIntervene();
    store().openPowers();
    store().closePowers();
    expect(store().phase).toBe("playing");
  });
});

describe("배속은 이어지고 「결과만」은 한 전투로 끝난다 (T162)", () => {
  const store = () => useBattleStore.getState();
  const fight = () => {
    store().beginFromFormation({
      aField: field("a", "bulwark"),
      bField: field("b", "wedge"),
      aReserves: reserves("a"),
      bReserves: reserves("b"),
      generals,
    });
  };

  it("싸우다 「결과만」으로 끝내도 다음 전투는 보던 대로 흐른다", () => {
    for (const mode of ["full", "highlight"] as const) {
      begin("bulwark", "wedge", mode);
      store().setWatchMode("result");
      expect(store().phase).toBe("finished");
      store().reset();
      fight();
      expect(store().phase).toBe("playing");
      expect(store().watchMode).toBe(mode);
      expect(store().speed).toBe(4);
    }
  });

  it("싸우기 전에 고른 「결과만」도 그 전투 하나다", () => {
    begin("bulwark", "wedge", "highlight");
    store().reset();
    store().setWatchMode("result");
    fight();
    expect(store().phase).toBe("finished");
    store().reset();
    fight();
    expect(store().phase).toBe("playing");
    expect(store().watchMode).toBe("highlight");
  });

  it("끝난 전투에서 누른 「결과만」은 다음 전투에 남지 않는다", () => {
    begin("bulwark", "wedge", "full");
    store().setWatchMode("result");
    store().setWatchMode("result");
    expect(store().watchMode).toBe("full");
  });

  it("배속과 시청 모드는 기기 설정에 남고, 「결과만」은 남지 않는다", () => {
    begin("bulwark", "wedge", "highlight");
    store().setSpeed(2);
    store().setWatchMode("result");
    expect(useSettings.getState()).toMatchObject({ battleSpeed: 2, battleWatch: "highlight" });
  });

  it("한 단추로 1×, 2×, 4×를 돈다", () => {
    expect(nextSpeed(1)).toBe(2);
    expect(nextSpeed(2)).toBe(4);
    expect(nextSpeed(4)).toBe(1);
  });
});
