import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { currentGoal } from "@game/guide";
import { declareExpedition, defaultSortie } from "@game/expedition";
import { newGame } from "@game/newGame";
import type { GameState } from "@game/types";
import { dungeonDef } from "@game/territory";
import { ExpeditionScreen } from "@ui/campaign/ExpeditionScreen";
import { KeepScreen } from "@ui/campaign/KeepScreen";
import { HqScreen } from "@ui/campaign/HqScreen";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { atRank } from "@game/levels";
import { goalJump } from "@ui/campaign/goalJump";

/** T151: 할 일로 가는 길이 끊기지 않는다. */

const content = loadContent();

function opened(): GameState {
  const s = newGame(1, content);
  delete s.prologue;
  return s;
}

function withVanguard(): GameState {
  const s = opened();
  s.vanguard = { ...s.vanguard, phase: "waiting" } as NonNullable<GameState["vanguard"]>;
  return s;
}

const jump = (s: GameState) => goalJump(s, currentGoal(s, content), content);

beforeEach(() => {
  useCampaignStore.setState({ screen: "keep", selected: null, jumped: false, hqPart: null });
});

describe("목표 줄을 누르면 갈 곳", () => {
  it("잔불은 아직 치르지 않은 변방 던전을 고른 지도로 간다", () => {
    const s = opened();
    const to = jump(s);
    if (to?.screen !== "map" || to.select === undefined) throw new Error("지도의 던전이 아니다");
    expect(dungeonDef(to.select, content)?.kind).toBe("frontier");
    useCampaignStore.getState().follow(to);
    expect(useCampaignStore.getState()).toMatchObject({
      screen: "map",
      selected: to.select,
      jumped: true,
    });
  });

  it("이번 계절 보상을 받은 던전은 권하지 않는다. 다 받았으면 본부로 간다 (T168)", () => {
    const s = opened();
    const pick = () => {
      const to = jump(s);
      return to?.screen === "map" ? to.select : undefined;
    };
    const first = pick()!;
    s.dungeons[first]!.lastRewardAt = { ...s.clock };
    const second = pick()!;
    expect(second).not.toBe(first);
    expect(dungeonDef(second, content)?.kind).toBe("frontier");
    s.dungeons[second]!.lastRewardAt = { ...s.clock };
    expect(currentGoal(s, content).key).toBe("goal.emberRest");
    expect(jump(s)).toEqual({ screen: "hq", part: "decide" });
    // 다음 계절에는 다시 권한다.
    s.clock.season = 1;
    expect(currentGoal(s, content).key).toBe("goal.ember");
    expect(pick()).toBe(first);
  });

  it("더 나갈 수 없으면 나가 있는 원정으로 간다", () => {
    const to = jump(opened());
    const id = to?.screen === "map" ? to.select! : "";
    const { units, reserves } = defaultSortie(opened(), content)!;
    const out = declareExpedition(opened(), { kind: "dungeon", id }, units, reserves, content);
    if (!out.ok) throw new Error(out.error);
    expect(jump(out.state)).toEqual({ screen: "expedition" });
  });

  it("반란은 본부의 결정 부분으로 가고, 다른 화면을 거치면 풀린다", () => {
    const to = goalJump(opened(), { key: "goal.rebellion", params: {} }, content);
    expect(to).toEqual({ screen: "hq", part: "decide" });
    useCampaignStore.getState().follow(to!);
    expect(useCampaignStore.getState().hqPart).toBe("decide");
    useCampaignStore.getState().setScreen("hq");
    expect(useCampaignStore.getState().hqPart).toBeNull();
  });

  it("권하는 중견국을 고른 지도로 간다 (T164)", () => {
    expect(jump(atRank(opened(), "demon", content))).toEqual({ screen: "map", select: "meridan" });
  });

  it("다 이룬 뒤에는 갈 곳이 없다", () => {
    expect(goalJump(opened(), { key: "goal.demonDone", params: {} }, content)).toBeUndefined();
  });
});

describe("화면", () => {
  it("빈 원정 화면에 지도로 가는 단추가 있다", () => {
    const html = renderToStaticMarkup(createElement(ExpeditionScreen, { game: opened() }));
    expect(html).toContain(t("ui.exp.toMap"));
  });

  it("거점에서 목표를 누를 수 있고, 안내를 끄면 없다", () => {
    const s = opened();
    expect(renderToStaticMarkup(createElement(KeepScreen, { game: s }))).toContain("goal-button");
    s.guide = { seen: [], off: true };
    expect(renderToStaticMarkup(createElement(KeepScreen, { game: s }))).not.toContain(
      "goal-button",
    );
  });

  it("그림 아래쪽 장소는 메뉴를 위로 편다", () => {
    const html = renderToStaticMarkup(createElement(KeepScreen, { game: opened() }));
    for (const p of content.keep.places) {
      const cls = p.y > 50 ? "keep-place up" : "keep-place";
      expect(html, p.id).toMatch(new RegExp(`class="${cls}"[^>]*data-place="${p.id}"`));
    }
  });

  it("선발대가 와 있으면 본부가 결정 부분을, 아니면 소식을 먼저 연다", () => {
    const on = (s: GameState) =>
      /<button[^>]*aria-pressed="true"[^>]*>([^<]*)</.exec(
        renderToStaticMarkup(createElement(HqScreen, { game: s })),
      )?.[1];
    expect(on(opened())).toBe(t("ui.part.news"));
    expect(on(withVanguard())).toBe(t("ui.part.decide"));
  });
});
