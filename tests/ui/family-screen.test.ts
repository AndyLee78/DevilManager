import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { nameText, t } from "@content/text";
import { affinityForecast } from "@game/family";
import { newGame } from "@game/newGame";
import type { Child, FamilyMember, GameState } from "@game/types";
import { FamilyScreen } from "@ui/campaign/FamilyScreen";
import { PortraitZoom } from "@ui/campaign/PortraitZoom";

/** 4단계 T46 완료 기준: 아이 화면에 얼굴 초상과 외모 문구가 없다(작업 지시서 4단계 수위 규칙). */

const content = loadContent();

function child(n: number, age: number): Child {
  const v = 51.234;
  return {
    id: `edel-r9-c${n}`,
    motherId: "edel-r9",
    name: `아이${n}`,
    sex: n % 2 === 0 ? "f" : "m",
    age,
    bornAt: { year: 0, season: 0, week: 0 },
    traits: ["riding"],
    seed: {
      stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
      lead: v,
      neg: v,
    },
    shownRange: Math.max(0, 20 - 1.5 * age),
    ...(age >= 12 ? { aptitude: "B" as const } : {}),
  };
}

function game(): GameState {
  const s = newGame(1, content);
  s.children = [child(1, 0), child(2, 7), child(3, 13), child(4, 17)];
  return s;
}

describe("가문 화면의 아이 (작업 지시서 T46)", () => {
  const html = renderToStaticMarkup(createElement(FamilyScreen, { game: game() }));
  const table = html.slice(html.indexOf("family-children"));

  it("아이마다 이름·나이·가문 문장·교육 기록이 보인다", () => {
    for (const n of [1, 2, 3, 4]) expect(table).toContain(`아이${n}`);
    expect(table.split("family-crest").length - 1).toBe(4);
    expect(table).toContain(t("ui.family.col.edu"));
  });

  it("아이 줄에 초상 그림(img, portrait)이 없다", () => {
    expect(table).not.toContain("<img");
    expect(table).not.toContain("portrait");
  });

  it("시드 정확값이 화면에 없다", () => {
    expect(html).not.toContain("51.234");
    expect(html).not.toContain("51.2");
  });
});

/** 2026-12-07 개정(작업 지시서 M3): 부부 상성과 부부의 시간. 새 게임 군주는 잿불(창성). */
describe("가문 화면의 부부의 시간 (작업 지시서 M3)", () => {
  function spouse(id: string, traits: FamilyMember["profile"]["traits"], grudge = false) {
    const v = 50;
    const m: FamilyMember = {
      id,
      kingdomId: "edel",
      age: 22,
      profile: {
        name: `배우자${id}`,
        traits,
        aura: "finance",
        stats: { hp: v, def: v, thr: v, atk: v, crit: v, mind: v, spd: v, sup: v },
        lead: v,
        neg: v,
      },
      affinity: 70,
      joinedBy: grudge ? "hostage" : "courtship",
      ...(grudge ? { grudge: true } : {}),
      joinedAt: { year: 0, season: 0, week: 0 },
      marriedAt: { year: 0, season: 0, week: 0 },
    };
    return m;
  }

  function withSpouses(...ms: FamilyMember[]): GameState {
    const s = newGame(1, content);
    s.family = ms;
    s.children = [];
    return s;
  }

  const render = (s: GameState) => renderToStaticMarkup(createElement(FamilyScreen, { game: s }));
  const pct = (x: number) => String(Math.round(x * 100));
  const chance = content.campaign.birth.compat.chance;

  it("부부 상성 세 등급과 이유가 보인다", () => {
    const html = render(
      withSpouses(
        spouse("a", ["spear"]),
        spouse("b", ["fortress"]),
        spouse("c", ["fortress"], true),
      ),
    );
    expect(html).toContain(t("ui.family.compat"));
    for (const g of ["high", "mid", "low"] as const)
      expect(html).toContain(t(`ui.family.compat.${g}`));
    expect(html).toContain(t("ui.family.compatReason.shared"));
    expect(html).toContain(t("ui.family.compatReason.grudge"));
    // 등급별 확률이 단추 옆에 보인다.
    for (const g of ["high", "mid", "low"] as const) {
      expect(html).toContain(t("ui.family.coupleTimeNote", { p: pct(chance[g]) }));
    }
  });

  it("배우자·후보 초상은 누르면 크게 보는 단추다", () => {
    const a = spouse("a", ["spear"]);
    a.profile.portraitId = "portrait.demon.0001";
    const b = spouse("b", ["fortress"]);
    delete b.marriedAt;
    b.profile.portraitId = "portrait.demon.0002";
    const html = render(withSpouses(a, b));
    for (const m of [a, b]) {
      expect(html).toContain(t("ui.portrait.open", { name: nameText(m.profile.name) }));
    }
    expect(html.split("portrait-zoom-btn").length - 1).toBe(2);
    // 닫힌 채로 시작한다.
    expect(html).not.toContain("portrait-zoom-veil");
  });

  it("열린 큰 초상은 장막 위에 큰 그림과 이름을 띄운다", () => {
    const html = renderToStaticMarkup(
      createElement(PortraitZoom, {
        id: "portrait.demon.0001",
        label: "시험",
        caption: "시험 · 에델",
        open: true,
      }),
    );
    expect(html).toContain('class="portrait-zoom-veil" role="dialog" aria-modal="true"');
    expect(html).toContain('portraits/portrait.demon.0001.webp" alt="시험"');
    expect(html).toContain("시험 · 에델");
    expect(html).toContain(t("ui.portrait.close"));
  });

  it("초상이 없으면 누를 단추 없이 빈 틀만 그린다", () => {
    const html = renderToStaticMarkup(
      createElement(PortraitZoom, { id: undefined, label: "시험", caption: "", open: true }),
    );
    expect(html).toContain("portrait-empty");
    expect(html).not.toContain("portrait-zoom");
  });

  it("이번 계절 행동은 켜고 끄는 단추다: 선물·공동 행사, 효과와 비용, 계절 끝 친밀 전망", () => {
    const f = content.campaign.family;
    const a = spouse("a", ["spear"]);
    a.policy = { gift: true, event: false };
    const b = spouse("b", ["fortress"]);
    const s = withSpouses(a, b);
    const html = render(s);
    const cards = html.slice(html.indexOf("family-cards"), html.indexOf("family-children"));
    expect(cards).not.toContain('type="checkbox"');
    expect(html.split('class="family-act active" aria-pressed="true"').length - 1).toBe(1);
    expect(html.split('class="family-act" aria-pressed="false"').length - 1).toBe(3);
    expect(html).toContain(t("ui.family.act.giftSub", { n: f.gift.gain, cost: f.gift.cost }));
    expect(html).toContain(t("ui.family.act.eventSub", { n: f.event.gain, cost: f.event.cost }));
    const fc = affinityForecast(s, content);
    expect(html).toContain(t("ui.family.act.forecast", { from: 70, to: fc.a! }));
    expect(html).toContain(t("ui.family.act.forecast", { from: 70, to: fc.b! }));
    expect(html.split(t("ui.family.stay")).length - 1).toBe(1);
    expect(html).not.toContain(t("ui.family.act.eventAway"));
    // 원한이 있으면 단추에 적힌 친밀 상승도 원한 배수만큼 줄어든다.
    s.family[1]!.grudge = true;
    const half = (x: number) => String(Math.round(x * f.grudge.mult * 10) / 10);
    expect(render(s)).toContain(
      t("ui.family.act.giftSub", { n: half(f.gift.gain), cost: f.gift.cost }),
    );
    delete s.family[1]!.grudge;
    s.expeditions = [{} as GameState["expeditions"][number]];
    expect(render(s)).toContain(t("ui.family.act.eventAway"));
    // 잇따라 나가면 방치라고 사람마다 말한다(T183).
    const neglect = t("ui.family.neglect", { n: f.neglectSeasons, drop: -f.neglect });
    expect(render(s)).not.toContain(neglect);
    s.awaySeasons = f.neglectSeasons - 1;
    expect(render(s).split(neglect).length - 1).toBe(2);
  });

  it("단추는 혼인한 배우자에게만 있고, 막히면 이유를 보인다", () => {
    const single = spouse("s", ["fortress"]);
    delete single.marriedAt;
    const s = withSpouses(spouse("a", ["fortress"]), single);
    const html = render(s);
    expect(html.split(t("ui.family.coupleTime")).length - 1).toBe(1);
    s.decisionsLeft = 0;
    expect(render(s)).toContain(t("error.noDecisionsLeft"));
    s.decisionsLeft = 3;
    s.family[0]!.affinity = 10;
    expect(render(s)).toContain(t("error.affinity"));
  });

  it("이번 계절에 보냈으면 대사 한 줄과 결과 한 줄(아이 이름 또는 소식 없음)", () => {
    const s = withSpouses(spouse("a", ["spear"]), spouse("b", ["fortress"]));
    s.children = [child(1, 0)];
    s.children[0]!.motherId = "a";
    s.coupleTime = [{ memberId: "a", childId: s.children[0]!.id }, { memberId: "b" }];
    const html = render(s);
    expect(html.split(t("ui.family.coupleDone")).length - 1).toBe(2);
    // 대사는 계절마다 바뀐다(T152).
    const line = (s.clock.year * 4 + s.clock.season) % 3;
    expect(html).toContain(t(`ui.family.coupleLine.high.${line}`));
    expect(html).toContain(t(`ui.family.coupleLine.mid.${line}`));
    expect(html).toContain(t("ui.family.coupleBorn", { child: "아이1" }));
    expect(html).toContain(t("ui.family.coupleNone"));
    // 보낸 배우자에게는 단추가 없다.
    expect(html).not.toContain(t("ui.family.coupleTime"));
  });
});
