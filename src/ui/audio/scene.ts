import type { BgmId, JingleId, SoundId } from "@content/audio";
import { rewardBetween } from "@game/gains";
import type { GameState } from "@game/types";
import type { BackdropId } from "@render/art/backdrop";
import type { CampaignScreen } from "@ui/campaign/campaignStore";

/** 화면과 상태를 소리로 바꾸는 표(6단계 T86, 소리 지침 2절). 모두 순수 함수다. */

/** 캠페인 화면의 배경 곡. 전투는 싸우는 곳으로 따로 정한다. */
const SCREEN_BGM: Record<Exclude<CampaignScreen, "battle">, BgmId> = {
  prologue: "bgm.title",
  ending: "bgm.title",
  keep: "bgm.hq",
  hq: "bgm.hq",
  barracks: "bgm.hq",
  roster: "bgm.hq",
  staff: "bgm.hq",
  market: "bgm.hq",
  dev: "bgm.hq",
  map: "bgm.world",
  report: "bgm.world",
  territory: "bgm.world",
  chronicle: "bgm.world",
  expedition: "bgm.world",
  deploy: "bgm.deploy",
  family: "bgm.family",
  council: "bgm.council",
};

export type AudioScene =
  | { kind: "title" }
  | { kind: "deploy" }
  | { kind: "battle"; place: BackdropId; finished: boolean }
  | { kind: "campaign"; screen: Exclude<CampaignScreen, "battle"> };

/** 장면의 배경 곡. 전투가 끝나면 곡을 거두어 승패 징글만 남긴다. */
export function bgmFor(scene: AudioScene): BgmId | null {
  switch (scene.kind) {
    case "title":
      return "bgm.title";
    case "deploy":
      return "bgm.deploy";
    case "battle":
      return scene.finished
        ? null
        : `bgm.battle.${scene.place === "defense" ? "siege" : scene.place}`;
    case "campaign":
      return SCREEN_BGM[scene.screen];
  }
}

export type HeardGame = Pick<
  GameState,
  | "seed"
  | "clock"
  | "decisionsLeft"
  | "pendingScouts"
  | "coalition"
  | "heroRaid"
  | "intel"
  | "news"
  | "children"
  | "lord"
  | "log"
  | "player"
>;

/** 새로 온 일 가운데 가장 큰 것 하나의 징글. 겹치면 알아들을 수 없다. */
function jingleFor(prev: HeardGame, next: HeardGame, newSeason: boolean): JingleId | null {
  if (prev.lord.rank !== next.lord.rank) return "jingle.rankUp";
  const children = new Set((prev.children ?? []).map((c) => c.id));
  const generals = new Set(prev.player.generals.map((g) => g.id));
  if (next.player.generals.some((g) => children.has(g.id) && !generals.has(g.id))) {
    return "jingle.comingOfAge";
  }
  if ((next.children ?? []).some((c) => !children.has(c.id))) return "jingle.birth";
  return newSeason ? "jingle.season" : null;
}

/** 캠페인 상태가 바뀔 때 울릴 소리. 다른 판으로 바뀌었으면(새 게임, 불러오기) 아무것도 울리지 않는다. */
export function campaignSounds(prev: HeardGame | null, next: HeardGame | null): SoundId[] {
  if (prev === null || next === null || prev.seed !== next.seed) return [];
  const out: SoundId[] = [];
  const from = prev.clock;
  const to = next.clock;
  const newSeason = from.year !== to.year || from.season !== to.season;
  if (newSeason) out.push("sfx.coin");
  else {
    if (next.decisionsLeft < prev.decisionsLeft) out.push("sfx.decision");
    if (to.week !== from.week) out.push("sfx.march");
    // 싸워 얻은 공물(T158).
    if (rewardBetween(prev.log, next.log) > 0) out.push("sfx.coin");
  }
  if (next.pendingScouts.length > prev.pendingScouts.length) out.push("sfx.scout.depart");
  const shot = next.coalition?.report;
  const seen = next.heroRaid?.report;
  if (
    Object.entries(next.intel).some(([id, r]) => prev.intel[id] !== r) ||
    (shot !== undefined && shot !== prev.coalition?.report) ||
    (seen !== undefined && seen !== prev.heroRaid?.report)
  ) {
    out.push("sfx.report.arrive");
  }
  // 공방(T129): 벼리기 시작과 끝. 끝나는 때는 계절이 바뀔 때뿐이다.
  const was = prev.player.workshop?.forging;
  const is = next.player.workshop?.forging;
  if (was === undefined && is !== undefined) out.push("sfx.forge.start");
  if (was !== undefined && is === undefined) out.push("sfx.forge.done");
  const known = new Set(prev.news.map((n) => n.id));
  if (next.news.some((n) => !known.has(n.id))) out.push("sfx.news");
  const jingle = jingleFor(prev, next, newSeason);
  if (jingle !== null) out.push(jingle);
  return out;
}
