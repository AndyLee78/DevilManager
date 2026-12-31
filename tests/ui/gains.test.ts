import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { gainsBetween, levelUpBetween } from "@game/gains";
import { levelForXp, xpForLevel, xpToNext } from "@game/levels";
import { newGame } from "@game/newGame";
import { endSeason } from "@game/season";
import type { GameState, LedgerKind } from "@game/types";
import { campaignSounds } from "@ui/audio/scene";
import { GainsPanel, LevelUpNote } from "@ui/campaign/Gains";
import { useCampaignStore } from "@ui/campaign/campaignStore";

/** T158: 보상과 레벨업이 조용히 지나가지 않는다. */

const content = loadContent();
const ranks = content.campaign.levels.ranks;

function opened(): GameState {
  const s = newGame(1, content);
  delete s.prologue;
  return s;
}

/** 싸움이 남긴 것과 같은 모양으로 바꾼다. */
function rewarded(s: GameState, xp: number, ledger: [LedgerKind, number][] = []): GameState {
  const next = structuredClone(s);
  next.lord.xp += xp;
  for (const [kind, amount] of ledger) {
    next.log.push({ when: { ...next.clock }, kind, amount });
    next.tribute += amount;
  }
  return next;
}

describe("방금 얻은 것", () => {
  it("전리품과 경험을 세고, 같은 때 나간 유지비와 광고의 덤은 세지 않는다", () => {
    const s = opened();
    const next = rewarded(s, 10, [
      ["reward.dungeon", 60],
      ["expedition.upkeep", -5],
      ["bonus.spoils", 30],
      ["conquest.loot", 7],
    ]);
    next.player.units[0]!.cohesion += 3;
    expect(gainsBetween(s, next, content)).toMatchObject({ tribute: 67, xp: 10, bonded: 1 });
  });

  it("얻은 것이 없거나 계절이 넘어갔으면 아무것도 없다", () => {
    const s = opened();
    expect(gainsBetween(s, rewarded(s, 0, [["expedition.upkeep", -5]]), content)).toBeUndefined();
    const later = rewarded(s, 50);
    later.clock.season = 1;
    expect(gainsBetween(s, later, content)).toBeUndefined();
  });

  it("알린 레벨과 등급은 계절 끝에 실제로 오르는 것과 같다", () => {
    const s = opened();
    const fiend = ranks[1]!;
    const small = rewarded(s, xpToNext(1, content));
    const big = rewarded(s, xpForLevel(fiend.level, content));
    for (const next of [small, big]) {
      const g = gainsBetween(s, next, content)!;
      const after = endSeason(next, content);
      expect(g.level).toBe(after.lord.level);
      expect(g.rank ?? s.lord.rank).toBe(after.lord.rank);
    }
    expect(gainsBetween(s, big, content)!.rank).toBe(fiend.id);
    expect(gainsBetween(s, rewarded(s, 1), content)!.level).toBeUndefined();
  });

  it("칸에는 있는 것만 적는다", () => {
    const s = opened();
    const html = (next: GameState) =>
      renderToStaticMarkup(createElement(GainsPanel, { gains: gainsBetween(s, next, content)! }));
    const money = html(rewarded(s, 0, [["reward.kingdom", 40]]));
    expect(money).toContain(t("ui.gains.tribute", { n: 40 }));
    expect(money).not.toContain("gains-bar");
    const xp = html(rewarded(s, xpToNext(1, content)));
    expect(xp).toContain("gains-bar");
    expect(xp).toContain(t("ui.gains.level", { n: 2 }));
  });
});

describe("레벨업", () => {
  it("등급이 그대로일 때만 알리고, 다음 등급까지 남은 레벨을 적는다", () => {
    const s = opened();
    const up = rewarded(s, xpToNext(1, content));
    up.lord.level = levelForXp(up.lord.xp, content);
    const got = levelUpBetween(s, up, content)!;
    expect(got).toEqual({
      from: 1,
      to: 2,
      next: { rank: ranks[1]!.id, left: ranks[1]!.level - 2 },
    });
    expect(renderToStaticMarkup(createElement(LevelUpNote, { up: got }))).toContain(
      t("ui.levelup.next", { rank: t(`rank.${ranks[1]!.id}`), n: ranks[1]!.level - 2 }),
    );
    expect(
      levelUpBetween(s, { ...up, lord: { ...up.lord, rank: "fiend" } }, content),
    ).toBeUndefined();
    expect(levelUpBetween(s, s, content)).toBeUndefined();
  });

  it("마지막 등급에서는 다음 등급을 적지 않는다", () => {
    const s = opened();
    const last = ranks.at(-1)!;
    s.lord = { ...s.lord, rank: last.id, level: last.level };
    const up = { ...s, lord: { ...s.lord, level: last.level + 1 } };
    expect(levelUpBetween(s, up, content)).toEqual({ from: last.level, to: last.level + 1 });
  });
});

describe("스토어와 소리", () => {
  const store = () => useCampaignStore.getState();
  beforeEach(() => {
    store().replaceGame(opened());
  });

  it("계절을 넘겨 레벨이 오르면 알림이 남고, 불러오면 사라진다", () => {
    const s = rewarded(opened(), xpToNext(1, content));
    store().replaceGame(s);
    store().endSeason();
    expect(store().levelUp).toMatchObject({ from: 1, to: 2 });
    expect(store().gains).toBeNull();
    // 계절을 끝내면 화면은 본부로 옮긴다. 그래도 알림은 남는다.
    store().setScreen("hq");
    expect(store().levelUp).not.toBeNull();
    store().replaceGame(opened());
    expect(store().levelUp).toBeNull();
  });

  it("싸워 얻은 공물에는 동전 소리가 난다", () => {
    const s = opened();
    expect(campaignSounds(s, rewarded(s, 10, [["reward.dungeon", 60]]))).toContain("sfx.coin");
    expect(campaignSounds(s, rewarded(s, 10))).not.toContain("sfx.coin");
  });
});
