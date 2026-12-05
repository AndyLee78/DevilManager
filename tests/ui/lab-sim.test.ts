import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { useBattleStore } from "@ui/battle/battleStore";
import {
  applyBalanceOverrides,
  balanceLeaves,
  battleSeed,
  labBattleInput,
  labContent,
  runLab,
  runLabBattle,
  type LabConfig,
} from "@ui/lab/labSim";

const content = loadContent();

function config(patch: Partial<LabConfig> = {}): LabConfig {
  return {
    a: { tactic: "bulwark", ability: 70, cohesion: 50 },
    b: { tactic: "bulwark", ability: 70, cohesion: 50 },
    condSd: 0,
    battles: 20,
    swapSides: true,
    seed: 7,
    ...patch,
  };
}

describe("실험실 시뮬레이션", () => {
  it("balance 잎은 구조 상수(version, grid)를 빼고 숫자만 펼친다", () => {
    const leaves = balanceLeaves(content.balance);
    expect(leaves.some((l) => l.path === "damage.k")).toBe(true);
    expect(leaves.some((l) => l.path.startsWith("grid"))).toBe(false);
    expect(leaves.some((l) => l.path === "version")).toBe(false);
    expect(leaves.every((l) => typeof l.value === "number")).toBe(true);
  });

  it("임시 값은 원본을 바꾸지 않고, 없는 경로는 무시한다", () => {
    const before = content.balance.damage.k;
    const changed = applyBalanceOverrides(content, { "damage.k": before * 2, "nope.x": 3 });
    expect(changed.balance.damage.k).toBe(before * 2);
    expect(content.balance.damage.k).toBe(before);
    expect((changed.balance as unknown as Record<string, unknown>).nope).toBeUndefined();
  });

  it("컨디션 폭과 임시 값이 실험 콘텐츠에 함께 들어간다", () => {
    const c = labContent(content, config({ condSd: 0.12 }), { "duel.k": 1.5 });
    expect(c.balance.condition.sd).toBe(0.12);
    expect(c.balance.duel.k).toBe(1.5);
  });

  it("진영 바꿈(pass 1)이면 설정 B가 엔진 a 진영에 선다", () => {
    const cfg = config({ a: { tactic: "wedge", ability: 70, cohesion: 50 } });
    const normal = labBattleInput(content, cfg, 0, false);
    const swapped = labBattleInput(content, cfg, 1, false);
    const tactic = (cells: string[]) => cells.sort().join(",");
    expect(tactic(normal.a.units.map((u) => u.cell))).toBe(
      tactic(content.tactics.wedge.map((s) => s.cell)),
    );
    expect(tactic(swapped.b.units.map((u) => u.cell))).toBe(
      tactic(content.tactics.wedge.map((s) => s.cell)),
    );
  });

  it("같은 설정과 시드면 같은 결과가 나오고, 종료 이유 합이 전투 수와 같다", () => {
    const c = labContent(content, config(), {});
    const one = runLab(c, config());
    const two = runLab(c, config());
    expect(two).toEqual(one);
    expect(one.battles).toBe(40);
    const reasonSum = Object.values(one.reasons).reduce((s, n) => s + n, 0);
    expect(reasonSum).toBe(one.battles);
    expect(one.passWinRates[1]).not.toBeNull();
  });

  it("진영을 바꾸지 않으면 한 진영만 돈다", () => {
    const cfg = config({ swapSides: false });
    const stats = runLab(labContent(content, cfg, {}), cfg);
    expect(stats.battles).toBe(cfg.battles);
    expect(stats.passWinRates[1]).toBeNull();
    expect(stats.aWinRate).toBe(stats.passWinRates[0]);
  });

  it("목록에 남은 시드로 다시 돌리면 같은 전투가 나온다", () => {
    const cfg = config();
    const c = labContent(content, cfg, {});
    const stats = runLab(c, cfg);
    const samples = [...stats.aWins, ...stats.aLosses];
    expect(samples.length).toBeGreaterThan(0);
    for (const s of samples) {
      const replay = runLabBattle(c, cfg, s.pass, s.seed);
      expect(replay.endRound).toBe(s.endRound);
      expect(replay.reason).toBe(s.reason);
      const aSide = s.pass === 0 ? "a" : "b";
      expect(replay.winner === aSide).toBe(stats.aWins.includes(s));
    }
  });

  it("진영마다 시드가 겹치지 않는다", () => {
    expect(battleSeed(1, 0, 5)).not.toBe(battleSeed(1, 1, 5));
    expect(battleSeed(1, 0, 5)).toBe(6);
  });

  it("원칙 1 조건이면 설정 A가 거의 다 이긴다", () => {
    const cfg = config({
      a: { tactic: "bulwark", ability: 70, cohesion: 100 },
      b: { tactic: "bulwark", ability: 100, cohesion: 15 },
      battles: 30,
    });
    const stats = runLab(labContent(content, cfg, {}), cfg);
    expect(stats.aWinRate).toBeGreaterThanOrEqual(0.9);
  });
  it("시드로 연 전투 화면의 결과가 실험실 결과와 같다", () => {
    const cfg = config({
      a: { tactic: "bulwark", ability: 70, cohesion: 50 },
      b: { tactic: "wings", ability: 70, cohesion: 50 },
    });
    const overrides = { "damage.k": content.balance.damage.k * 1.1 };
    const c = labContent(content, cfg, overrides);
    const stats = runLab(c, cfg);
    const samples = [...stats.aWins, ...stats.aLosses];
    expect(samples.length).toBeGreaterThan(0);
    useBattleStore.setState({ watchMode: "result" });
    for (const s of samples) {
      useBattleStore.getState().beginFromInput({
        input: labBattleInput(c, cfg, s.pass, true),
        seed: s.seed,
        content: c,
      });
      const shown = useBattleStore.getState();
      expect(shown.phase).toBe("finished");
      const result = shown.result();
      expect(result?.endRound).toBe(s.endRound);
      expect(result?.reason).toBe(s.reason);
      const aSide = s.pass === 0 ? "a" : "b";
      expect(result?.winner === aSide).toBe(stats.aWins.includes(s));
      expect(shown.session?.content.balance.damage.k).toBe(overrides["damage.k"]);
    }
    useBattleStore.getState().reset();
    useBattleStore.setState({ watchMode: "full" });
  });
});
