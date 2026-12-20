import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { advanceWeek, declareExpedition, defaultSortie } from "@game/expedition";
import { openExpeditions } from "@game/expeditionRoster";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import { advanceToDecision } from "@game/nextDecision";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import type { GameState } from "@game/types";
import { useCampaignStore } from "@ui/campaign/campaignStore";
import { ExpeditionScreen, TripNotice } from "@ui/campaign/ExpeditionScreen";

/** T62(개선 기획서 I-02): 다음 결정까지. 한 주씩 손으로 누른 것과 같은 상태여야 한다. */

const content = loadContent();
const WEEKS = content.campaign.season.weeks;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function out(
  seed = 3,
  target: { kind: "kingdom" | "dungeon"; id: string } = { kind: "kingdom", id: "edel" },
  tweak?: (s: GameState) => void,
): GameState {
  const s = atRank(newGame(seed, content), "demon", content);
  delete s.prologue;
  s.tribute = 10_000;
  tweak?.(s);
  const sortie = defaultSortie(s, content)!;
  return must(declareExpedition(s, target, sortie.units, sortie.reserves, content));
}

function weeks(s: GameState, n: number): GameState {
  let r = s;
  for (let i = 0; i < n; i += 1) r = must(advanceWeek(r, "continue", content));
  return r;
}

const scoutAt = (s: GameState, kingdomId: string, arriveWeek: number, detected = false) => {
  s.pendingScouts.push({ kingdomId, kind: "scout", arriveWeek, detected });
};

describe("다음 결정까지", () => {
  it("여러 시드에서 손으로 한 주씩 누른 것과 상태가 완전히 같다", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = out(seed);
      const before = structuredClone(s);
      const trip = advanceToDecision(s, content);
      expect(s).toEqual(before);
      expect(trip.weeks).toBeGreaterThan(1);
      expect(trip.state).toEqual(weeks(s, trip.weeks));
      expect(trip.stop).toEqual({
        reason: "events",
        events: [{ kind: "arrived", targetId: "edel" }],
      });
      expect(trip.state.expeditions[0]!.phase).toBe("battle");
    }
  });

  it("닿은 뒤에 다시 불러도 싸우거나 정찰하거나 회군하지 않는다", () => {
    const arrived = advanceToDecision(out(), content).state;
    const again = advanceToDecision(arrived, content);
    expect(again.state).toBe(arrived);
    expect(again.weeks).toBe(0);
    expect(again.stop).toEqual({ reason: "waiting", targetId: "edel" });
  });

  it("정찰이 도착한 주에 멈추고, 다시 부르면 옛 리포트로 멈추지 않는다(저장 뒤에도)", () => {
    const s = out();
    scoutAt(s, "bern", s.clock.week, true);
    const trip = advanceToDecision(s, content);
    expect(trip.weeks).toBe(1);
    expect(trip.stop).toEqual({
      reason: "events",
      events: [{ kind: "scout", targetId: "bern", detected: true }],
    });
    const loaded = parseSave(serializeGame(trip.state), content);
    if (!loaded.ok) throw new Error(loaded.error);
    const next = advanceToDecision(loaded.state, content);
    expect(next.weeks).toBeGreaterThan(0);
    expect(next.stop).toEqual({
      reason: "events",
      events: [{ kind: "arrived", targetId: "edel" }],
    });
    expect(next.state).toEqual(weeks(s, 1 + next.weeks));
  });

  it("정찰 도착과 야전 도착이 같은 주면 둘 다 알린다", () => {
    const s = out();
    const n = advanceToDecision(s, content).weeks;
    scoutAt(s, "bern", s.clock.week + n - 1);
    const trip = advanceToDecision(s, content);
    expect(trip.weeks).toBe(n);
    expect(trip.stop).toEqual({
      reason: "events",
      events: [
        { kind: "scout", targetId: "bern", detected: false },
        { kind: "arrived", targetId: "edel" },
      ],
    });
  });

  it("계절을 넘기는 주 앞에서 멈추고, 한 주 진행으로 넘기면 이어 갈 수 있다", () => {
    const s = out(3, undefined, (g) => {
      g.clock.week = WEEKS - 2;
    });
    const trip = advanceToDecision(s, content);
    expect(trip.state.clock.week).toBe(WEEKS - 1);
    expect(trip.stop).toEqual({ reason: "seasonEdge", fronts: 1 });
    expect(advanceToDecision(trip.state, content)).toMatchObject({ weeks: 0, stop: trip.stop });
    const crossed = weeks(trip.state, 1);
    expect(crossed.clock.season).not.toBe(s.clock.season);
    // 안내한 비용이 실제로 치르는 비용이다.
    expect(crossed.decisionsLeft).toBe(content.campaign.season.decisions - 1);
  });

  it("회군도 돌아올 때까지 진행하고, 돌아온 뒤에는 거부 사유를 돌려준다", () => {
    const arrived = advanceToDecision(out(), content).state;
    const trip = advanceToDecision(must(advanceWeek(arrived, "retreat", content)), content);
    expect(trip.stop).toEqual({ reason: "events", events: [{ kind: "home", targetId: "edel" }] });
    expect(openExpeditions(trip.state)).toHaveLength(0);
    const after = advanceToDecision(trip.state, content);
    expect(after.state).toBe(trip.state);
    expect(after.stop).toEqual({ reason: "refused", error: "noExpedition" });
  });

  it("공성을 고를 차례인 원정이 있으면 대신 고르지 않는다", () => {
    const s = advanceToDecision(out(), content).state;
    s.expeditions[0]!.phase = "siege";
    s.expeditions[0]!.weeksLeftInPhase = 1;
    const trip = advanceToDecision(s, content);
    expect(trip.state).toBe(s);
    expect(trip.stop).toEqual({ reason: "waiting", targetId: "edel" });
  });

  it("계절 안의 주 진행은 공개 소식을 만들지 않는다(소식으로 멈출 일이 없다)", () => {
    const s = out();
    expect(advanceToDecision(s, content).state.news).toEqual(s.news);
  });
});

describe("원정 화면", () => {
  beforeEach(() => {
    useCampaignStore.setState({ trip: null, error: null });
  });
  const html = () =>
    renderToStaticMarkup(
      createElement(ExpeditionScreen, { game: useCampaignStore.getState().game! }),
    );

  it("연달아 눌러도 닿은 뒤로는 주가 흐르지 않고, 판이 바뀌면 옛 알림이 사라진다", () => {
    useCampaignStore.setState({ game: out() });
    const store = useCampaignStore.getState();
    store.advanceToDecision();
    const once = useCampaignStore.getState().game!;
    expect(useCampaignStore.getState().trip!.stop.reason).toBe("events");
    store.advanceToDecision();
    store.advanceToDecision();
    expect(useCampaignStore.getState().game).toBe(once);
    store.advance("retreat", "edel");
    const { game, trip } = useCampaignStore.getState();
    expect(trip!.state).not.toBe(game);
  });

  it("계절 경계 안내와 한 주 진행이 함께 보인다", () => {
    useCampaignStore.setState({
      game: out(3, undefined, (g) => {
        g.clock.week = WEEKS - 1;
      }),
    });
    useCampaignStore.getState().advanceToDecision();
    const page = html();
    const { game, trip } = useCampaignStore.getState();
    const notice = (g: GameState) =>
      renderToStaticMarkup(createElement(TripNotice, { trip, game: g }));
    expect(notice(game!)).toContain(t("ui.trip.seasonEdge", { n: 1 }));
    expect(notice(structuredClone(game!))).toBe("");
    expect(page).toContain(t("ui.exp.toDecision"));
    expect(page).toContain(t("ui.exp.continue"));
  });
});
