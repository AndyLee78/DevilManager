import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { deployView } from "@game/deployView";
import { advanceWeek, declareExpedition } from "@game/expedition";
import { projectReport } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame as freshGame } from "@game/newGame";
import type { Result } from "@game/result";
import type { GameState, IntelLevel } from "@game/types";

/**
 * 2단계 T22 완료 기준: 배치 화면에서 등급 3 미만이면 적의 실제 칸이 상태 어디에도 없다.
 * 배치 스토어는 deployView만 받으므로 여기서 검사한다.
 */

const content = loadContent();

/** 3단계 T28: 새 게임은 잔불이다. 왕국에 원정할 때만 흉마귀로 올려 둔다. */
function newGame(seed: number, c: typeof content, kind: "kingdom" | "dungeon" = "kingdom") {
  const s = freshGame(seed, c);
  return kind === "kingdom" ? atRank(s, "fiend", c) : s;
}

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function arrivedAt(seed: number, id: string, kind: "kingdom" | "dungeon" = "kingdom") {
  let s = newGame(seed, content, kind);
  const units = Object.values(s.player.formation.cells) as string[];
  s = must(declareExpedition(s, { kind, id }, units, [], content));
  while (s.expeditions[0]!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
  return s;
}

function withReport(s: GameState, takenLevel: IntelLevel, shown: IntelLevel, detected = false) {
  const k = s.kingdoms.bern!;
  s.intel.bern = {
    kingdomId: "bern",
    level: shown,
    takenAt: { ...s.clock },
    takenLevel,
    detected,
    snapshot: projectReport(k, takenLevel, content, createRng(1)),
  };
  return s;
}

/** 실제 적 편성을 드러내는 문자열: 부대 id와 「칸:부대」 짝. */
function leaks(json: string, s: GameState): string[] {
  const k = s.kingdoms.bern!;
  const found: string[] = [];
  for (const u of k.units) if (json.includes(u.id)) found.push(u.id);
  for (const cell of Object.keys(k.formation.cells)) {
    if (json.includes(`"${cell}":{"troop"`)) found.push(cell);
  }
  return found;
}

describe("배치 화면 요약 (deployView)", () => {
  it("도착 전에는 만들지 않는다(탈환전을 마친 판)", () => {
    const s = newGame(1, content);
    delete s.prologue;
    expect(deployView(s, content)).toBeUndefined();
  });

  for (const level of [0, 1, 2] as const) {
    it(`등급 ${level}: 적은 안개이고, 실제 칸과 부대 id가 요약 JSON 어디에도 없다`, () => {
      const s = level === 0 ? arrivedAt(2, "bern") : withReport(arrivedAt(2, "bern"), level, level);
      const v = deployView(s, content)!;
      expect(v.enemy.kind).toBe("fog");
      const json = JSON.stringify(v);
      expect(JSON.stringify(v.enemy)).not.toContain("cells");
      expect(leaks(json, s)).toEqual([]);
      if (level === 2 && v.enemy.kind === "fog") {
        expect(v.enemy.list).toHaveLength(s.kingdoms.bern!.units.length);
        expect(v.enemy.usualTactic).toBeDefined();
      }
    });
  }

  it("사진은 등급 3이지만 낡거나 발각되어 지금 등급이 2면 안개다", () => {
    for (const s of [
      withReport(arrivedAt(3, "bern"), 3, 2),
      withReport(arrivedAt(3, "bern"), 3, 2, true),
    ]) {
      const v = deployView(s, content)!;
      expect(v.enemy.kind).toBe("fog");
      expect(leaks(JSON.stringify(v), s)).toEqual([]);
    }
  });

  it("등급 3: 사진의 칸 배치를 실루엣으로 싣고, 부대 id는 싣지 않는다", () => {
    const s = withReport(arrivedAt(4, "bern"), 3, 3);
    const v = deployView(s, content)!;
    expect(v.enemy.kind).toBe("silhouette");
    if (v.enemy.kind !== "silhouette") return;
    const snap = s.intel.bern!.snapshot;
    expect(Object.keys(v.enemy.cells).sort()).toEqual(
      Object.keys("cells" in snap ? snap.cells : {}).sort(),
    );
    const json = JSON.stringify(v);
    for (const u of s.kingdoms.bern!.units) expect(json).not.toContain(u.id);
  });

  it("던전은 안개, 플레이어 쪽은 이 원정의 부대와 칸이다", () => {
    const s = arrivedAt(5, "ruinedWatch", "dungeon");
    const v = deployView(s, content)!;
    expect(v.enemy).toEqual({ kind: "fog", level: 0 });
    expect(v.pool.map((u) => u.id).sort()).toEqual([...s.expeditions[0]!.units].sort());
    expect(Object.keys(v.formation.cells)).toHaveLength(11);
  });
});
