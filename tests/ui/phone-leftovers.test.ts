import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { createRng } from "@engine/rng";
import { markGuideSeen, nextGuide } from "@game/guide";
import { newGame } from "@game/newGame";
import { generateNews } from "@game/news";
import type { GameState, NewsItem, TacticId } from "@game/types";
import { BattleReviewPanel } from "@ui/battle/BattleReviewPanel";
import { sameNote, type BattleReview, type ReviewNote } from "@ui/battle/battleReview";
import { HqScreen } from "@ui/campaign/HqScreen";
import { guidePlace, useCampaignStore } from "@ui/campaign/campaignStore";

/** T157: 미뤄 둔 휴대폰의 불편. */

const content = loadContent();

/** 첫해 여름: 훈련 안내가 기다린다. */
function summer(): GameState {
  const s = newGame(1, content);
  delete s.prologue;
  s.clock = { ...s.clock, season: 1 };
  return markGuideSeen(s, "hqFirst");
}

describe("안내는 한 화면에서 하나씩", () => {
  beforeEach(() => {
    useCampaignStore.setState({ screen: "keep", guideRest: null });
  });

  it("하나를 읽으면 급하지 않은 다음 안내는 쉰다", () => {
    // 이듬해 봄: 평의회와 훈련 안내가 함께 기다린다.
    const s = summer();
    s.clock = { ...s.clock, year: 2, season: 0 };
    expect(nextGuide(s, "hq", content)).toBe("councilFirst");
    const read = markGuideSeen(s, "councilFirst");
    expect(nextGuide(read, "hq", content)).toBe("trainingPolicy");
    expect(nextGuide(read, "hq", content, true)).toBeUndefined();
  });

  it("쉬는 중에도 미룰 수 없는 안내는 뜬다", () => {
    const s = summer();
    s.tribute = -1000;
    expect(nextGuide(s, "hq", content, true)).toBe("debtFirst");
    expect(nextGuide(s, "deploy", content, true)).toBeDefined();
  });

  it("배치 화면에서는 그 전투와 상관없는 안내가 전장을 덮지 않는다", () => {
    let s = summer();
    s.tribute = -1000;
    const shown: string[] = [];
    for (let id = nextGuide(s, "deploy", content); id !== undefined;) {
      shown.push(id);
      s = markGuideSeen(s, id);
      id = nextGuide(s, "deploy", content);
    }
    expect(shown).toEqual(["deployColumns", "deployOverlap"]);
    expect(nextGuide(s, "hq", content)).toBe("debtFirst");
  });

  it("화면이나 계절이 바뀌면 다시 뜬다", () => {
    const s = summer();
    useCampaignStore.setState({ game: s });
    useCampaignStore.getState().seeGuide("trainingPolicy");
    const rest = useCampaignStore.getState().guideRest;
    expect(rest).toBe(guidePlace("keep", s));
    expect(rest).not.toBe(guidePlace("hq", s));
    expect(rest).not.toBe(guidePlace("keep", { ...s, clock: { ...s.clock, season: 2 } }));
    useCampaignStore.getState().replayGuide();
    expect(useCampaignStore.getState().guideRest).toBeNull();
  });
});

describe("이번 계절 소식", () => {
  const item = (id: string, confirmed: boolean, textKey: string): NewsItem => ({
    id,
    when: { year: 2, season: 0, week: 0 },
    kind: "war",
    textKey,
    params: { kingdom: content.kingdoms[0]!.id },
    confirmed,
    wrong: false,
  });

  it("확인된 일이 소문보다 먼저이고, 봄에는 연간 과제의 판정이 함께 선다", () => {
    const s = summer();
    s.clock = { year: 2, season: 0, week: 0 };
    s.news = [
      item("rumor", false, "news.war.playerLost"),
      item("fact", true, "news.war.independence"),
    ];
    const id = content.campaign.council.annual.tasks[0]!;
    s.council.last = [{ id, done: true }];
    const html = renderToStaticMarkup(createElement(HqScreen, { game: s }));
    const at = (key: string) => html.indexOf(t(key, { kingdom: "" }).trim().slice(-12));
    expect(at("news.war.independence")).toBeGreaterThan(-1);
    expect(at("news.war.independence")).toBeLessThan(at("news.war.playerLost"));
    expect(html).toContain(t("ui.council.last"));
    s.clock = { year: 2, season: 1, week: 0 };
    expect(renderToStaticMarkup(createElement(HqScreen, { game: s }))).not.toContain(
      t("ui.council.last"),
    );
  });

  it("틀린 소문이 멸망한 왕국을 가리키지 않는다", () => {
    const s = summer();
    const ids = content.kingdoms.map((k) => k.id);
    const [fought, alive, ...gone] = ids;
    for (const id of gone) {
      s.territories[id] = {
        kingdomId: id,
        status: "ruined",
        since: s.clock,
        garrison: [],
      } as unknown as GameState["territories"][string];
    }
    s.battleHistory = [
      {
        kingdomId: fought!,
        tactic: Object.keys(content.tactics)[0] as TacticId,
        won: true,
        when: s.clock,
      },
    ];
    let wrong = 0;
    for (let seed = 1; seed <= 200; seed += 1) {
      for (const n of generateNews(s, content, createRng(seed), s.clock)) {
        if (!n.wrong || n.kind !== "war") continue;
        wrong += 1;
        expect(n.params.kingdom).toBe(alive);
      }
    }
    expect(wrong).toBeGreaterThan(0);
  });
});

describe("전투 뒤 확인할 곳", () => {
  const wing: ReviewNote = { kind: "duelWing", wing: "left", lanes: [1, 2], lost: 2, total: 3 };
  const lane: ReviewNote = { kind: "openLane", lane: 3, hits: 4 };
  const review: BattleReview = { wings: [], rounds: [], notes: [wing, lane] };
  // 누르는 말(T170)이 글을 나누므로 태그를 걷고 글만 본다.
  const html = (previous: ReviewNote[]) =>
    renderToStaticMarkup(createElement(BattleReviewPanel, { review, previous })).replace(
      /<[^>]+>/g,
      "",
    );

  it("횟수가 달라도 자리가 같으면 같은 곳이다", () => {
    expect(sameNote(wing, { ...wing, lost: 1 })).toBe(true);
    expect(sameNote(wing, { ...wing, wing: "right" })).toBe(false);
    expect(sameNote(lane, wing)).toBe(false);
  });

  it("앞 전투와 같은 곳은 한 줄로 줄고 새 곳만 풀어 쓴다", () => {
    const full = t("ui.review.note.openLane", { lane: 3, n: 4 });
    const short = t("ui.review.again", {
      places: t("ui.review.again.openLane", { lane: 3 }),
    });
    expect(html([])).toContain(full);
    expect(html([])).not.toContain(short);
    expect(html([{ ...lane, hits: 1 }])).not.toContain(full);
    expect(html([{ ...lane, hits: 1 }])).toContain(short);
  });
});
