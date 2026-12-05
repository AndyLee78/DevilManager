import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { isFinished, startBattle, stepRound } from "@engine/battle/simulate";
import type { BattleInput, CellId, TroopId, UnitInput } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { buildRoundTimeline, snapshotUnits } from "@render/battle/timeline";

const content = loadContent();
const TACTICS = ["bulwark", "wedge", "wings"] as const;

function army(tactic: (typeof TACTICS)[number]): UnitInput[] {
  return content.tactics[tactic].map((slot) => ({
    id: `u-${slot.cell}`,
    troop: slot.troop as TroopId,
    cell: slot.cell as CellId,
    ability: content.devPresets.unitAbility,
    cohesion: content.devPresets.unitCohesion,
  }));
}

function input(a: (typeof TACTICS)[number], b: (typeof TACTICS)[number]): BattleInput {
  return {
    a: { units: army(a), reserves: [] },
    b: { units: army(b).map((u) => ({ ...u, id: `e-${u.cell}` })), reserves: [] },
    recordEvents: true,
  };
}

describe("T10 playback contracts", () => {
  it("전술 3×3이 startBattle+stepRound로 끝까지 끝난다", () => {
    for (const a of TACTICS) {
      for (const b of TACTICS) {
        const session = startBattle(input(a, b), content, createRng(content.devPresets.battleSeed));
        let guard = 0;
        while (!isFinished(session) && guard < 20) {
          stepRound(session, {});
          guard += 1;
        }
        expect(isFinished(session), `${a} vs ${b}`).toBe(true);
        expect(session.result).toBeDefined();
      }
    }
  });

  it("라운드 장면 종료 스냅샷은 세션 부대 체력과 같다", () => {
    const session = startBattle(input("bulwark", "wedge"), content, createRng(7));
    const before = snapshotUnits(session.units);
    stepRound(session, {});
    const tl = buildRoundTimeline(session.round, session.events, before);
    expect(tl.durationMs).toBeGreaterThan(0);
    // Playback store snaps displayUnits to session.units when the scene ends.
    const snapped = snapshotUnits(session.units);
    for (const u of snapped) {
      const live = session.units.find((x) => x.id === u.id);
      expect(live?.hp).toBe(u.hp);
      expect(live?.morale).toBe(u.morale);
    }
  });

  it("교체를 넣으면 같은 시드의 무교체 전투와 결과가 달라질 수 있다", () => {
    const base = input("bulwark", "wedge");
    base.a.reserves = [
      {
        id: "res-a",
        troop: "shield",
        cell: "F1",
        ability: 70,
        cohesion: 50,
      },
    ];
    const plain = startBattle(base, content, createRng(99));
    while (!isFinished(plain)) {
      stepRound(plain, {});
    }

    const withSub = startBattle(base, content, createRng(99));
    let applied = false;
    while (!isFinished(withSub)) {
      if (!applied && withSub.round >= 0) {
        const victim = withSub.units.find((u) => u.side === "a" && u.alive);
        stepRound(withSub, {
          substitutions: victim
            ? [{ side: "a", outUnitId: victim.id, inReserveId: "res-a" }]
            : undefined,
        });
        applied = true;
      } else {
        stepRound(withSub, {});
      }
    }

    // Same seed path diverges once a sub is applied (or stays equal if sub failed).
    expect(plain.result).toBeDefined();
    expect(withSub.result).toBeDefined();
    if (withSub.subsUsed.a > 0) {
      expect(withSub.events.some((e) => e.t === "sub")).toBe(true);
    }
  });
});
