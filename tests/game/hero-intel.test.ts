import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { nameText, setLocale } from "@content/text";
import { finishBattle } from "@engine/battle/simulate";
import type { CellId } from "@engine/battle/types";
import { deployView } from "@game/deployView";
import { duelForecast } from "@game/duelForecast";
import { mapView } from "@game/forecast";
import { currentGoal, markGuideSeen, nextGuide, GUIDE_IDS } from "@game/guide";
import { heroesNotice } from "@game/heroesNotice";
import { HEROES_ID, heroesComing } from "@game/heroParty";
import { resolveHeroes, startHeroBattle, turnHeroes } from "@game/heroes";
import { keepAlerts } from "@game/keepAlerts";
import { recommendFormation } from "@game/recommendFormation";
import { parseSave, serializeGame } from "@game/save";
import { applyDecision } from "@game/season";
import { tacticAdvice } from "@game/tacticAdvice";
import { threatOutlook } from "@game/threat";
import type { GameState, GeneralState } from "@game/types";
import { HERO_CELLS, heroInvading, heroScouted, heroSummer } from "../helpers/heroes";

/** T118: 용사의 정찰, 예고, 결과, 연대기. */

const content = loadContent();
const cells = Object.keys(HERO_CELLS) as CellId[];

describe("용사 정찰", () => {
  it("정찰대는 등급 2, 강행은 등급 3. 들키면 2까지만 보인다", () => {
    const s = heroSummer("declared");
    expect(heroScouted(s, "scout").heroRaid!.report).toMatchObject({ level: 2, takenLevel: 2 });
    expect(heroScouted(s, "force").heroRaid!.report).toMatchObject({ level: 3, takenLevel: 3 });
    const caught = heroScouted(s, "force", true).heroRaid!.report!;
    expect(caught).toMatchObject({ level: 2, takenLevel: 3, detected: true });
  });

  it("정찰하지 않았거나 등급 3이 아니면 칸이 배치 화면과 예보로 새지 않는다", () => {
    const s = heroSummer("declared");
    for (const blind of [s, heroScouted(s, "scout"), heroScouted(s, "force", true)]) {
      const at = heroInvading(blind);
      const view = deployView(at, content)!;
      expect(view.enemy.kind).toBe("fog");
      expect(duelForecast(at, view, view.formation.cells, content)).toEqual([]);
      // 누가 오는지는 알려져 있지만 칸의 순서가 아니라 파티의 순서다.
      expect(view.heroes).toEqual(["heroA1", "heroA2", "heroA3", "heroA4"]);
      const { enemy, heroes } = view;
      for (const cell of cells) expect(JSON.stringify({ enemy, heroes })).not.toContain(cell);
    }
  });

  it("칸이 달라도 모르는 동안에는 보이는 것이 모두 같다", () => {
    const a = heroInvading(heroSummer("declared"));
    const b = structuredClone(a);
    b.heroRaid!.cells = { F1: "heroA1", F7: "heroA2", B1: "heroA3", B7: "heroA4" };
    const seen = (s: GameState) => {
      const v = deployView(s, content)!;
      const rec = recommendFormation(s, v, v.formation.cells, content);
      return JSON.stringify([
        v,
        rec,
        mapView(s, content),
        keepAlerts(s, content),
        currentGoal(s, content),
      ]);
    };
    expect(seen(a)).toBe(seen(b));
  });

  it("등급 3이면 칸마다 누구인지 보이고, 전술과 예비대는 없다", () => {
    const view = deployView(heroInvading(heroScouted(heroSummer("declared"), "force")), content)!;
    const e = view.enemy;
    if (e.kind !== "silhouette") throw new Error("kind");
    expect(Object.fromEntries(Object.entries(e.cells).map(([c, x]) => [c, x.hero]))).toEqual(
      HERO_CELLS,
    );
    expect(e.stale).toBe(false);
    expect(tacticAdvice(view, content).enemy).toBeUndefined();
  });

  it("소식을 들은 동안에만 보낼 수 있고 큰 결정과 공물을 쓴다", () => {
    const send = (s: GameState) =>
      applyDecision(s, { kind: "scout", kingdomId: HEROES_ID, mode: "force" }, content);
    const s = heroSummer("declared");
    const r = send(s);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.decisionsLeft).toBe(s.decisionsLeft - 1);
    expect(r.state.tribute).toBe(s.tribute - content.campaign.intel.force.cost);
    expect(send(heroSummer("hidden"))).toMatchObject({ ok: false, error: "noHeroScout" });
    const none = heroSummer("hidden");
    delete none.heroRaid;
    expect(send(none)).toMatchObject({ ok: false, error: "noHeroScout" });
  });

  it("리포트는 저장하고 다시 열어도 남는다", () => {
    const s = heroScouted(heroSummer("declared"), "force");
    const r = parseSave(serializeGame(s), content);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.heroRaid).toEqual(s.heroRaid);
  });
});

describe("용사와의 배치", () => {
  const known = heroInvading(heroScouted(heroSummer("declared"), "force"));

  it("추천 배치는 용사의 칸을 비킨다", () => {
    const view = deployView(known, content)!;
    const rec = recommendFormation(known, view, view.formation.cells, content)!;
    const mine = Object.keys(rec.formation.cells);
    expect(mine).toHaveLength(Object.keys(view.formation.cells).length);
    for (const c of cells) expect(mine).not.toContain(c);
    expect(rec.basis).toBe("heroes");
    expect(rec.after).toEqual([]);
  });

  it("겹친 칸의 예보는 용사가 누구인지 알고 결투 피해 1.5배를 셈에 넣는다", () => {
    const view = deployView(known, content)!;
    const ids = Object.values(view.formation.cells);
    const mine = { F3: ids[0]!, M5: ids[1]!, F1: ids[2]! };
    const found = duelForecast(known, view, mine, content);
    expect(found.map((d) => [d.cell, d.hero])).toEqual([
      ["F3", "heroA4"],
      ["M5", "heroA2"],
    ]);
    const softer = structuredClone(content);
    softer.campaign.heroRaid.duelDamage = 0.000001;
    softer.campaign.heroRaid.hpMult = 0.000001;
    expect(found.map((d) => d.mark)).toEqual(["bad", "bad"]);
    const soft = duelForecast(known, view, mine, softer);
    expect(soft.map((d) => d.mark)).not.toContain("bad");
  });
});

describe("용사의 소식과 창", () => {
  it("몰래 떠난 원정은 창, 지도, 목표, 확률 어디에도 티가 나지 않는다", () => {
    const hidden = heroSummer("hidden");
    hidden.lord.threat = 100;
    const none = structuredClone(hidden);
    delete none.heroRaid;
    expect(heroesNotice(none, hidden, content)).toBeUndefined();
    const seen = (s: GameState) =>
      JSON.stringify([
        mapView(s, content),
        currentGoal(s, content),
        keepAlerts(s, content),
        threatOutlook(s, content),
      ]);
    expect(seen(hidden)).toBe(seen(none));
    expect(threatOutlook(hidden, content).heroes).toBeGreaterThan(0);
  });

  it("소식을 들으면 누가 오는지 한 번 알리고, 칸은 담지 않는다", () => {
    const next = heroSummer("declared");
    const notice = heroesNotice(heroSummer("hidden"), next, content);
    expect(notice).toEqual({
      kind: "declared",
      party: "A",
      heroes: ["heroA1", "heroA2", "heroA3", "heroA4"],
    });
    expect(heroesNotice(next, structuredClone(next), content)).toBeUndefined();
  });

  it("막은 결과는 쓰러진 용사와 물러간 용사를 가르고 연대기에 남는다", () => {
    const s = heroInvading(heroSummer("declared"));
    const result = finishBattle(startHeroBattle(s, content));
    for (const winner of ["a", "b"] as const) {
      const r = resolveHeroes(s, { ...result, winner }, content);
      if (!r.ok) throw new Error(r.error);
      const notice = heroesNotice(s, r.state, content);
      if (notice?.kind !== "result") throw new Error("kind");
      expect(notice.outcome).toBe(winner === "a" ? "won" : "lost");
      expect([...notice.fallen, ...notice.left].sort()).toEqual(
        heroesComing(s.heroRaid!, content).map((m) => m.id),
      );
      expect(notice.fallen).toEqual(r.state.fallenHeroes ?? []);
      expect(notice.ruined === undefined).toBe(winner === "a");
      const kinds = r.state.chronicle!.events.map((c) => c.kind);
      expect(kinds).toContain(winner === "a" ? "heroesWon" : "heroesLost");
      const back = parseSave(serializeGame(r.state), content);
      expect(back.ok).toBe(true);
    }
  });

  it("싸울 부대가 없어 그냥 져도 창과 연대기가 알린다", () => {
    const s = heroSummer("declared");
    s.clock.season = 2;
    s.player.units = [];
    s.player.formation = { cells: {}, reserves: [] };
    const next = structuredClone(s);
    turnHeroes(next, content);
    expect(next.heroRaid).toBeUndefined();
    expect(heroesNotice(s, next, content)).toMatchObject({ kind: "result", outcome: "lost" });
    expect(next.chronicle!.events.some((c) => c.kind === "heroesLost")).toBe(true);
  });

  it("목표, 가신의 안내, 거점의 알림이 정찰과 방어를 가리킨다", () => {
    const before = GUIDE_IDS.filter((id) => id !== "heroesFirst" && id !== "heroDefenseFirst");
    const s = before.reduce(markGuideSeen, heroSummer("declared"));
    expect(currentGoal(s, content).key).toBe("goal.heroes");
    expect(nextGuide(s, "hq", content)).toBe("heroesFirst");
    expect(JSON.stringify(keepAlerts(s, content))).toContain('"heroes"');
    expect(JSON.stringify(keepAlerts(heroScouted(s, "force"), content))).not.toContain('"heroes"');
    const at = heroInvading(s);
    expect(currentGoal(at, content).key).toBe("goal.heroDefense");
    expect(nextGuide(at, "hq", content)).toBe("heroDefenseFirst");
    expect(JSON.stringify(keepAlerts(at, content))).toContain('"heroDefense"');
  });
});

describe("용사의 신상", () => {
  const all = content.campaign.heroRaid.parties.flatMap((p) => p.members);

  it("열두 명 모두 제 초상이 있고, 장군에게는 돌아가지 않는다", () => {
    const pool = new Map(content.portraits.map((p) => [p.id, p]));
    expect(new Set(all.map((m) => m.portrait)).size).toBe(12);
    for (const m of all) expect(pool.get(m.portrait)?.pool, m.id).toBe("hero");
    const s = heroSummer("declared");
    const worn = [s.player.generals, ...Object.values(s.kingdoms).map((k) => k.generals)]
      .flat()
      .map((g: GeneralState) => g.portraitId);
    for (const m of all) expect(worn).not.toContain(m.portrait);
  });

  it("이름을 장군 이름의 규칙으로는 지을 수 없다", () => {
    for (const parts of Object.values(content.names.person)) {
      const heads = parts.front;
      const ends = [...parts.endM, ...parts.endF];
      for (const n of all.map((m) => nameText(m.id, "ko")!)) {
        expect(heads.some((h) => n.startsWith(h)) && ends.some((e) => n.endsWith(e)), n).toBe(
          false,
        );
      }
    }
  });

  it("이름은 두 언어에 있고 서로 다르며, 판에 있는 사람과 겹치지 않는다", () => {
    const s = heroSummer("declared");
    const people = new Set(
      [s.player.generals, ...Object.values(s.kingdoms).map((k) => k.generals)]
        .flat()
        .map((g) => g.name),
    );
    try {
      for (const locale of ["ko", "en"] as const) {
        setLocale(locale);
        const names = all.map((m) => nameText(m.id)!);
        expect(new Set(names).size).toBe(12);
        for (const m of all) expect(nameText(m.id), m.id).not.toBe(m.id);
        for (const n of names) expect(people.has(n), n).toBe(false);
      }
    } finally {
      setLocale("ko");
    }
  });
});
