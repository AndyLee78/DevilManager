import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { nameText, setLocale, t } from "@content/text";
import { startBattle, stepRound } from "@engine/battle/simulate";
import type { ArmyInput, BloodTrait, CellId, PowerId, Side, TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { defaultSortie } from "@game/expedition";
import { parseSave } from "@game/save";
import type { GameState, TraitId } from "@game/types";
import { snapshotUnits } from "@render/battle/timeline";
import { powerTargets } from "@ui/battle/powerMenu";
import { bloodEffectText, bloodGiftText, bloodName } from "@ui/campaign/blood";
import { RosterScreen } from "@ui/campaign/RosterScreen";
import { TrialNote } from "@ui/campaign/TrialNote";

/** T147: 각성의 화면. 알리는 확률과 효과는 규칙과 같은 값이다. */

const content = loadContent();
const TRAITS: TraitId[] = ["spear", "fortress", "arcana", "riding"];

function load(): GameState {
  const r = parseSave(readFileSync("tests/fixtures/saves/v26-grown.json", "utf8"), content);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

afterEach(() => {
  setLocale("ko");
});

describe("글의 수", () => {
  it.each(["ko", "en"] as const)("%s: 효과와 얻는 것이 전투와 규칙의 값이다", (locale) => {
    setLocale(locale);
    const { bloodTraits: k } = content.balance;
    const n = {
      spear: k.spear.critChance * 100,
      fortress: (1 - k.fortress.duelTakenMult) * 100,
      arcana: k.arcana.powerMult,
      riding: (k.riding.chargeMult - 1) * 100,
    };
    for (const x of TRAITS) expect(bloodEffectText(x, content)).toContain(String(Math.round(n[x])));
    expect(bloodGiftText("arcana", content)).toContain(
      String(content.campaign.bloodline.arcanaMind),
    );
    expect(bloodGiftText("spear", content)).toContain(t("row.B"));
    expect(bloodGiftText("fortress", content)).toContain(t("row.F"));
  });
});

describe("시련 던전의 안내", () => {
  const note = (game: GameState, unitIds: readonly string[]) =>
    renderToStaticMarkup(createElement(TrialNote, { game, unitIds }));

  it("등급이 모자라면 언제 열리는지, 열리면 누가 몇 %인지, 빠지면 까닭을 적는다", () => {
    const s = load();
    const g = s.player.generals.find((x) => x.origin === "family")!;
    const { units } = defaultSortie(s, content)!;
    for (const u of s.player.units) if (u.generalId === g.id) delete u.generalId;
    const lead = s.player.units.find((u) => u.id === units[0])!;

    s.lord.rank = "demon";
    expect(note(s, units)).toContain(t("ui.trial.bloodLater", { rank: t("rank.greatDemon") }));

    s.lord.rank = "greatDemon";
    const names = nameText(g.name)!;
    expect(note(s, units)).toContain(t("ui.trial.bloodOthers", { names }));
    lead.generalId = g.id;
    const p = content.campaign.bloodline.chance * 100;
    const trait = t("trait.spear");
    expect(note(s, units)).toContain(t("ui.trial.bloodReady", { p, trait, names }));
    delete g.traits;
    expect(note(s, units)).toContain(t("ui.trial.bloodNone", { trait }));
    expect(note(s, units)).toContain(
      t("ui.trial.soldier", { m: content.campaign.trial.awakeningMult }),
    );
  });
});

describe("명부", () => {
  it("가문의 자식도 혈통 특성이 보이고, 깨어나면 표시와 효과가 붙는다", () => {
    const s = load();
    const g = s.player.generals.find((x) => x.origin === "family")!;
    const html = () => renderToStaticMarkup(createElement(RosterScreen, { game: s }));
    expect(html()).toContain(t("trait.spear"));
    expect(html()).not.toContain("blood-mark");
    g.bloodTrait = "spear";
    expect(html()).toContain("blood-mark");
    expect(html()).toContain(bloodName("spear"));
    expect(html()).toContain(bloodEffectText("spear", content));
  });
});

describe("비술로 세진 권능의 미리 보기", () => {
  const ALL: PowerId[] = ["dreadCry", "bloodPact", "shadowVeil", "dominion"];
  function army(side: Side, blood?: BloodTrait): ArmyInput {
    return {
      units: content.tactics.bulwark.map((s) => ({
        id: `${side}-${s.cell}`,
        troop: s.troop as TroopId,
        cell: s.cell as CellId,
        ability: 65,
        cohesion: 50,
        ...(blood !== undefined && s.cell === "M4"
          ? {
              general: {
                id: "g",
                ability: 80,
                naturalRow: "M" as const,
                stats: {},
                lead: 70,
                bloodTrait: blood,
              },
            }
          : {}),
      })),
      reserves: [],
      ...(side === "a" ? { powers: { loaded: ALL, uses: 2 } } : {}),
    };
  }

  it("외침과 군림의 미리 보기가 엔진이 실제로 바꾼 값과 같다", () => {
    for (const power of ["dreadCry", "dominion"] as const) {
      for (const blood of ["arcana", undefined] as const) {
        const input = { a: army("a", blood), b: army("b"), recordEvents: true };
        const s = startBattle(input, content, createRng(3));
        const units = snapshotUnits(s.units);
        const target = powerTargets(units, power, content.balance).find(
          (x) => x.aim.lane === undefined || x.aim.lane === 4,
        )!;
        stepRound(s, { powers: [{ side: "a", power, ...target.aim }] });
        const event = s.events.find((e) => e.t === "power");
        if (event?.t !== "power") throw new Error("no power event");
        const after = new Map(event.targets.map((x) => [x.unit, x.morale]));
        const base = content.balance.powers[power].morale;
        expect(target.changes.length).toBeGreaterThan(0);
        for (const c of target.changes) {
          expect(after.get(c.unit.id), c.unit.cell).toBeCloseTo(c.unit.morale + c.delta, 9);
          const strong = blood === "arcana" && c.unit.cell.endsWith("4");
          const mult = strong ? content.balance.bloodTraits.arcana.powerMult : 1;
          expect(Math.abs(c.delta), c.unit.cell).toBe(base * mult);
        }
      }
    }
  });

  it("장막은 비술이 선 레인만 두 배로 적고, 적의 비술은 세지 않는다", () => {
    const veil = (units: ReturnType<typeof snapshotUnits>) =>
      powerTargets(units, "shadowVeil", content.balance).find((x) => x.aim.lane === 4)!.changes;
    const ours = startBattle({ a: army("a", "arcana"), b: army("b") }, content, createRng(3));
    const plain = Math.round((1 - content.balance.powers.shadowVeil.rangedMult) * 100);
    const list = veil(snapshotUnits(ours.units));
    expect(list.length).toBeGreaterThan(0);
    for (const c of list) expect(c.delta).toBe(c.unit.cell === "B4" ? plain * 2 : plain);
    const theirs = startBattle({ a: army("a"), b: army("b", "arcana") }, content, createRng(3));
    for (const c of veil(snapshotUnits(theirs.units))) expect(c.delta).toBe(plain);
  });
});
