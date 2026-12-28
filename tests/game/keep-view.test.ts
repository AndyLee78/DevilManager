import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { declareExpedition } from "@game/expedition";
import { keepView } from "@game/keepView";
import { newGame } from "@game/newGame";
import type { GameState } from "@game/types";

/** 6단계 K2: 거점 그림에 넘기는 값. 시설·계절·공사·원정만 보고, 끝값으로 자른다. */

const content = loadContent();

function must(r: { ok: true; state: GameState } | { ok: false; error: string }): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("keepView", () => {
  it("새 게임: 봄, 성벽 0, 훈련 시설 1, 병영 1, 저택 1, 가정교사 0, 공사 없음, 원정 없음", () => {
    expect(keepView(newGame(1, content), content)).toEqual({
      season: 0,
      wall: 0,
      training: 1,
      barracks: 1,
      manor: 1,
      tutors: 0,
      workshop: false,
      building: null,
      away: false,
    });
  });

  it("성벽은 wallStep 단위의 단계로, 모든 칸은 데이터의 끝값으로 자른다", () => {
    const s = newGame(1, content);
    const f = content.campaign.facilities;
    s.player.facilities = { training: 99, barracks: 99, wall: 999, manor: 99, tutors: 99 };
    const v = keepView(s, content);
    expect(v.wall).toBe(f.wallMax / f.wallStep);
    expect(v.training).toBe(f.trainingMax);
    expect(v.barracks).toBe(f.barracksCapacity.length);
    expect(v.manor).toBe(content.campaign.marriage.spousesByManor.length);
    expect(v.tutors).toBe(content.campaign.manor.tutorMax);
    s.player.facilities.wall = f.wallStep * 2 + 3;
    expect(keepView(s, content).wall).toBe(2);
  });

  it("공사 중인 시설과 계절이 그대로 들어간다", () => {
    const s = newGame(1, content);
    s.construction = { kind: "manor", doneAt: { ...s.clock } };
    s.clock = { ...s.clock, season: 3 };
    const v = keepView(s, content);
    expect(v.building).toBe("manor");
    expect(v.season).toBe(3);
  });

  it("끝나지 않은 원정이 있으면 away", () => {
    let s = newGame(13, content);
    const units = Object.values(s.player.formation.cells) as string[];
    s = must(
      declareExpedition(s, { kind: "dungeon", id: content.dungeons[0]!.id }, units, [], content),
    );
    expect(keepView(s, content).away).toBe(true);
  });
});
