import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { nameText, t } from "@content/text";
import { createRng } from "@engine/rng";
import { breakAlliance } from "@game/alliance";
import { rollMarket } from "@game/market";
import { applyDecision } from "@game/season";
import type { GameState } from "@game/types";
import { AlliancePanel } from "@ui/campaign/AlliancePanel";
import { CourtshipPanel } from "@ui/campaign/FamilyPanels";
import { HqScreen } from "@ui/campaign/HqScreen";
import { MapScreen } from "@ui/campaign/MapScreen";
import { MarketScreen } from "@ui/campaign/MarketScreen";
import { allianceReady } from "../helpers/alliance";

/** 외교 혼인의 화면(T148): 리포트, 지도, 본부, 시장. */

const content = loadContent();
const panel = (game: GameState, kingdomId: string) =>
  renderToStaticMarkup(createElement(AlliancePanel, { game, kingdomId }));

function allied() {
  const { s, id, envoy, spouse } = allianceReady(content);
  const r = applyDecision(
    s,
    { kind: "alliance", kingdomId: id, generalId: envoy.id, royalId: spouse.id },
    content,
  );
  if (!r.ok) throw new Error(r.error);
  return { s: r.state, id, envoy, spouse };
}

describe("외교 혼인의 화면", () => {
  it("리포트: 등급 전과 우리 땅에는 칸이 없고, 막히면 까닭을 적는다", () => {
    const { s, id, envoy } = allianceReady(content);
    expect(panel(s, id)).toContain(nameText(envoy.name));
    expect(panel({ ...s, lord: { ...s.lord, rank: "demon" } }, id)).toBe("");
    const mine = structuredClone(s);
    mine.territories[id] = { kingdomId: id, status: "ruined", since: s.clock, garrison: [] };
    expect(panel(mine, id)).toBe("");
    const feared = { ...s, lord: { ...s.lord, threat: 65 } };
    expect(panel(feared, id)).toContain(
      t("error.allianceThreat", { n: content.campaign.alliance.threatBelow, now: 65 }),
    );
    const nobody = structuredClone(s);
    nobody.player.generals = nobody.player.generals.filter((g) => g.id !== envoy.id);
    expect(panel(nobody, id)).toContain(t("ui.alliance.noEnvoy"));
  });

  it("리포트: 동맹이면 누가 가 있는지와 파기 단추, 다른 나라에는 지금 동맹을 적는다", () => {
    const { s, id, envoy, spouse } = allied();
    const h = panel(s, id);
    expect(h).toContain(
      t("ui.alliance.justWed", {
        name: nameText(envoy.name),
        spouse: nameText(spouse.profile!.name),
      }),
    );
    expect(h).toContain(t("ui.alliance.break"));
    const other = content.kingdoms.find((k) => k.id !== id && k.size !== "major")!.id;
    expect(panel(s, other)).toContain(t("error.allianceBusy", { kingdom: t(`kingdom.${id}`) }));
    // 이미 혼인한 왕족은 구애 목록에서 빠진다.
    const court = renderToStaticMarkup(createElement(CourtshipPanel, { game: s, kingdomId: id }));
    expect(court).not.toContain(nameText(spouse.profile!.name));
  });

  it("지도, 본부, 시장이 동맹국을 알린다", () => {
    const { s } = allied();
    rollMarket(s, content);
    for (const screen of [MapScreen, HqScreen, MarketScreen]) {
      const h = renderToStaticMarkup(createElement(screen, { game: s }));
      expect(h).toContain(t("ui.pill.alliance"));
    }
  });

  it("본부: 볼모로 잡힌 사람을 적는다", () => {
    const { s, envoy } = allied();
    for (let i = 0; i < 50; i += 1) {
      const r = breakAlliance({ ...s, rngState: createRng(i).getState() }, content);
      if (!r.ok || r.state.captives === undefined) continue;
      const h = renderToStaticMarkup(createElement(HqScreen, { game: r.state }));
      expect(h).toContain(t("ui.pill.captive"));
      expect(h).toContain(nameText(envoy.name));
      return;
    }
    throw new Error("never captive");
  });
});
