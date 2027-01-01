import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { setLocale, t } from "@content/text";
import type { StatBlock } from "@engine/battle/types";
import { deployView } from "@game/deployView";
import { startExpeditionBattle } from "@game/expedition";
import { nextGuide } from "@game/guide";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Expedition, GameState, NewsItem } from "@game/types";
import { unitAbility } from "@game/units";
import { completeForge, forgeGear, gearRows } from "@game/workshop";
import { campaignSounds } from "@ui/audio/scene";
import { BarracksScreen } from "@ui/campaign/BarracksScreen";
import { ExpeditionScreen } from "@ui/campaign/ExpeditionScreen";
import { abilityText } from "@ui/campaign/format";
import { HqScreen } from "@ui/campaign/HqScreen";

/** T129: 공방의 화면. */

const content = loadContent();
const html = (el: ReactNode) => renderToStaticMarkup(el);
const barracks = (s: GameState) => html(createElement(BarracksScreen, { game: s }));
const shopOf = (s: GameState) => {
  const page = barracks(s);
  return page.slice(page.indexOf("barracks-workshop"));
};

afterEach(() => {
  setLocale("ko");
});

function game(rank: "ember" | "demon" | "greatDemon" = "demon"): GameState {
  const s = atRank(newGame(3, content), rank, content);
  delete s.prologue;
  s.tribute = 1000;
  return s;
}
function withShop(rank: "demon" | "greatDemon" = "demon"): GameState {
  const s = game(rank);
  s.player.workshop = { gear: {} };
  return s;
}

/** 본거지 편성으로 공성을 앞둔 원정. */
function atSiege(s: GameState): GameState {
  const f = s.player.formation;
  s.expeditions = [
    {
      id: "e1",
      targetKind: "kingdom",
      targetId: "bern",
      phase: "siege",
      weeksLeftInPhase: 0,
      units: Object.values(f.cells),
      reserves: [...f.reserves],
      formation: structuredClone(f),
      home: true,
      siege: { field: { won: true, reason: "rout" }, playerOut: [], kingdomOut: [] },
    } as unknown as Expedition,
  ];
  return s;
}

describe("공방 칸", () => {
  it("공방이 없으면 짓는 단추 하나와 까닭만 보인다", () => {
    expect(shopOf(game("ember"))).toContain(t("error.workshopRank"));
    const page = shopOf(game());
    expect(page).toContain(t("ui.workshop.build"));
    expect(page).not.toContain("disabled");
    expect(page).not.toContain("gear-row");
    const tired = game();
    tired.decisionsLeft = 0;
    expect(shopOf(tired)).toContain(t("error.noDecisionsLeft"));
  });

  it("병종 넷이 한 줄씩이고, 부대 수와 다음 단의 값이 규칙과 같다", () => {
    const s = withShop();
    const rows = gearRows(s, content);
    expect(rows.map((r) => r.troop)).toEqual(content.troops.map((x) => x.id));
    expect(rows.reduce((n, r) => n + r.units, 0)).toBe(s.player.units.length);
    const page = shopOf(s);
    expect(page.match(/class="gear-row"/g)).toHaveLength(4);
    for (const r of rows) {
      expect(page).toContain(t("ui.workshop.units", { n: r.units }));
      const next = forgeGear(s, r.troop, content);
      expect(next.ok && s.tribute - next.state.tribute).toBe(r.next!.cost);
    }
  });

  it("벼리는 중이면 그 줄에 적고 나머지 단추를 잠근다", () => {
    const r = forgeGear(withShop(), "archer", content);
    if (!r.ok) throw new Error(r.error);
    const page = shopOf(r.state);
    expect(page).toContain(t("ui.workshop.forging"));
    expect(page.match(/disabled=""/g)).toHaveLength(3);
    expect(html(createElement(HqScreen, { game: r.state }))).toContain(
      t("ui.hq.waitForge", { troop: t("troop.archer") }),
    );
  });

  it("등급이 모자라면 어느 등급부터인지, 끝 단이면 끝이라고 적는다", () => {
    const s = withShop();
    s.player.workshop!.gear = { shield: 1 };
    expect(shopOf(s)).toContain(t("ui.workshop.fromRank", { rank: t("rank.archdemon") }));
    const top = withShop("greatDemon");
    top.player.workshop!.gear = { shield: 3 };
    expect(shopOf(top)).toContain(t("error.gearMax"));
  });

  it("영어 화면에 한글이 없다", () => {
    const s = withShop();
    s.player.workshop!.gear = { shield: 1 };
    setLocale("en");
    expect(shopOf(s)).not.toMatch(/[가-힣]/);
    expect(shopOf(game())).not.toMatch(/[가-힣]/);
  });
});

describe("부대의 능력", () => {
  const armed = () => {
    const s = atSiege(withShop());
    s.player.workshop!.gear = { shield: 1, priest: 1 };
    return s;
  };

  it("화면의 장비 값이 전투에 들어간 값과 같다", () => {
    const s = armed();
    // 공성에서 우리는 b다. 장군이 맡은 부대도 부대의 값 그대로 들어간다.
    const fought = startExpeditionBattle(s, content).input.b.units;
    const pool = new Map(deployView(s, content)!.pool.map((u) => [u.id, u]));
    expect(fought.length).toBeGreaterThan(0);
    for (const u of fought) {
      const shown = pool.get(u.id)!;
      const real = unitAbility({ troop: u.troop, stats: u.stats as StatBlock }, content);
      expect(shown.ability + (shown.gear ?? 0), u.id).toBeCloseTo(real, 6);
    }
    expect(fought.some((u) => pool.get(u.id)!.gear !== undefined)).toBe(true);
  });

  it("배치, 병영, 원정이 「62 +1」의 같은 모양으로 적는다", () => {
    const s = armed();
    const u = s.player.units.find((x) => x.troop === "shield")!;
    s.player.units = [u, ...s.player.units.filter((x) => x !== u)];
    const text = abilityText(unitAbility(u, content), 1);
    expect(text).toMatch(/^\d+ \+1$/);
    // 말마다 풀이 단추(T159)가 끼므로 글만 견준다.
    expect(barracks(s).replace(/<[^>]+>/g, "")).toContain(
      t("ui.barracks.display", { n: text, c: Math.round(u.cohesion) }),
    );
    expect(html(createElement(ExpeditionScreen, { game: s }))).toContain(`<td>${text}</td>`);
    const d = deployView(s, content)!.pool.find((x) => x.id === u.id)!;
    expect(abilityText(d.ability, d.gear)).toBe(text);
  });

  it("장비가 있어도 적에 관해 보이는 것은 그대로다", () => {
    const plain = atSiege(game());
    const { pool: a, ...foeA } = deployView(plain, content)!;
    const { pool: b, ...foeB } = deployView(armed(), content)!;
    expect(foeB).toEqual(foeA);
    expect(b.map((u) => ({ ...u, gear: undefined }))).toEqual(a);
  });
});

describe("알림", () => {
  it("다 벼리면 소식 한 줄이 두 언어로 나온다", () => {
    const s = withShop();
    s.player.workshop!.forging = { troop: "archer", doneAt: { ...s.clock } };
    s.news = [];
    completeForge(s);
    expect(s.player.workshop).toEqual({ gear: { archer: 1 } });
    const kinds: NewsItem["kind"][] = s.news.map((n) => n.kind);
    expect(kinds).toEqual(["forge"]);
    expect(html(createElement(HqScreen, { game: s }))).toContain(
      "공방에서 새 장비를 다 벼렸다. 궁대 벼린 장비.",
    );
    setLocale("en");
    expect(html(createElement(HqScreen, { game: s }))).toContain("Archers: Tempered gear.");
  });

  it("시작할 때와 끝날 때 소리가 한 번씩 난다", () => {
    const s = withShop();
    const r = forgeGear(s, "archer", content);
    if (!r.ok) throw new Error(r.error);
    expect(campaignSounds(s, r.state)).toEqual(["sfx.forge.start"]);
    expect(campaignSounds(r.state, r.state)).toEqual([]);
    const done = structuredClone(r.state);
    done.clock = { ...done.player.workshop!.forging!.doneAt };
    completeForge(done);
    expect(campaignSounds(r.state, done)).toContain("sfx.forge.done");
  });

  it("처음 지을 수 있을 때 가신이 한 번 알린다", () => {
    const seen = (s: GameState): GameState => ({
      ...s,
      guide: { seen: ["hqFirst", "councilFirst", "demonUp", "rankUp", "debtFirst"], off: false },
    });
    expect(nextGuide(seen(game()), "hq", content)).toBe("workshopFirst");
    expect(nextGuide(seen(game("ember")), "hq", content)).not.toBe("workshopFirst");
    expect(nextGuide(seen(withShop()), "hq", content)).not.toBe("workshopFirst");
    expect(nextGuide(seen(game()), "deploy", content)).not.toBe("workshopFirst");
  });
});
