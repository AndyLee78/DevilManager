import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadContent } from "@content/load";
import tacticsData from "@content/data/tactics.json";
import { parseContentFile, tacticSchema, tacticsSchema } from "@content/schema";
import { t } from "@content/text";

interface Fixtures {
  constants: Record<string, number>;
  tactics: unknown;
}

const fixtures = JSON.parse(
  readFileSync(path.join(process.cwd(), "sim/fixtures/battle_fixtures.json"), "utf8"),
) as Fixtures;

const constantPaths: ReadonlyArray<readonly [string, string]> = [
  ["unit.hpPerVit", "HP_PER_VIT"],
  ["damage.k", "DMG_K"],
  ["damage.critDivisor", "CRIT_DIV"],
  ["damage.critMult", "CRIT_MULT"],
  ["damage.hitSpread", "HIT_SPREAD"],
  ["ranged.bypassEff", "BYPASS_EFF"],
  ["ranged.mobileBypassEff", "MOBILE_BYPASS_EFF"],
  ["ranged.harassEff", "HARASS_EFF"],
  ["melee.backRowDefMult", "BACK_MELEE_DEF"],
  ["middle.healK", "HEAL_K"],
  ["duel.initiativeBonus", "INIT_BONUS"],
  ["duel.lossHpRatio", "DUEL_LOSS_HP"],
  ["duel.drawHpRatio", "DUEL_DRAW_HP"],
  ["duel.k", "DUEL_K"],
  ["duel.exp", "DUEL_EXP"],
  ["duel.drawGap", "DUEL_DRAW_GAP"],
  ["duel.routRemain", "DUEL_ROUT"],
  ["morale.k", "MORALE_K"],
  ["outcome.maxRounds", "MAX_ROUNDS"],
  ["general.unitWeight", "GEN_UNIT_W"],
  ["general.generalWeight", "GEN_W"],
  ["general.leadK", "LEAD_K"],
  ["morale.generalFallAdjacent", "GEN_FALL_MORALE"],
  ["general.deathChance", "GEN_DEATH"],
  ["general.attachCohesion", "ATTACH_COH"],
];

function readPath(value: unknown, dotted: string): unknown {
  return dotted.split(".").reduce<unknown>((current, key) => {
    if (typeof current !== "object" || current === null || !(key in current)) {
      return undefined;
    }
    return (current as Record<string, unknown>)[key];
  }, value);
}

describe("콘텐츠 JSON", () => {
  const content = loadContent();

  it("balance.json이 fixture constants와 같다", () => {
    for (const [dotted, name] of constantPaths) {
      expect(readPath(content.balance, dotted), name).toBe(fixtures.constants[name]);
    }
    expect(content.balance.condition.sd).toBe(0);
  });

  it("tactics.json이 fixture tactics와 같다", () => {
    // 몰아 서는 전술(tactics-extra.json, Q-037)은 시뮬레이터에 없어 이 비교에서 뺀다.
    expect(parseContentFile("tactics.json", tacticsSchema, tacticsData)).toEqual(fixtures.tactics);
    expect(content.tactics).toMatchObject(fixtures.tactics as object);
  });

  it("칸이 10개이거나 겹치면 전술 스키마가 거부한다", () => {
    const tactic = content.tactics.bulwark.map((slot) => ({ ...slot }));
    const short = tactic.slice(0, 10);
    const overlapped = tactic.map((slot, index) =>
      index === 1 ? { ...slot, cell: tactic[0]?.cell ?? slot.cell } : slot,
    );

    expect(() => parseContentFile("tactics.json", tacticSchema, short)).toThrow(/tactics\.json/);
    expect(() => parseContentFile("tactics.json", tacticSchema, overlapped)).toThrow(
      /tactics\.json/,
    );
  });

  it("없는 문자열 키는 키를 돌려주고 개발 빌드에서 경고한다", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(t("missing.key")).toBe("missing.key");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("자리표시자를 바꾼다", () => {
    expect(t("battle.event.duelWin", { winner: "린" })).toBe("린의 장군이 결투에서 이겼다");
  });

  it("dev-presets.json 기본 능력·연대·장군 능력이다", () => {
    expect(content.devPresets.unitAbility).toBe(70);
    expect(content.devPresets.unitCohesion).toBe(50);
    expect(content.devPresets.generalAbility).toBe(85);
    expect(content.devPresets.reserves.a).toHaveLength(5);
    expect(content.devPresets.reserves.b).toHaveLength(5);
  });

  it("콘텐츠에 없는 병종 문자열 키가 없다", () => {
    expect(content.strings["troop.scout"]).toBeUndefined();
    expect(content.strings["troop.band"]).toBeUndefined();
    expect(content.strings["troop.mage"]).toBeUndefined();
  });
});
