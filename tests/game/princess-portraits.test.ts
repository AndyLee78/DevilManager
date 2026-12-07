import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { autoRun } from "@game/autoplay";
import { projectReport } from "@game/intel";
import { migrateV11toV12 } from "@game/migrations/v11to12";
import { newGame } from "@game/newGame";
import { assignPortraits } from "@game/portraits";
import { autoPrologue } from "@game/prologue";
import { parseSave, serializeGame } from "@game/save";
import type { GameState, IntelLevel, RoyalProfile } from "@game/types";
import { withoutPrincessPortraits } from "../helpers/princessPortraits";

/** 공주 초상: 성년 공주의 신상과 가문 배우자에 공주 풀의 초상을 붙인다. */

const content = loadContent();
const pool = new Map(content.portraits.map((p) => [p.id, p]));

function profiles(s: GameState): { kingdomId: string; profile: RoyalProfile }[] {
  return [
    ...s.family.map((m) => ({ kingdomId: m.kingdomId, profile: m.profile })),
    ...Object.entries(s.kingdoms).flatMap(([kingdomId, k]) =>
      k.royals.flatMap((r) => (r.profile === undefined ? [] : [{ kingdomId, profile: r.profile }])),
    ),
  ];
}

function must(r: ReturnType<typeof parseSave>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("공주 초상", () => {
  it("목록에 공주 풀 120장이 있다", () => {
    expect(content.portraits.filter((p) => p.pool === "princess")).toHaveLength(120);
  });

  it("새 게임의 성년 공주는 모두 공주 풀의 초상을 갖고, 서로 겹치지 않고, 출신 문화가 맞는다", () => {
    for (const seed of [1, 2, 3]) {
      const s = newGame(seed, content);
      const all = profiles(s);
      expect(all.length).toBeGreaterThan(0);
      const ids = all.map((x) => x.profile.portraitId);
      for (const x of all) {
        const p = pool.get(x.profile.portraitId!);
        expect(p?.pool, x.profile.name).toBe("princess");
        const cultures = content.kingdoms.find((k) => k.id === x.kingdomId)!.cultures;
        expect(p!.culture.some((c) => (cultures as readonly string[]).includes(c))).toBe(true);
      }
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("같은 시드면 같은 얼굴이고, 장군 초상은 그대로다", () => {
    const a = newGame(7, content);
    const b = newGame(7, content);
    expect(profiles(a).map((x) => x.profile.portraitId)).toEqual(
      profiles(b).map((x) => x.profile.portraitId),
    );
    for (const g of a.player.generals) expect(pool.get(g.portraitId!)?.pool).not.toBe("princess");
  });

  it("탈환 공주는 가문에 들 때 초상을 받는다(첫 혈통 특성의 혈족 문화)", () => {
    const s = autoPrologue(newGame(3, content), content, 20);
    const keep = s.family.find((m) => m.id.startsWith("keep"))!;
    const p = pool.get(keep.profile.portraitId!);
    expect(p?.pool).toBe("princess");
    const lineage = content.campaign.lineages.find((l) => l.trait === keep.profile.traits[0])!;
    expect(p!.culture).toContain(lineage.culture);
  });

  it("세월이 흘러 성년이 된 공주도 초상을 받는다", () => {
    const start = newGame(4, content);
    delete start.prologue;
    const before = new Set(profiles(start).map((x) => x.profile.name));
    const end = autoRun(start, 16, "conquestVassal", content).state;
    const newcomers = profiles(end).filter((x) => !before.has(x.profile.name));
    expect(newcomers.length).toBeGreaterThan(0);
    for (const x of newcomers) expect(pool.get(x.profile.portraitId!)?.pool).toBe("princess");
  });

  it("리포트: 등급 2·3에는 초상이 없고, 이름이 보이는 등급 4에만 있다", () => {
    const s = newGame(3, content);
    const id = Object.keys(s.kingdoms).find((k) =>
      s.kingdoms[k]!.royals.some((r) => r.profile !== undefined),
    )!;
    const k = s.kingdoms[id]!;
    for (const level of [2, 3] as IntelLevel[]) {
      const v = projectReport(k, level, content, createRng(1));
      expect(JSON.stringify(v)).not.toContain("portrait.princess");
    }
    const v = projectReport(k, 4, content, createRng(1));
    if (v.level !== 4) throw new Error("level");
    for (const p of v.adultPrincesses) {
      const royal = k.royals.find((r) => r.id === p.royalId)!;
      expect(p.portraitId).toBe(royal.profile!.portraitId);
    }
  });

  it("세이브 11 → 12: 초상이 없던 세이브에 새 게임과 같은 초상이 붙고, 두 번 적용해도 같다", () => {
    const s = newGame(5, content);
    const raw = withoutPrincessPortraits(JSON.parse(serializeGame(s)) as Record<string, unknown>);
    raw.saveVersion = 11;
    const once = migrateV11toV12(raw, content);
    expect(migrateV11toV12(once, content)).toEqual(once);
    const loaded = must(
      parseSave(JSON.stringify(once).replace('"saveVersion":11', '"saveVersion":12'), content),
    );
    expect(profiles(loaded).map((x) => x.profile.portraitId)).toEqual(
      profiles(s).map((x) => x.profile.portraitId),
    );
    expect(must(parseSave(JSON.stringify(raw), content)).saveVersion).toBe(12);
  });

  it("assignPortraits는 이미 붙은 공주 초상을 바꾸지 않는다", () => {
    const s = newGame(6, content);
    const first = profiles(s)[0]!.profile;
    first.portraitId = "portrait.princess.0120";
    assignPortraits(s, content);
    expect(first.portraitId).toBe("portrait.princess.0120");
  });
});
