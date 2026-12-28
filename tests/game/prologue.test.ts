import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import type { BattleResult, CellId, Side } from "@engine/battle/types";
import { lordTrait } from "@game/birth";
import { deployView } from "@game/deployView";
import { markGuideSeen, nextGuide } from "@game/guide";
import { newGame } from "@game/newGame";
import {
  autoPrologue,
  settlePrologue,
  KEEP_ID,
  keepArmy,
  prologueFieldSize,
  resolvePrologue,
  setPrologueFormation,
  startPrologueBattle,
} from "@game/prologue";
import { traitStats } from "@game/royals";
import { parseSave, serializeGame, shouldAutosave } from "@game/save";
import type { GameState, LineageId } from "@game/types";

/** 4단계 T49: 본거지 탈환전과 첫 볼모. */

const content = loadContent();
const LINEAGES: readonly LineageId[] = ["ember", "ironhorn", "shadow", "windmane"];

function fake(winner: Side): BattleResult {
  return {
    winner,
    reason: "rout",
    endRound: 4,
    duels: [],
    survivors: { a: 3, b: 3 },
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
  };
}

function must(r: { ok: true; state: GameState } | { ok: false; error: string }): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("새 게임과 탈환전", () => {
  it("새 게임은 탈환전을 기다리고, 배치 화면은 가진 부대 전부와 수비대의 칸 배치다", () => {
    const g = newGame(1, content);
    expect(g.prologue).toEqual({ attempts: 0 });
    const v = deployView(g, content)!;
    expect(v.targetKind).toBe("prologue");
    expect(v.targetId).toBe(KEEP_ID);
    expect(v.fieldSize).toBe(prologueFieldSize(g));
    expect(v.pool.map((u) => u.id).sort()).toEqual(g.player.units.map((u) => u.id).sort());
    // 배치를 배우는 전투라 첫 도전부터 어디에 서 있는지 보인다(T102).
    expect(v.enemy.kind).toBe("silhouette");
    if (v.enemy.kind === "silhouette") {
      expect(v.enemy.level).toBe(3);
      expect(Object.keys(v.enemy.cells).sort()).toEqual(
        content.campaign.prologue.army.units.map((u) => u.cell).sort(),
      );
    }
  });

  it("수비대는 데이터의 고정 편성이고 우두머리는 성주 칸이다", () => {
    const army = keepArmy(content);
    const p = content.campaign.prologue.army;
    expect(army.units.map((u) => u.cell)).toEqual(p.units.map((u) => u.cell));
    expect(army.bossUnitId).toBe(`${KEEP_ID}:${p.bossCell}`);
  });

  it("지면 진 횟수가 늘고, 다시 도전할 수 있으며, 적 칸 배치가 보인다", () => {
    const g = newGame(2, content);
    const lost = must(resolvePrologue(g, fake("b"), content));
    expect(lost.prologue).toEqual({ attempts: 1 });
    expect(lost.family).toEqual([]);
    expect(lost.tribute).toBe(g.tribute);
    const v = deployView(lost, content)!;
    expect(v.targetKind).toBe("prologue");
    expect(v.enemy.kind).toBe("silhouette");
    if (v.enemy.kind === "silhouette") {
      expect(Object.keys(v.enemy.cells).sort()).toEqual(
        content.campaign.prologue.army.units.map((u) => u.cell).sort(),
      );
    }
    // 다시 도전: 같은 편성으로 새 전투가 열린다(진 횟수마다 다른 무작위).
    const s = startPrologueBattle(lost, content, { recordEvents: false });
    expect(s).toBeDefined();
    const won = must(resolvePrologue(lost, fake("a"), content));
    expect(won.prologue).toBeUndefined();
    expect(won.family).toHaveLength(1);
  });

  it("이기면 공물과 경험을 받고, 공주가 들어오며, 소식 한 줄과 자동 저장", () => {
    const g = newGame(3, content);
    const won = must(resolvePrologue(g, fake("a"), content));
    const reward = content.campaign.prologue.reward.tribute;
    expect(won.tribute).toBe(g.tribute + reward);
    expect(won.lord.level > g.lord.level || won.lord.xp > g.lord.xp).toBe(true);
    // 영지·수입·위협도는 없다.
    expect(won.territories).toEqual(g.territories);
    expect(won.lord.threat).toBe(g.lord.threat);
    expect(won.news.some((n) => n.textKey === "news.person.keepHostage")).toBe(true);
    expect(shouldAutosave(g, won)).toBe(true);
    expect(deployView(won, content)).toBeUndefined();
  });

  it("탈환전 배치를 검사한다", () => {
    const g = newGame(4, content);
    const cells = g.player.formation.cells as Partial<Record<CellId, string>>;
    expect(must(setPrologueFormation(g, cells, [], content)).player.formation.cells).toEqual(cells);
    const short = { ...cells };
    delete short[Object.keys(short)[0] as CellId];
    expect(setPrologueFormation(g, short, [], content)).toEqual({
      ok: false,
      error: "sortieCount",
    });
    const id = Object.values(cells)[0]!;
    expect(setPrologueFormation(g, cells, [id], content)).toEqual({
      ok: false,
      error: "duplicateUnit",
    });
  });

  it("탈환전을 마친 판(기존 세이브 포함)에는 탈환전이 없다", () => {
    const g = newGame(5, content);
    delete g.prologue;
    const old = must(parseSave(serializeGame(g), content));
    expect(old.prologue).toBeUndefined();
    // 3단계 세이브를 불러와도 탈환전과 탈환 공주가 없다.
    const v2 = must(parseSave(readFileSync("tests/fixtures/saves/v2-demon.json", "utf8"), content));
    expect(v2.prologue).toBeUndefined();
    expect(v2.family.some((m) => m.kingdomId === KEEP_ID)).toBe(false);
    expect(deployView(v2, content)?.targetKind).not.toBe("prologue");
    expect(old.family).toEqual([]);
    expect(resolvePrologue(old, fake("a"), content)).toEqual({ ok: false, error: "noPrologue" });
    expect(setPrologueFormation(old, old.player.formation.cells, [], content)).toEqual({
      ok: false,
      error: "noPrologue",
    });
  });
});

describe("탈환 공주 (시드 100개)", () => {
  it("규칙대로다: 성채 출신, 성년, 볼모 친밀, 원한, 군주와 다른 혈통, 약소국 능력", () => {
    const r = content.campaign.royals;
    const [aLo, aHi] = content.campaign.prologue.princessAge;
    const [fLo, fHi] = content.campaign.hostage.affinity;
    const [lo, hi] = r.mainAbility.minor;
    const off = content.balance.unit.offStatMult;
    let variants = 0;
    for (let seed = 1; seed <= 100; seed += 1) {
      const g = newGame(seed, content, LINEAGES[seed % LINEAGES.length]);
      const won = autoPrologue(g, content, 20);
      expect(won.prologue).toBeUndefined();
      expect(won.family).toHaveLength(1);
      const m = won.family[0]!;
      const lord = lordTrait(won, content);
      expect(m.kingdomId).toBe(KEEP_ID);
      expect(m.joinedBy).toBe("hostage");
      expect(m.grudge).toBe(true);
      expect(m.age).toBeGreaterThanOrEqual(aLo);
      expect(m.age).toBeLessThanOrEqual(aHi);
      expect(m.affinity).toBeGreaterThanOrEqual(fLo);
      expect(m.affinity).toBeLessThanOrEqual(fHi);
      const [own, variant, ...rest] = m.profile.traits;
      expect(rest).toEqual([]);
      expect(own).not.toBe(lord);
      if (variant !== undefined) {
        variants += 1;
        expect(variant).not.toBe(lord);
        expect(variant).not.toBe(own);
      }
      expect(r.auras).toContain(m.profile.aura);
      const mains = new Set(traitStats(own!, content));
      for (const [stat, v] of Object.entries(m.profile.stats)) {
        const [a, b] = mains.has(stat as never) ? [lo, hi] : [lo * off, hi * off];
        expect(v).toBeGreaterThanOrEqual(a - 1e-9);
        expect(v).toBeLessThanOrEqual(b + 1e-9);
      }
      expect(m.profile.name.length).toBeGreaterThan(0);
    }
    // 개인 변이 30%: 100명 중 대략(넓게 본다).
    expect(variants).toBeGreaterThan(10);
    expect(variants).toBeLessThan(55);
  });

  it("볼모 효과(불만·위협도·반란·정보 등급)는 없다: 여러 계절이 지나도 성채 왕국이 생기지 않는다", () => {
    const won = autoPrologue(newGame(9, content), content, 20);
    expect(won.kingdoms[KEEP_ID]).toBeUndefined();
    expect(won.intel[KEEP_ID]).toBeUndefined();
    expect(won.territories[KEEP_ID]).toBeUndefined();
  });
});

describe("안내 (T49)", () => {
  it("탈환전 배치에서 우두머리 안내가 뜬다", () => {
    let g = newGame(1, content);
    g = markGuideSeen(g, "deployColumns");
    expect(nextGuide(g, "deploy", content)).toBe("deployBoss");
  });

  it("familyFirst: 탈환 뒤 가문 화면 첫 진입. affinityFirst: 볼모 친밀이 혼인 하한에 닿을 때", () => {
    const before = newGame(1, content);
    expect(nextGuide(before, "family", content)).not.toBe("familyFirst");
    let g = autoPrologue(before, content, 20);
    for (const id of ["hqFirst", "deployColumns", "deployBoss", "deployOverlap"] as const) {
      g = markGuideSeen(g, id);
    }
    expect(nextGuide(g, "family", content)).toBe("familyFirst");
    expect(nextGuide(g, "hq", content)).not.toBe("familyFirst");
    g = markGuideSeen(g, "familyFirst");
    expect(nextGuide(g, "family", content)).not.toBe("affinityFirst");
    g.family[0]!.affinity = content.campaign.marriage.minAffinity;
    expect(nextGuide(g, "family", content)).toBe("affinityFirst");
  });
});

describe("세월 넘기기 앞 탈환 정리 (5단계 판정에서 찾음)", () => {
  it("탈환전이 남았으면 치러서 끝내고, 이기면 탈환 공주가 든다", () => {
    const g = newGame(3, content);
    const s = settlePrologue(g, content, 20);
    expect(s.prologue).toBeUndefined();
    expect(s).toEqual(autoPrologue(g, content, 20));
    expect(g.prologue).toBeDefined();
  });

  it("끝내 이기지 못하면(시도 0번) 탈환 없이 시작하고, 이미 끝난 판은 그대로다", () => {
    const g = newGame(3, content);
    const skipped = settlePrologue(g, content, 0);
    expect(skipped.prologue).toBeUndefined();
    expect(skipped.family).toHaveLength(0);
    expect(g.prologue).toBeDefined();
    expect(settlePrologue(skipped, content, 20)).toBe(skipped);
  });
});
