import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { claimant } from "@game/alliance";
import { bloodTrialTarget, houseDecide } from "@game/autoHouse";
import { autoSeason } from "@game/autoplay";
import { NO_FAMILY } from "@game/autoFamily";
import { NO_WORLD } from "@game/autoWorld";
import { atRank } from "@game/levels";
import { lineageDef } from "@game/lineage";
import type { GameState } from "@game/types";
import { allianceReady, seen } from "../helpers/alliance";

/** T150: 왕자와 동맹의 자동 방침. 게임 명령만 부른다. */

const content = loadContent();
const { years } = content.campaign.conquest.puppet;

/** 청할 수 있는 나라가 하나뿐인 판. 방침은 더 큰 나라가 있으면 그곳부터 정찰한다. */
function ready(): GameState {
  const { s, id } = allianceReady(content);
  for (const [k, kingdom] of Object.entries(s.kingdoms)) if (k !== id) kingdom.royals = [];
  return s;
}

function allied(house: "ally" | "puppet"): GameState {
  const next = houseDecide(ready(), house, content);
  expect(next.alliance).toBeDefined();
  return next;
}

/** 그 나라에 닿아 칠 수 있게 만든다. */
function reachable(s: GameState): GameState {
  const next = atRank(s, "overlord", content);
  for (const k of content.kingdoms) {
    if (k.id === next.alliance!.kingdomId || Object.keys(next.territories).length >= 6) continue;
    next.territories[k.id] = {
      kingdomId: k.id,
      status: "ruined",
      since: { ...next.clock },
      garrison: [],
    };
  }
  return next;
}

describe("왕자와 동맹의 자동 방침 (T150)", () => {
  it("방침이 없으면 상태가 그대로다", () => {
    const { s } = allianceReady(content);
    expect(houseDecide(s, undefined, content)).toBe(s);
  });

  it("keep은 동맹을 맺지 않고, ally와 puppet은 큰 결정 하나로 맺는다", () => {
    const s = ready();
    expect(houseDecide(s, "keep", content).alliance).toBeUndefined();
    for (const house of ["ally", "puppet"] as const) {
      expect(allied(house).decisionsLeft).toBeLessThan(s.decisionsLeft);
    }
  });

  it("puppet만 햇수를 채운 뒤, 칠 만할 때 왕좌를 요구하며 깬다", () => {
    for (const house of ["ally", "puppet"] as const) {
      const s = reachable(allied(house));
      const { kingdomId } = s.alliance!;
      s.clock.year += years - 1;
      expect(houseDecide(s, house, content).alliance?.kingdomId).toBe(kingdomId);
      s.clock.year += 1;
      expect(houseDecide(s, house, content, () => false).alliance?.kingdomId).toBe(kingdomId);
      const after = houseDecide(s, house, content);
      expect(claimant(after, kingdomId) !== undefined).toBe(house === "puppet");
    }
  });

  it("남길 공물보다 적으면 새 교섭을 시작하지 않는다", () => {
    const { s } = allianceReady(content);
    s.player.generals = s.player.generals.filter((g) => g.origin !== "prince");
    // 가문이 비면 구애가 먼저라 교섭하지 않는다. 방침은 수만 본다.
    s.family = [{} as never];
    for (const id of Object.keys(s.kingdoms)) seen(s, id, 4, content);
    const { tribute } = s;
    expect(houseDecide(s, "keep", content, () => true, tribute + 1).courtship).toBeNull();
    expect(houseDecide(s, "keep", content, () => true, tribute).courtship).not.toBeNull();
  });

  it("시련 던전은 깨어날 수 있는 장군이 출전할 때만, 해마다 한 번 간다", () => {
    const { s, envoy } = allianceReady(content);
    const next = atRank(s, content.campaign.bloodline.minRank, content);
    const cells = Object.values(next.player.formation.cells);
    for (const u of next.player.units) if (u.generalId === envoy.id) delete u.generalId;
    next.player.units.find((u) => u.id === cells[0])!.generalId = envoy.id;
    const g = next.player.generals.find((x) => x.id === envoy.id)!;
    g.traits = [lineageDef(next.lord.lineage, content).trait];
    delete g.bloodTrait;
    const id = bloodTrialTarget(next, content);
    expect(id).toBeDefined();
    next.dungeons[id!]!.enteredAt = { ...next.clock };
    expect(bloodTrialTarget(next, content)).toBeUndefined();
    delete next.dungeons[id!]!.enteredAt;
    g.traits = [];
    expect(bloodTrialTarget(next, content)).toBeUndefined();
  });

  it("방침을 넣어도 계절이 끝까지 돌고, 같은 판은 같은 결과다", () => {
    const { s } = allianceReady(content);
    const run = () => {
      let x = s;
      for (let i = 0; i < 6; i += 1) {
        x = autoSeason(x, "conquestRuin", content, NO_FAMILY, {
          ...NO_WORLD,
          house: "puppet",
        }).state;
      }
      return x;
    };
    const once = run();
    expect(once.clock.year * 4 + once.clock.season).toBeGreaterThan(
      s.clock.year * 4 + s.clock.season,
    );
    expect(run()).toEqual(once);
  });
});
