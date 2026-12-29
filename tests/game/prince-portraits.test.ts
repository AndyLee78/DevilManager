import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { projectReport } from "@game/intel";
import { assignPortraits } from "@game/portraits";
import { adultPrinces, loyaltyRisks, princeGeneral, settlePrinces } from "@game/princes";
import { parseSave } from "@game/save";
import { successors } from "@game/succession";
import type { GameState, GeneralState, IntelLevel } from "@game/types";

/** 왕자의 초상, 리포트, 충성 예고(T144). */

const content = loadContent();
const pool = new Map(content.portraits.map((p) => [p.id, p]));

function load(): GameState {
  const r = parseSave(readFileSync("tests/fixtures/saves/v25-princes.json", "utf8"), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function everyPrince(s: GameState) {
  return Object.keys(s.kingdoms).flatMap((kingdomId) =>
    adultPrinces(s, kingdomId).map((royal) => ({ kingdomId, royal })),
  );
}

describe("왕자 초상", () => {
  it("목록에 왕자 118장이 있고, 이용 조건을 확인하지 않은 Gemini 그림은 없다", () => {
    const princes = content.portraits.filter((p) => p.pool === "prince");
    expect(princes).toHaveLength(118);
    for (const p of princes) {
      const tags = JSON.parse(readFileSync(`art/portraits/prince/${p.id}.json`, "utf8")) as {
        source: { tool: string };
      };
      expect(tags.source.tool).not.toBe("gemini-web");
    }
  });

  it("예전 세이브를 읽으면 성년 왕자마다 출신 문화에 맞는 서로 다른 초상이 붙고, 늘 같다", () => {
    const list = everyPrince(load());
    expect(list.length).toBeGreaterThan(3);
    const ids = list.map((x) => x.royal.prince.portraitId!);
    for (const [i, x] of list.entries()) {
      const p = pool.get(ids[i]!)!;
      expect(p.pool).toBe("prince");
      const cultures: readonly string[] = content.kingdoms.find(
        (k) => k.id === x.kingdomId,
      )!.cultures;
      expect(p.culture.some((c) => cultures.includes(c))).toBe(true);
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(everyPrince(load()).map((x) => x.royal.prince.portraitId)).toEqual(ids);
  });

  it("장군이 되어도 같은 얼굴이고, 초상 없이 온 왕자 장군도 왕자 초상을 받는다", () => {
    const s = load();
    const { kingdomId, royal } = everyPrince(s)[0]!;
    const g = princeGeneral(royal, kingdomId, 60, content);
    expect(g.portraitId).toBe(royal.prince.portraitId);
    delete g.portraitId;
    s.player.generals.push(g);
    assignPortraits(s, content);
    expect(pool.get(g.portraitId!)?.pool).toBe("prince");
  });
});

describe("리포트의 왕자", () => {
  const s = load();
  const { kingdomId, royal } = everyPrince(s)[0]!;
  const view = (level: IntelLevel) =>
    projectReport(s.kingdoms[kingdomId]!, level, content, createRng(1));

  it("등급 1까지는 왕자가 있는지도 알 수 없다", () => {
    for (const level of [0, 1] as const) {
      const text = JSON.stringify(view(level));
      expect(text).not.toContain("adultPrinces");
      expect(text).not.toContain(royal.id);
      expect(text).not.toContain(royal.prince.name);
    }
  });

  it("등급 2·3은 나이만, 등급 4는 이름과 능력 구간까지", () => {
    for (const level of [2, 3] as const) {
      const v = view(level);
      if (v.level !== level) throw new Error("level");
      expect(v.adultPrinces).toContainEqual({ royalId: royal.id, age: royal.age });
      expect(JSON.stringify(v)).not.toContain(royal.prince.name);
      expect(JSON.stringify(v)).not.toContain("portrait.prince");
    }
    const v = view(4);
    if (v.level !== 4) throw new Error("level");
    const p = v.adultPrinces!.find((x) => x.royalId === royal.id)!;
    expect(p.name).toBe(royal.prince.name);
    expect(p.portraitId).toBe(royal.prince.portraitId);
    expect(p).not.toHaveProperty("aura");
  });
});

describe("충성 예고", () => {
  function withPrince(loyalty: number, home: { status: "vassal" | "ruined"; unrest: number }) {
    const s = load();
    const { kingdomId, royal } = everyPrince(s)[0]!;
    const g: GeneralState = princeGeneral(royal, kingdomId, loyalty, content);
    s.player.generals = [g];
    s.territories[kingdomId] = { kingdomId, since: s.clock, garrison: [], ...home };
    return { s, g };
  }
  const angry = content.campaign.unrest.rebelThreshold;

  it("태업 중, 곧 태업, 떠날 참을 나누고, 괜찮으면 알리지 않는다", () => {
    const kind = (loyalty: number, unrest: number, status: "vassal" | "ruined" = "vassal") =>
      loyaltyRisks(withPrince(loyalty, { status, unrest }).s, content).map((r) => r.kind);
    expect(kind(60, angry)).toEqual([]);
    expect(kind(22, 0)).toEqual([]);
    expect(kind(22, angry)).toEqual(["soon"]);
    expect(kind(19, 0)).toEqual(["slack"]);
    expect(kind(14, angry)).toEqual(["leave"]);
    // 돌아갈 왕조가 없으면 떠나지 않는다.
    expect(kind(5, angry, "ruined")).toEqual(["slack"]);
  });

  it("태업 중인 장군은 후임으로 추천하지 않는다", () => {
    const { s, g } = withPrince(19, { status: "vassal", unrest: 0 });
    for (const u of s.player.units) delete u.generalId;
    expect(successors(s, s.player.units[0]!, content)).toEqual([]);
    g.loyalty = 20;
    expect(successors(s, s.player.units[0]!, content).map((x) => x.general.id)).toEqual([g.id]);
  });

  it("떠난다고 알린 왕자는 그 계절 끝에 정말 떠나고, 아니면 남는다", () => {
    for (let loyalty = 0; loyalty <= 30; loyalty += 1) {
      for (const unrest of [0, angry]) {
        const { s } = withPrince(loyalty, { status: "vassal", unrest });
        const leaving = loyaltyRisks(s, content).some((r) => r.kind === "leave");
        settlePrinces(s, content, s.clock);
        expect(s.player.generals.length === 0, `${loyalty}/${unrest}`).toBe(leaving);
      }
    }
  });
});
