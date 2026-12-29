import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { nameText, t } from "@content/text";
import { breakAlliance } from "@game/alliance";
import { conquer } from "@game/conquest";
import { applyDecision } from "@game/season";
import type { Expedition, GameState } from "@game/types";
import { AlliancePanel } from "@ui/campaign/AlliancePanel";
import { ConquestCards } from "@ui/campaign/ConquestCards";
import { HqScreen } from "@ui/campaign/HqScreen";
import { MapScreen } from "@ui/campaign/MapScreen";
import { TerritoryScreen } from "@ui/campaign/TerritoryScreen";
import { allianceReady } from "../helpers/alliance";

/** 괴뢰 왕조의 화면(T149): 동맹 칸의 햇수, 점령 선택, 지도, 본부, 영지. */

const content = loadContent();
const { years } = content.campaign.conquest.puppet;

function allied(lived: number) {
  const { s, id, envoy, spouse } = allianceReady(content);
  const r = applyDecision(
    s,
    { kind: "alliance", kingdomId: id, generalId: envoy.id, royalId: spouse.id },
    content,
  );
  if (!r.ok) throw new Error(r.error);
  r.state.clock.year += lived;
  return { s: r.state, id, name: nameText(envoy.name) };
}

function conquered(lived: number) {
  const { s, id, name } = allied(lived);
  const r = breakAlliance(s, content);
  if (!r.ok) throw new Error(r.error);
  const exp: Expedition = {
    targetKind: "kingdom",
    targetId: id,
    units: [],
    reserves: [],
    phase: "conquest",
    weeksLeftInPhase: 0,
    path: ["home", id],
    crossedSeason: false,
    weeksOut: 1,
    formation: { cells: {}, reserves: [] },
    home: false,
  };
  r.state.expeditions = [exp];
  return { s: r.state, id, name, exp };
}

const cards = (game: GameState, exp: Expedition) =>
  renderToStaticMarkup(createElement(ConquestCards, { exp, game }));

describe("괴뢰 왕조의 화면", () => {
  it("동맹 칸은 왕좌를 요구할 수 있는 때를 알리고 단추를 바꾼다", () => {
    const panel = (lived: number) => {
      const { s, id } = allied(lived);
      return renderToStaticMarkup(createElement(AlliancePanel, { game: s, kingdomId: id }));
    };
    expect(panel(1)).toContain(t("ui.alliance.throneWait", { y: years, n: 1 }));
    expect(panel(1)).not.toContain(t("ui.alliance.breakClaim"));
    expect(panel(years)).toContain(t("ui.alliance.breakClaim"));
  });

  it("점령 선택: 요구하는 사람이 있을 때만 셋째 카드가 있고 세 수입이 나란히 보인다", () => {
    const { s, exp, name } = conquered(years);
    const h = cards(s, exp);
    expect(h.split('class="conquest-net"').length - 1).toBe(3);
    // 큰 숫자와 비교표는 늘어나는 몫이다. 합계는 그 아래 줄에 따로 적는다.
    const nets = [...h.matchAll(/<b class="(?:green|red)">([^<]+)<\/b>/g)].map((m) => m[1]);
    const rows = [...h.matchAll(/<\/th><td>([^<]+)<\/td>/g)].map((m) => m[1]);
    expect(nets).toHaveLength(3);
    expect(rows).toEqual(nets);
    expect(h).toContain(t("ui.conquest.king", { name }));
    expect(h).toContain(t("ui.conquest.kingBack", { name }));
    const early = conquered(1);
    const two = cards(early.s, early.exp);
    expect(two.split('class="conquest-net"').length - 1).toBe(2);
    expect(two).not.toContain(t("ui.exp.conquest.puppet"));
  });

  it("본부는 왕좌를 요구하는 사람을, 지도와 영지는 괴뢰 왕조와 왕을 적는다", () => {
    const { s, name } = conquered(years);
    expect(renderToStaticMarkup(createElement(HqScreen, { game: s }))).toContain(
      t("ui.pill.claimant"),
    );
    const r = conquer(s, "puppet", content);
    if (!r.ok) throw new Error(r.error);
    for (const screen of [HqScreen, MapScreen, TerritoryScreen]) {
      const h = renderToStaticMarkup(createElement(screen, { game: r.state }));
      expect(h).toContain(t("territory.puppet"));
    }
    expect(renderToStaticMarkup(createElement(TerritoryScreen, { game: r.state }))).toContain(
      t("ui.terr.king", { name }),
    );
  });
});
