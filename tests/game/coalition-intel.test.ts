import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { arrangeDefense, autoSeason } from "@game/autoplay";
import { defenders, springCoalition } from "@game/coalition";
import { coalitionNotice, coalitionWaiting } from "@game/coalitionView";
import { deployView } from "@game/deployView";
import { duelForecast } from "@game/duelForecast";
import { mapView } from "@game/forecast";
import { classifyTactic } from "@game/expedition";
import { currentGoal, markGuideSeen, nextGuide, GUIDE_IDS } from "@game/guide";
import { arriveScouts, sendScout } from "@game/intel";
import { keepAlerts } from "@game/keepAlerts";
import { COALITION_ID, coalitionMuster } from "@game/muster";
import { bestDefense } from "@game/intelPolicy";
import { recommendFormation } from "@game/recommendFormation";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision, endSeason } from "@game/season";
import { addThreat, threatOutlook } from "@game/threat";
import type { GameState, IntelLevel } from "@game/types";
import { declaredGame } from "../helpers/coalition";

/** T115: 연합군의 예고와 정찰. */

const content = loadContent();

/** 정찰 한 번을 보내고 바로 도착시킨다. */
function scouted(s: GameState, mode: "scout" | "force", detected = false): GameState {
  const next = structuredClone(s);
  expect(sendScout(next, COALITION_ID, mode, content, createRng(1))).toBeUndefined();
  next.pendingScouts[0]!.detected = detected;
  arriveScouts(next, 99, content, createRng(2));
  return next;
}

/** 겨울 첫머리의 방어전 대기. */
function invading(s: GameState): GameState {
  const next = structuredClone(s);
  next.coalition!.phase = "invading";
  next.clock.season = 3;
  return next;
}

describe("연합군 정찰", () => {
  it("정찰대는 등급 2, 강행은 등급 3. 들키면 2까지만 보인다", () => {
    const s = declaredGame(content);
    expect(scouted(s, "scout").coalition!.report).toMatchObject({ level: 2, takenLevel: 2 });
    expect(scouted(s, "force").coalition!.report).toMatchObject({ level: 3, takenLevel: 3 });
    const caught = scouted(s, "force", true);
    expect(caught.coalition!.report).toMatchObject({ level: 2, detected: true });
    expect(deployView(invading(caught), content)!.enemy.kind).toBe("fog");
  });

  it("등급 3의 칸과 나라, 전술은 실제로 서는 군대와 같다", () => {
    const s = scouted(declaredGame(content), "force");
    const m = coalitionMuster(s, s.coalition!, content);
    const snap = s.coalition!.report!.snapshot;
    if (snap.level !== 3) throw new Error("level");
    expect(snap.usualTactic).toBe("wings");
    expect(Object.keys(snap.cells).sort()).toEqual(Object.keys(m.formation.cells).sort());
    for (const [cell, c] of Object.entries(snap.cells)) {
      const id = m.formation.cells[cell as keyof typeof m.formation.cells]!;
      expect(c.origin).toBe(m.origin.get(id));
      expect(c.troop).toBe(m.units.find((u) => u.id === id)!.troop);
    }
  });

  it("큰 결정과 공물을 쓰고, 선전포고한 동안만 보낼 수 있다", () => {
    const s = declaredGame(content);
    const r = applyDecision(s, { kind: "scout", kingdomId: COALITION_ID, mode: "force" }, content);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.decisionsLeft).toBe(s.decisionsLeft - 1);
    expect(r.state.tribute).toBe(s.tribute - content.campaign.intel.force.cost);
    const none = structuredClone(s);
    delete none.coalition;
    expect(sendScout(none, COALITION_ID, "scout", content, createRng(1))).toBe("noCoalition");
    const fought = structuredClone(s);
    fought.coalition!.phase = "fought";
    expect(sendScout(fought, COALITION_ID, "scout", content, createRng(1))).toBe("noCoalition");
  });

  it("계절이 지나도 낡지 않고, 겨울의 배치 화면은 지금과 다를 수 있다고 알린다", () => {
    const s = scouted(declaredGame(content), "force");
    const next = endSeason(s, content);
    expect(next.coalition!.report!.level).toBe(3);
    const enemy = deployView(invading(next), content)!.enemy;
    expect(enemy).toMatchObject({ kind: "silhouette", stale: true });
  });

  it("가을 늦게 보낸 정찰도 방어전 전에 닿는다", () => {
    const s = declaredGame(content);
    s.clock.season = 2;
    s.clock.week = 11;
    expect(sendScout(s, COALITION_ID, "force", content, createRng(1))).toBeUndefined();
    s.pendingScouts[0]!.detected = false;
    const next = endSeason(s, content);
    expect(next.coalition!.phase).toBe("invading");
    expect(next.coalition!.report!.level).toBe(3);
  });

  it("다시 찍으면 앞의 것과 비교할 수 있고, 다시 선전포고하면 둘 다 사라진다", () => {
    const s = scouted(scouted(declaredGame(content), "scout"), "force");
    expect(s.coalition!.prevReport!.level).toBe(2);
    expect(parseSave(serializeGame(s), content)).toEqual({ ok: true, state: s });
    s.coalition!.phase = "fought";
    s.clock.year += 1;
    springCoalition(s, content);
    expect(s.coalition!.phase).toBe("declared");
    expect(s.coalition!.report).toBeUndefined();
  });
});

describe("정찰하지 않은 편성은 새지 않는다", () => {
  /** 가맹국의 부대를 통째로 바꾼 판. 규모와 이름이 다르다. */
  function altered(s: GameState): GameState {
    const next = structuredClone(s);
    for (const id of next.coalition!.members) {
      for (const u of next.kingdoms[id]!.units) {
        u.troop = "cavalry";
        u.name = `가짜 ${u.id}`;
        u.cohesion = 1;
      }
      next.kingdoms[id]!.units.splice(6);
    }
    next.coalition!.tactic = "bulwark";
    return next;
  }

  it("리포트가 없으면 실제 편성이 달라도 배치 화면, 결투 예상, 추천 배치, 지도가 같다", () => {
    const a = invading(declaredGame(content));
    const b = altered(a);
    const va = deployView(a, content)!;
    expect(va.enemy).toEqual({ kind: "fog", level: 0 });
    expect(deployView(b, content)).toEqual(va);
    expect(duelForecast(a, va, va.formation.cells, content)).toEqual([]);
    expect(recommendFormation(b, va, va.formation.cells, content)).toEqual(
      recommendFormation(a, va, va.formation.cells, content),
    );
    expect(mapView(b, content)).toEqual(mapView(a, content));
    expect(currentGoal(b, content)).toEqual(currentGoal(a, content));
  });

  it("리포트가 있으면 찍은 뒤에 바뀐 편성은 보이지 않는다", () => {
    const a = invading(scouted(declaredGame(content), "force"));
    expect(deployView(altered(a), content)).toEqual(deployView(a, content));
  });

  it("등급 2에는 칸이 없고 목록과 전술만 있다", () => {
    const v = deployView(invading(scouted(declaredGame(content), "scout")), content)!;
    expect(v.enemy).toMatchObject({ kind: "fog", level: 2, usualTactic: "wings" });
    expect(JSON.stringify(v.enemy)).not.toContain("cells");
  });

  it("지금 믿을 등급이 낮으면 사진이 높아도 칸을 보이지 않는다", () => {
    const s = invading(scouted(declaredGame(content), "force"));
    s.coalition!.report!.level = 1 as IntelLevel;
    expect(deployView(s, content)!.enemy).toEqual({ kind: "fog", level: 1 });
  });
});

describe("방어전 배치", () => {
  it("반란이 먼저고, 그다음이 방어전이다. 성벽은 지킬 영지의 것이다", () => {
    const s = invading(scouted(declaredGame(content), "force"));
    const v = deployView(s, content)!;
    expect(v).toMatchObject({ targetKind: "coalition", targetId: "kron", fieldSize: 11 });
    expect(v.members).toEqual(["bern", "harmat"]);
    expect(v.siege!.gateHp).toBeGreaterThan(0);
    expect(duelForecast(s, v, v.formation.cells, content).length).toBeGreaterThan(0);
    s.rebellions = [{ kingdomId: "kron" }] as GameState["rebellions"];
    expect(deployView(s, content)!.targetKind).toBe("rebellion");
  });
});

describe("예고", () => {
  const keys = (s: GameState) => s.news.map((n) => n.textKey);

  it("문턱을 넘은 때에만 한 번 알린다", () => {
    const s = declaredGame(content);
    delete s.coalition;
    s.news = [];
    const { wary, coalition } = content.campaign.threat;
    s.lord.threat = wary.at - 5;
    addThreat(s, 4, content);
    expect(keys(s)).toEqual([]);
    addThreat(s, 1, content);
    expect(keys(s)).toEqual(["news.war.threat.wary"]);
    addThreat(s, 1, content);
    expect(keys(s)).toHaveLength(1);
    addThreat(s, coalition.at, content);
    expect(keys(s)).toEqual([
      "news.war.threat.wary",
      "news.war.threat.coalition",
      "news.war.threat.hero",
    ]);
    addThreat(s, -100, content);
    expect(keys(s)).toHaveLength(3);
  });

  it("본부의 확률은 다음 봄의 위협도로 셈하고, 연합이 있으면 0이다", () => {
    const s = declaredGame(content);
    s.lord.threat = 70;
    expect(threatOutlook(s, content).coalition).toBe(0);
    delete s.coalition;
    const o = threatOutlook(s, content);
    const { base, mult } = content.campaign.threat.coalition;
    expect(o.coalition).toBeCloseTo((o.next - base) * mult);
    s.lord.threat = 0;
    expect(threatOutlook(s, content).coalition).toBe(0);
  });

  it("선전포고, 이김, 속국을 잃음, 땅을 잃음을 가려 알린다", () => {
    const s = declaredGame(content);
    const before = structuredClone(s);
    delete before.coalition;
    expect(coalitionNotice(before, s)).toMatchObject({ kind: "declared", again: false });
    expect(coalitionNotice(s, s)).toBeUndefined();
    expect(coalitionWaiting(s)).toBe("declared");

    const at = invading(s);
    expect(coalitionNotice(s, at)).toBeUndefined();
    expect(coalitionWaiting(at)).toBe("invading");
    const won = structuredClone(at);
    won.coalition!.phase = "fought";
    won.coalition!.beaten = true;
    expect(coalitionNotice(at, won)).toMatchObject({ outcome: "won" });
    expect(coalitionWaiting(won)).toBeUndefined();
    expect(coalitionNotice(won, won)).toBeUndefined();

    const vassal = structuredClone(at);
    delete vassal.coalition;
    // 땅이 그대로인데 연합만 깨졌으면(가맹국 점령) 결과가 아니다.
    expect(coalitionNotice(at, vassal)).toBeUndefined();
    delete vassal.territories.kron;
    expect(coalitionNotice(at, vassal)).toMatchObject({
      outcome: "vassalLost",
      members: at.coalition!.members,
    });
    vassal.occupied = { kron: "harmat" };
    expect(coalitionNotice(at, vassal)).toMatchObject({ outcome: "landLost", holder: "harmat" });

    // 다음 해의 선전포고.
    const again = structuredClone(won);
    again.coalition!.phase = "declared";
    again.coalition!.declaredAt.year += 1;
    expect(coalitionNotice(won, again)).toMatchObject({ kind: "declared", again: true });
  });

  it("목표 줄, 거점 알림, 가신의 안내, 지도 표시", () => {
    const s = declaredGame(content);
    expect(currentGoal(s, content)).toMatchObject({ key: "goal.coalition", kingdomId: "kron" });
    const reasons = (g: GameState) => keepAlerts(g, content).map((a) => a.reason);
    expect(reasons(s)).toContain("coalition");
    expect(reasons(scouted(s, "force"))).not.toContain("coalition");
    const only = (g: GameState, id: string) =>
      GUIDE_IDS.filter((x) => x !== id).reduce((x, k) => markGuideSeen(x, k), g);
    expect(nextGuide(only(s, "coalitionFirst"), "hq", content)).toBe("coalitionFirst");
    expect(mapView(s, content).nodes.filter((n) => n.coalitionTarget)).toMatchObject([
      { id: "kron" },
    ]);

    const at = invading(s);
    expect(currentGoal(at, content)).toMatchObject({ key: "goal.defense", kingdomId: "kron" });
    expect(reasons(at)).toContain("defense");
    expect(reasons(at)).not.toContain("decisions");
    expect(nextGuide(only(at, "defenseFirst"), "deploy", content)).toBe("defenseFirst");

    const lost = structuredClone(at);
    lost.coalition!.phase = "fought";
    delete lost.territories.kron;
    lost.occupied = { kron: "harmat" };
    const node = mapView(lost, content).nodes.find((n) => n.id === "kron")!;
    expect(node).toMatchObject({ holder: "harmat", locked: "occupiedLand" });
    expect(node.coalitionTarget).toBeUndefined();
  });
});

describe("자동 진행의 방어전(T116 측정)", () => {
  const ready = () => invading(scouted(declaredGame(content), "force"));

  it("방법 1은 방벽, 방법 3은 리포트에 보이는 배치에 맞춘다. 본거지 편성은 그대로다", () => {
    const s = ready();
    const before = JSON.stringify(s);
    const wall = arrangeDefense(s, "fixed", content);
    expect(classifyTactic(wall.coalition!.formation!, content)).toBe("bulwark");
    for (const m of ["advice", "confirm"] as const) {
      const f = arrangeDefense(s, m, content).coalition!.formation!;
      expect(Object.keys(f.cells)).toHaveLength(11);
    }
    expect(JSON.stringify(s)).toBe(before);
    expect(wall.player.formation).toEqual(s.player.formation);
  });

  it("방법 3은 연합군의 실제 부대를 읽지 않는다", () => {
    const s = ready();
    const snap = s.coalition!.report!.snapshot;
    if (snap.level !== 3) throw new Error("level");
    const a = bestDefense(s, snap, defenders(s), content, 4);
    const tampered = structuredClone(s);
    for (const id of s.coalition!.members) tampered.kingdoms[id]!.units = [];
    expect(bestDefense(tampered, snap, defenders(tampered), content, 4)).toEqual(a);
  });

  it("defend를 켰을 때만 방법에 맞게 정찰하고, 침공 직전의 가을에는 원정을 내지 않는다", () => {
    const run = (formation: "fixed" | "advice" | "confirm", defend: boolean, season: 0 | 2) => {
      const s = declaredGame(content);
      s.clock.season = season;
      const war = { formation, attack: () => true, ...(defend ? { defend } : {}) };
      return autoSeason(s, "conquestRuin", content, undefined, undefined, war);
    };
    expect(run("confirm", false, 0).state.coalition!.report).toBeUndefined();
    expect(run("fixed", true, 0).state.coalition!.report).toBeUndefined();
    expect(run("advice", true, 0).state.coalition!.report!.takenLevel).toBe(2);
    expect(run("confirm", true, 0).state.coalition!.report!.takenLevel).toBe(3);
    expect(run("fixed", false, 2).summary.battles.length).toBeGreaterThan(0);
    expect(run("fixed", true, 2).summary.battles).toEqual([]);
  });
});
