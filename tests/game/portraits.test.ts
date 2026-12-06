import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { projectReport } from "@game/intel";
import { newGame } from "@game/newGame";
import { assignPortraits, personTraits } from "@game/portraits";
import { parseSave, serializeGame } from "@game/save";
import type { Result } from "@game/result";
import type { GameState } from "@game/types";

/** 초상 배정(기획서 24.3절). */

const content = loadContent();
const byId = new Map(content.portraits.map((p) => [p.id, p]));

function allGenerals(s: GameState) {
  return [...s.player.generals, ...Object.values(s.kingdoms).flatMap((k) => k.generals)];
}

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("초상 목록", () => {
  it("검수를 통과한 초상만 들어 있고, 그림 파일이 있다", () => {
    expect(content.portraits.length).toBeGreaterThan(0);
    for (const p of content.portraits) {
      const tags = JSON.parse(readFileSync(`art/portraits/${p.pool}/${p.id}.json`, "utf8")) as {
        rating?: { pass?: boolean };
      };
      expect(tags.rating?.pass).toBe(true);
      expect(existsSync(`public/portraits/${p.id}.webp`)).toBe(true);
    }
  });
});

describe("초상 배정", () => {
  const s = newGame(7, content);

  it("새 게임의 모든 장군에게 서로 다른 초상이 붙는다", () => {
    const ids = allGenerals(s).map((g) => g.portraitId);
    for (const id of ids) expect(id !== undefined && byId.has(id)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("마왕군 가신은 악마 풀의 가신 몫에서 고른다", () => {
    for (const g of s.player.generals) {
      const p = byId.get(g.portraitId!)!;
      expect(p.pool).toBe("demon");
      expect(p.role).toBe("retainer");
    }
  });

  it("왕국 장군은 이름에서 읽은 문화와 성별에 맞는 사람 장군 초상이다", () => {
    for (const def of content.kingdoms) {
      for (const g of s.kingdoms[def.id]!.generals) {
        const traits = personTraits(g.name, def.cultures, content);
        expect(traits).toBeDefined();
        const p = byId.get(g.portraitId!)!;
        expect(p.pool).toBe("general");
        expect(p.race).toBe("human");
        expect(p.culture).toContain(traits!.culture);
        expect(p.sex).toBe(traits!.sex);
      }
    }
  });

  it("같은 시드면 같은 초상이고, 왕국 장군의 얼굴은 게임 시드와 상관없다", () => {
    const again = newGame(7, content);
    expect(allGenerals(again).map((g) => g.portraitId)).toEqual(
      allGenerals(s).map((g) => g.portraitId),
    );
    const other = newGame(8, content);
    for (const id of Object.keys(s.kingdoms)) {
      expect(other.kingdoms[id]!.generals.map((g) => g.portraitId)).toEqual(
        s.kingdoms[id]!.generals.map((g) => g.portraitId),
      );
    }
  });

  it("다시 불러도 이미 붙은 초상은 바뀌지 않고 무작위 상태도 그대로다", () => {
    const copy = structuredClone(s);
    assignPortraits(copy, content);
    expect(copy).toEqual(s);
  });

  it("새로 생긴 장군(각성)에게는 남은 가신 초상을 준다", () => {
    const copy = structuredClone(s);
    const base = copy.player.generals[0]!;
    copy.player.generals.push({ ...base, id: "p-g99", portraitId: undefined, origin: "awakened" });
    assignPortraits(copy, content);
    const got = copy.player.generals.at(-1)!.portraitId!;
    expect(byId.get(got)?.role).toBe("retainer");
    expect(s.player.generals.map((g) => g.portraitId)).not.toContain(got);
  });

  it("가신 초상이 다 떨어지면 혼혈 장군 풀로 넘어간다", () => {
    const copy = structuredClone(s);
    const base = copy.player.generals[0]!;
    const retainers = content.portraits.filter((p) => p.role === "retainer").length;
    for (let i = 0; i < retainers; i += 1) {
      copy.player.generals.push({ ...base, id: `p-g${100 + i}`, portraitId: undefined });
    }
    assignPortraits(copy, content);
    const races = copy.player.generals.map((g) => byId.get(g.portraitId!)!.race);
    expect(races).toContain("half-demon");
  });
});

describe("초상과 세이브·리포트", () => {
  const s = newGame(11, content);

  it("세이브를 거쳐도 초상이 남는다", () => {
    const back = must(parseSave(serializeGame(s), content));
    expect(allGenerals(back).map((g) => g.portraitId)).toEqual(
      allGenerals(s).map((g) => g.portraitId),
    );
  });

  it("초상이 없던 세이브를 불러오면 지금 규칙대로 채운다", () => {
    const old = structuredClone(s);
    for (const g of allGenerals(old)) delete g.portraitId;
    const back = must(parseSave(serializeGame(old), content));
    expect(allGenerals(back).map((g) => g.portraitId)).toEqual(
      allGenerals(s).map((g) => g.portraitId),
    );
  });

  it("등급 2 리포트의 장군에 초상이 실린다", () => {
    const [id, kingdom] = Object.entries(s.kingdoms)[0]!;
    const view = projectReport(kingdom, 2, content, createRng(1));
    expect(view.level).toBe(2);
    if (view.level !== 2) return;
    const want = new Map(kingdom.generals.map((g) => [g.name, g.portraitId]));
    for (const g of view.generals) expect(g.portraitId).toBe(want.get(g.name));
    expect(s.intel[id]).toBeUndefined();
  });

  it("초상이 없던 등급 2 리포트도 불러올 때 채운다", () => {
    const old = structuredClone(s);
    const [id, kingdom] = Object.entries(old.kingdoms)[0]!;
    const view = projectReport(kingdom, 2, content, createRng(1));
    if (view.level !== 2) throw new Error("level");
    for (const g of view.generals) delete g.portraitId;
    old.intel[id] = {
      kingdomId: id,
      level: 2,
      takenLevel: 2,
      takenAt: { ...old.clock },
      detected: false,
      snapshot: view,
    };
    for (const g of allGenerals(old)) delete g.portraitId;
    const back = must(parseSave(serializeGame(old), content));
    const snap = back.intel[id]!.snapshot;
    if (snap.level !== 2) throw new Error("level");
    for (const g of snap.generals) expect(g.portraitId).toBeDefined();
  });
});
