import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { setLocale } from "@content/text";
import type { ArmyInput, BattleResult } from "@engine/battle/types";
import { assignGeneral } from "@game/barracks";
import { settleBattle, traditionsToCome } from "@game/battleOutcome";
import { deployView } from "@game/deployView";
import { startExpeditionBattle } from "@game/expedition";
import { activeGenerals } from "@game/generals";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import {
  heardTraditions,
  sleepingAfterAssign,
  traditionStates,
  withTraditions,
  type Foe,
} from "@game/traditions";
import type { Expedition, GameState, UnitTradition } from "@game/types";
import { BarracksScreen } from "@ui/campaign/BarracksScreen";
import { earnedLines, traditionEffectText, traditionShortText } from "@ui/campaign/tradition";
import { UnitHistoryView } from "@ui/campaign/UnitHistoryView";
import { chronicle, chronicleUnitNo } from "@game/chronicle";

/** T125: 부대 전통의 화면. */

const content = loadContent();
const k = content.campaign.traditions;
const FOE = "bern";
const html = (el: ReactNode) => renderToStaticMarkup(el);

afterEach(() => {
  setLocale("ko");
});

function game(): GameState {
  const s = atRank(newGame(3, content), "demon", content);
  delete s.prologue;
  return s;
}
const tradition = (id: UnitTradition["id"], kingdomId?: string): UnitTradition => ({
  id,
  at: { year: 2, season: 1, week: 0 },
  ...(kingdomId === undefined ? {} : { kingdomId, place: kingdomId }),
});

/** 본거지 편성으로 공성을 앞둔 원정. */
function atSiege(s: GameState): GameState {
  const f = s.player.formation;
  const units = Object.values(f.cells);
  s.expeditions = [
    {
      id: "e1",
      targetKind: "kingdom",
      targetId: FOE,
      phase: "siege",
      weeksLeftInPhase: 0,
      units,
      reserves: [...f.reserves],
      formation: structuredClone(f),
      home: true,
      siege: { field: { playerOut: [], kingdomOut: [] } },
    } as unknown as Expedition,
  ];
  return s;
}
function siegeWon(s: GameState): BattleResult {
  const fielded = Object.values(s.player.formation.cells);
  return {
    winner: "b",
    reason: "gate",
    endRound: 4,
    fallenGenerals: [],
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: fielded },
    stood: { a: [], b: fielded },
  } as unknown as BattleResult;
}

describe("효과의 글", () => {
  const cases: [UnitTradition["id"], Foe][] = [
    ["underWalls", { kingdomId: FOE, siege: true }],
    ["unbroken", {}],
    ["heroHunter", { heroes: true }],
    ["grudge", { kingdomId: FOE }],
    ["vengeance", { kingdomId: FOE }],
  ];
  it("전투에 싣는 값과 같다", () => {
    for (const [id, foe] of cases) {
      const s = game();
      const u = s.player.units[0]!;
      u.cohesion = 90;
      const kingdomId = id === "grudge" || id === "vengeance" ? FOE : undefined;
      u.traditions = [tradition(id, kingdomId)];
      expect(heardTraditions(u, foe, content).map((x) => x.id)).toEqual([id]);
      const army = { units: [{ id: u.id, rankBonus: 3 }] } as unknown as ArmyInput;
      const input = withTraditions(army, s, foe, content).units[0]!;
      const moved = {
        morale: input.rankBonus! - 3,
        damage: Math.round(((input.damageMult ?? 1) - 1) * 100),
        out: input.breakMorale,
      };
      const n =
        moved.morale !== 0
          ? moved.morale > 0
            ? `+${moved.morale}`
            : `−${-moved.morale}`
          : moved.damage !== 0
            ? `+${moved.damage}%`
            : `−${-moved.out!}`;
      expect(traditionEffectText({ id, kingdomId }, content), id).toContain(n);
      expect(traditionShortText(id, content), id).toContain(n);
    }
  });

  it("배속과 연대의 바닥도 실제로 바뀌는 값이다", () => {
    const s = game();
    const u = s.player.units[0]!;
    const free = activeGenerals(s.player.generals).find((g) => g.id !== u.generalId)!;
    u.cohesion = 70;
    u.traditions = [tradition("threeGuards")];
    const r = assignGeneral(s, u.id, free.id, content);
    if (!r.ok) throw new Error(r.error);
    const now = r.state.player.units.find((x) => x.id === u.id)!;
    expect(now.cohesion).toBe(sleepingAfterAssign(u, content).cohesion);
    expect(traditionEffectText({ id: "threeGuards" }, content)).toContain(`−${70 - now.cohesion}`);
    expect(traditionEffectText({ id: "oldFlag" }, content)).toContain(String(k.oldFlag.floor));
  });
});

describe("병영", () => {
  it("잠든 전통은 깨어나는 연대를, 자리에서 밀려난 전통은 까닭을 보인다", () => {
    const s = game();
    const u = s.player.units[0]!;
    u.cohesion = 65;
    u.traditions = [
      tradition("underWalls"),
      tradition("heroHunter"),
      tradition("vengeance", "bern"),
      tradition("unbroken"),
    ];
    const states = traditionStates(u, content);
    expect(states.map((x) => x.awake)).toEqual([false, false, true, true]);
    expect(states[1]!.wakesAt).toBe(k.wake[2]);
    expect(states[0]!.wakesAt).toBeUndefined();
    const page = html(createElement(BarracksScreen, { game: s }));
    expect(page).toContain("「설욕」");
    expect(page).toContain("연대 80에서 깨어난다");
    expect(page).toContain("나중에 얻은 3개까지만");
  });

  it("새 장군을 붙여 잠들 전통을 미리 알린다", () => {
    const s = game();
    const u = s.player.units[0]!;
    u.traditions = [tradition("underWalls")];
    u.cohesion = 45;
    expect(html(createElement(BarracksScreen, { game: s }))).toContain(
      "연대가 45 → 33. 「성벽 아래」 전통이 잠든다",
    );
    u.cohesion = 60;
    expect(html(createElement(BarracksScreen, { game: s }))).not.toContain("전통이 잠든다");
  });

  it("영어로도 빈 글 없이 보인다", () => {
    setLocale("en");
    const s = game();
    s.player.units[0]!.traditions = [
      tradition("underWalls"),
      tradition("unbroken"),
      tradition("heroHunter"),
      tradition("threeGuards"),
      tradition("oldFlag"),
      tradition("grudge", "bern"),
      tradition("vengeance", "arden"),
    ];
    const page = html(createElement(BarracksScreen, { game: s }));
    expect(page).toContain("Blood Grudge");
    expect(page).not.toMatch(/tradition\.[a-zA-Z]/);
    expect(page).not.toMatch(/\{(n|when|place|kingdom|y)\}/);
  });
});

describe("배치와 결과", () => {
  it("배치 카드에는 이번 적에게 듣는 전통만 붙는다", () => {
    const s = game();
    const u = s.player.units.find((x) => Object.values(s.player.formation.cells).includes(x.id))!;
    u.cohesion = 90;
    u.traditions = [
      tradition("heroHunter"),
      tradition("underWalls"),
      tradition("oldFlag"),
      tradition("grudge", "arden"),
      tradition("grudge", FOE),
    ];
    const view = deployView(atSiege(s), content)!;
    const card = view.pool.find((x) => x.id === u.id)!;
    expect(card.traditions).toEqual(["underWalls", "grudge"]);
    expect(view.pool.filter((x) => x.traditions !== undefined)).toHaveLength(1);
    // 카드에 보인 것이 곧 전투에 실린 값이다.
    const plain = structuredClone(s);
    delete plain.player.units.find((x) => x.id === u.id)!.traditions;
    const bonus = (state: GameState) =>
      startExpeditionBattle(state, content).input.b.units.find((x) => x.id === u.id)!.rankBonus ??
      0;
    expect(bonus(s) - bonus(plain)).toBe(k.underWalls.morale + k.grudge.morale);
  });

  it("첫 공성에서 열한 부대가 얻어도 전통마다 한 줄이고, 미리 보인 것이 반영된 것과 같다", () => {
    const s = atSiege(game());
    const before = structuredClone(s);
    const lines = earnedLines(s, siegeWon(s), content);
    expect(s).toEqual(before);
    const walls = lines.find((x) => x.name === "「성벽 아래」")!;
    expect(walls.units).toMatch(/외 10부대$/);
    expect(new Set(lines.map((x) => x.name)).size).toBe(lines.length);
    const done = settleBattle(s, siegeWon(s), content);
    if (!done.ok) throw new Error(done.error);
    const added = done.state.chronicle.events.slice(s.chronicle.events.length);
    expect(
      traditionsToCome(s, siegeWon(s), content)
        .map((x) => x.event.id)
        .sort(),
    ).toEqual(
      added
        .filter((e) => e.kind === "tradition" || e.kind === "firstWin")
        .map((e) => e.id)
        .sort(),
    );
  });

  it("떠난 부대의 역사에도 얻은 전통이 남는다", () => {
    const s = game();
    const u = s.player.units[0]!;
    chronicle(s, "tradition", { tradition: "unbroken", units: [u], place: FOE });
    const no = chronicleUnitNo(s.chronicle, u);
    s.player.units.shift();
    expect(html(createElement(UnitHistoryView, { chronicle: s.chronicle, no }))).toContain(
      "「버틴 자들」",
    );
  });
});
