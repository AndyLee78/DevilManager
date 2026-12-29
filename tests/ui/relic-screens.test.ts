import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { setLocale, t } from "@content/text";
import type { BattleResult, UnitInput } from "@engine/battle/types";
import { deployView } from "@game/deployView";
import { resolveHeroes, startHeroBattle } from "@game/heroes";
import { heroesNotice } from "@game/heroesNotice";
import { assignRelic, takeRelic } from "@game/relics";
import type { GameState } from "@game/types";
import { BarracksScreen } from "@ui/campaign/BarracksScreen";
import { CampaignScreen } from "@ui/campaign/CampaignScreen";
import { HqScreen } from "@ui/campaign/HqScreen";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { relicEffectText, relicShortText } from "@ui/campaign/relic";
import { heroInvading, heroSummer } from "../helpers/heroes";

/** T132: 유물의 화면. */

const content = loadContent();
const store = () => useCampaignStore.getState();
/** 서버 렌더는 스토어의 처음 상태를 읽는다. 지금 상태를 잠깐 얹는다. */
function html(el: ReactNode): string {
  const first = useCampaignStore.getInitialState();
  const saved = { ...first };
  Object.assign(first, store());
  try {
    return renderToStaticMarkup(el);
  } finally {
    Object.assign(first, saved);
  }
}
const barracks = (game: GameState) => html(createElement(BarracksScreen, { game }));

afterEach(() => {
  setLocale("ko");
  useCampaignStore.setState({ game: null, screen: "keep", heroesNotice: null });
});

function owning(...relics: string[]): GameState {
  const s = heroSummer("declared");
  for (const r of relics) takeRelic(s, r);
  return s;
}
function held(s: GameState, relic: string, unit: string): GameState {
  const r = assignRelic(s, relic, unit);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const won = {
  winner: "a",
  reason: "rout",
  endRound: 5,
  outUnits: { a: [], b: [] },
  fielded: { a: ["p-u1"], b: [] },
  stood: { a: ["p-u1"], b: [] },
  reservesUsed: { a: [], b: [] },
  fallenGenerals: [],
} as unknown as BattleResult;

describe("화면의 값", () => {
  it.each(["A", "B"])("%s: 적힌 효과가 전투에 들어간 값과 같다", (relic) => {
    const s = heroInvading(owning(relic));
    const find = (g: GameState): UnitInput =>
      startHeroBattle(g, content).input.a.units.find((u) => u.id === "p-u1")!;
    const before = find(s);
    const after = find(held(s, relic, "p-u1"));
    const morale = (after.rankBonus ?? 0) - (before.rankBonus ?? 0);
    const damage = Math.round(((after.damageMult ?? 1) - (before.damageMult ?? 1)) * 100);
    const n = morale > 0 ? `+${morale}` : `+${damage}%`;
    expect([morale, damage].filter((x) => x !== 0)).toHaveLength(1);
    expect(relicEffectText(relic, content)).toBe(
      t(morale > 0 ? "ui.relic.effect.morale" : "ui.relic.effect.damage", { n }),
    );
    expect(relicShortText(relic, content)).toContain(n);
  });
});

describe("병영", () => {
  it("유물이 하나도 없으면 칸이 없다. 용병에게도 없다", () => {
    expect(barracks(owning())).not.toContain("relic-m");
    const s = owning("A");
    expect(barracks(s)).toContain(t("ui.relic.stored"));
    s.player.units[0]!.mercenary = { kingdomId: "bern", fee: 1, seasons: 2, seasonsLeft: 2 };
    expect(barracks(s)).not.toContain("relic-m");
  });

  it("다른 부대에 있으면 어디에 있는지 적고, 원정 중이면 막는다", () => {
    const s = held(owning("A"), "A", "p-u2");
    const name = s.player.units.find((u) => u.id === "p-u2")!.name;
    expect(barracks(s)).toContain(t("ui.relic.on", { unit: name }));
    s.expeditions = [
      { id: "e1", units: ["p-u2"], reserves: [] },
    ] as unknown as GameState["expeditions"];
    const page = barracks(s);
    expect(page).toContain(t("ui.relic.onAway", { unit: name }));
    // 나가 있는 부대를 골랐을 때는 그 부대의 까닭을 적는다(T133).
    expect(page).not.toContain(t("ui.relic.away"));
    s.expeditions[0]!.units = ["p-u1"];
    expect(barracks(s)).toContain(t("ui.relic.away"));
  });

  it("명령이 붙이고 옮기고 창고에 둔다", () => {
    useCampaignStore.setState({ game: owning("A") });
    const holder = () => store().game!.player.units.find((u) => u.relic === "A")?.id;
    store().assignRelic("A", "p-u1");
    expect(holder()).toBe("p-u1");
    store().assignRelic("A", "p-u2");
    expect(holder()).toBe("p-u2");
    store().assignRelic("A", null);
    expect(holder()).toBeUndefined();
    expect(store().error).toBeNull();
  });
});

describe("본부의 수지", () => {
  it("받은 돈은 받았다고, 쓴 돈은 썼다고 적는다", () => {
    const s = owning();
    const line = (kind: "reward.heroes" | "build.facility", amount: number) => {
      s.log = [{ when: { ...s.clock }, kind, amount }];
      return html(createElement(HqScreen, { game: s }));
    };
    expect(line("reward.heroes", 200)).toContain(t("ui.hq.received"));
    expect(line("reward.heroes", 200)).not.toContain(t("ui.hq.booked"));
    expect(line("build.facility", -100)).toContain(t("ui.hq.booked"));
  });
});

describe("결과 창", () => {
  const after = (s: GameState) => {
    const r = resolveHeroes(heroInvading(s), won, content);
    if (!r.ok) throw new Error(r.error);
    return heroesNotice(heroInvading(s), r.state, content);
  };

  it("처음 격퇴하면 유물의 이름과 효과를 두 언어로 보인다", () => {
    const notice = after(owning())!;
    expect(notice).toMatchObject({ outcome: "won", relic: "A" });
    for (const locale of ["ko", "en"] as const) {
      setLocale(locale);
      useCampaignStore.setState({ game: owning("A"), screen: "hq", heroesNotice: notice });
      const page = html(createElement(CampaignScreen, { onTitle: () => undefined }));
      const dialog = page.slice(page.indexOf('role="dialog"'));
      for (const text of [
        t("relic.A"),
        relicEffectText("A", content),
        t("ui.relic.gained"),
        t("ui.relic.toBarracks"),
      ]) {
        expect(dialog).toContain(text);
      }
      expect(dialog).not.toMatch(/(ui\.)?relic\.[a-zA-Z]/);
    }
  });

  it("이미 있는 유물이면 적지 않는다", () => {
    expect(after(owning("A"))).not.toHaveProperty("relic");
  });
});

it("배치 카드에는 지닌 부대에만 유물이 붙는다", () => {
  const s = held(heroInvading(owning("A", "B")), "B", "p-u1");
  const { pool } = deployView(s, content)!;
  expect(pool.filter((u) => u.relic !== undefined).map((u) => [u.id, u.relic])).toEqual([
    ["p-u1", "B"],
  ]);
});
