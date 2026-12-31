import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { finishBattle } from "@engine/battle/simulate";
import {
  advanceWeek,
  declareExpedition,
  defaultSortie,
  resolveExpeditionBattle,
  startExpeditionBattle,
} from "@game/expedition";
import { generalSlots } from "@game/levels";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import type { GameState } from "@game/types";
import { unitNeeds } from "@game/unitNeeds";
import { useBattleStore } from "@ui/battle/battleStore";
import { BarracksScreen } from "@ui/campaign/BarracksScreen";
import { placeName } from "@ui/campaign/format";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { ExpeditionScreen } from "@ui/campaign/ExpeditionScreen";

/** T152: 중반에 되풀이되는 누르기를 줄인 지름길. 규칙과 결과는 하나씩 누를 때와 같다. */

const content = loadContent();
const store = () => useCampaignStore.getState();

function must<T>(r: { ok: true; state: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** 악마 등급이고 부대가 아주 센 판. 이웃 왕국에 선포할 수 있다. */
function strong(): GameState {
  const s = autoPrologue(newGame(3, content), content, 20);
  s.lord.level = 18;
  s.lord.rank = "demon";
  s.tribute = 500;
  for (const u of s.player.units) {
    for (const k of Object.keys(u.stats) as (keyof typeof u.stats)[]) u.stats[k] = 95;
    u.cohesion = 100;
  }
  return s;
}

function target(s: GameState): string {
  const sortie = defaultSortie(s, content)!;
  const found = content.kingdoms.find(
    (k) =>
      declareExpedition(s, { kind: "kingdom", id: k.id }, sortie.units, sortie.reserves, content)
        .ok,
  );
  if (found === undefined) throw new Error("선포할 왕국이 없다");
  return found.id;
}

beforeEach(() => {
  useBattleStore.getState().reset();
  useCampaignStore.setState({ screen: "keep", error: null, barracksPart: "units" });
});

describe("원정의 지름길", () => {
  it("「선포하고 바로 떠난다」는 선포한 뒤 다음 결정까지 간 것과 같다", () => {
    const s = strong();
    const id = target(s);
    store().replaceGame(s);
    store().declare("kingdom", id);
    store().advanceToDecision();
    const slow = store().game;
    store().replaceGame(s);
    expect(store().declare("kingdom", id, true)).toBe(true);
    expect(store().game).toEqual(slow);
    expect(store().screen).toBe("expedition");
  });

  it("「지금 편성으로 바로 싸운다」는 배치를 고치지 않고 시작한 전투와 같다", () => {
    const s = strong();
    store().replaceGame(s);
    store().declare("kingdom", target(s), true);
    while (store().game!.expeditions[0]!.phase !== "battle") store().advance("continue");
    const at = store().game!;
    const plain = finishBattle(startExpeditionBattle(at, content));
    store().fightAsIs();
    expect(store().screen).toBe("battle");
    expect(finishBattle(structuredClone(useBattleStore.getState().session!))).toEqual(plain);
  });

  it("야전에 이긴 뒤 바로 공성하면 한 주를 보내고 같은 편성으로 싸운다", () => {
    const s = strong();
    const id = target(s);
    store().replaceGame(s);
    store().declare("kingdom", id, true);
    while (store().game!.expeditions[0]!.phase !== "battle") store().advance("continue");
    const won = must(
      resolveExpeditionBattle(
        store().game!,
        // 승패는 이 테스트의 관심이 아니라 이긴 것으로 둔다.
        { ...finishBattle(startExpeditionBattle(store().game!, content)), winner: "a" },
        content,
      ),
    );
    expect(won.expeditions[0]!.phase).toBe("siege");
    const ready = must(advanceWeek(won, "continue", content, id));

    store().replaceGame(won);
    store().assault(id, false);
    expect(store().game).toEqual(ready);
    expect(store().screen).toBe("deploy");

    store().replaceGame(won);
    store().assault(id, true);
    expect(store().screen).toBe("battle");
  });
});

describe("성의 항복 (T156)", () => {
  function broken() {
    const s = strong();
    const id = target(s);
    store().replaceGame(s);
    store().declare("kingdom", id, true);
    while (store().game!.expeditions[0]!.phase !== "battle") store().advance("continue");
    const at = store().game!;
    const ids = at.kingdoms[id]!.units.map((u) => u.id);
    const result = finishBattle(startExpeditionBattle(at, content));
    const won = must(
      resolveExpeditionBattle(
        at,
        { ...result, winner: "a", outUnits: { a: [], b: ids.slice(4) } },
        content,
      ),
    );
    store().replaceGame(won);
    return { id, won };
  }

  it("단추 하나로 한 주를 보내고 점령 선택까지 간다", () => {
    const { id, won } = broken();
    const html = renderToStaticMarkup(createElement(ExpeditionScreen, { game: won }));
    expect(html).toContain(t("ui.exp.takeSurrender"));
    expect(html).toContain(t("ui.exp.surrender", { n: 4 }));
    expect(html).not.toContain(t("ui.exp.siegeNow"));
    store().acceptSurrender(id);
    expect(store().game!.expeditions[0]!.phase).toBe("conquest");
    expect(store().screen).toBe("expedition");
  });
});

describe("병영", () => {
  it("장군 슬롯이 다 찼으면 맡길 장군이 있다고 알리지 않는다", () => {
    const s = strong();
    const slots = generalSlots(s, content);
    const g = s.player.generals[0]!;
    while (s.player.generals.length <= slots) {
      s.player.generals.push({ ...structuredClone(g), id: `extra-${s.player.generals.length}` });
    }
    s.player.units.forEach((u, i) => {
      if (i < slots) u.generalId = s.player.generals[i]!.id;
      else delete u.generalId;
    });
    expect(unitNeeds(s, content).freeGenerals).toBe(0);
    expect(unitNeeds(s, content).noGeneral.size).toBe(0);
    delete s.player.units[0]!.generalId;
    expect(unitNeeds(s, content).freeGenerals).toBe(1);
  });

  it("주둔 중인 부대와 그 왕국을 목록에 적고, 보던 「시설과 창설」을 다시 연다", () => {
    const s = strong();
    const id = content.kingdoms[0]!.id;
    s.territories[id] = {
      kingdomId: id,
      status: "vassal",
      since: { ...s.clock },
      garrison: [s.player.units[0]!.id],
      unrest: 10,
      tax: 0.5,
    };
    useCampaignStore.setState({ barracksPart: "build" });
    const html = renderToStaticMarkup(createElement(BarracksScreen, { game: s }));
    expect(html).toContain(t("ui.barracks.garrison", { kingdom: placeName(id) }));
    expect(html).toMatch(new RegExp(`aria-pressed="true"[^>]*>${t("ui.part.build")}<`));
  });
});
