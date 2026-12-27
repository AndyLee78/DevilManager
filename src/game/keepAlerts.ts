import type { Content } from "@content/schema";
import { ANNUAL_PICKS } from "./council";
import { coupleTimeReady } from "./coupleTime";
import { eduSlots, inSchoolAge } from "./education";
import { openExpeditions } from "./expeditionRoster";
import { heroesPending, homeBattleError, invasionPending } from "./homeBattle";
import { currentLevel } from "./intel";
import { scoutLimit } from "./levels";
import { marriageBlock } from "./marriage";
import { COALITION_ID } from "./muster";
import { HEROES_ID } from "./heroParty";
import type { GameState } from "./types";
import { unitNeeds } from "./unitNeeds";
import { vanguardPending } from "./vanguard";

/**
 * 거점 장소의 할 일(6단계 K3). 화면은 이것만 읽고 표지 옆에 홍색 표시를 단다.
 * 알림은 결정을 대신하지 않는다. 들어가 볼 곳을 알려 줄 뿐이고, 플레이어가 손쓸 수 있는 것만 넣는다.
 * place는 keep.json의 장소 id다.
 */

export type KeepAlertReason =
  /** 왕좌의 방: 남은 큰 결정이 있다. */
  | "decisions"
  /** 왕좌의 방: 반란을 진압해야 한다. */
  | "rebellion"
  /** 왕좌의 방: 연합군이 와 있어 방어전을 치러야 한다(T115). */
  | "defense"
  /** 망루: 선전포고한 연합군의 배치를 아직 모르고, 정찰을 보낼 수 있다(T115). */
  | "coalition"
  /** 왕좌의 방: 용사가 와 있어 방어전을 치러야 한다(T118). */
  | "heroDefense"
  /** 망루: 다가오는 용사의 칸을 아직 모르고, 정찰을 보낼 수 있다(T118). */
  | "heroes"
  /** 왕좌의 방: 이웃 왕국의 선발대가 와 있다(T75). */
  | "vanguard"
  /** 왕좌의 방: 이번 계절의 새 소식. */
  | "news"
  /** 병영: 장군이 없는 출전 부대가 있고, 맡길 장군도 있다. */
  | "noGeneral"
  /** 병영: 훈련 자리가 남았고, 방침이 없는 부대가 있다. */
  | "idleDrill"
  /** 내궁: 지금 혼인할 수 있는 사람이 있다. */
  | "canMarry"
  /** 내궁: 결정이 남았고, 지금 부부의 시간을 보낼 수 있는 배우자가 있다(2026-12-07 개정). */
  | "coupleTime"
  /** 내궁: 교육 자리가 남았고, 방침이 없는 교육기의 아이가 있다. */
  | "noEducation"
  /** 마계 제단: 봄에 고를 연간 과제가 남았다. */
  | "annualPick"
  /** 성문: 끝나지 않은 원정이 있다. */
  | "expedition"
  /** 망루: 계절이 지나 낡은 리포트가 있다. */
  | "staleReport";

export interface KeepAlert {
  place: string;
  reason: KeepAlertReason;
  /** 해당하는 것의 수(표시용). */
  count: number;
}

/** 봄. 연간 과제는 봄에만 고른다(council.ts와 같은 구조 상수). */
const FIRST_SEASON = 0;

export function keepAlerts(state: GameState, content: Content): KeepAlert[] {
  const out: KeepAlert[] = [];
  const add = (place: string, reason: KeepAlertReason, count: number) => {
    if (count > 0) out.push({ place, reason, count });
  };
  const c = state.clock;

  // 왕좌의 방(본부·영지)
  add("throne", "rebellion", state.rebellions.length);
  add("throne", "defense", invasionPending(state) ? 1 : 0);
  add("throne", "heroDefense", heroesPending(state) ? 1 : 0);
  add("throne", "vanguard", vanguardPending(state) ? 1 : 0);
  add("throne", "decisions", homeBattleError(state) === undefined ? state.decisionsLeft : 0);
  add(
    "throne",
    "news",
    state.news.filter((n) => n.when.year === c.year && n.when.season === c.season).length,
  );

  // 병영(병영·명부)
  const needs = unitNeeds(state, content);
  // 맡길 수 있는 만큼만 센다(장군이 둘이면 빈 부대가 열이어도 2).
  add("barracks", "noGeneral", Math.min(needs.noGeneral.size, needs.freeGenerals));
  add("barracks", "idleDrill", Math.min(needs.idleDrill.size, needs.freeDrills));

  // 내궁(가문)
  add(
    "inner",
    "canMarry",
    state.family.filter((m) => marriageBlock(state, m.id, content) === undefined).length,
  );
  add("inner", "coupleTime", state.decisionsLeft > 0 ? coupleTimeReady(state, content).length : 0);
  const children = state.children ?? [];
  const taught = children.filter((ch) => ch.eduPolicy !== undefined).length;
  const waiting = children.filter(
    (ch) => ch.eduPolicy === undefined && inSchoolAge(ch.age, content),
  ).length;
  add("inner", "noEducation", Math.min(waiting, Math.max(0, eduSlots(state, content) - taught)));

  // 마계 제단(평의회)
  const co = state.council;
  if (c.season === FIRST_SEASON) {
    const left = Math.min(
      ANNUAL_PICKS - co.annual.length,
      co.offer.filter((id) => !co.annual.some((a) => a.id === id)).length,
    );
    add("altar", "annualPick", left);
  }

  // 성문(원정)
  add("gate", "expedition", openExpeditions(state).length);

  // 망루: 배치가 보이는 등급까지 연합군이나 용사를 정찰하지 않았다.
  const canScout = (id: string) =>
    homeBattleError(state) === undefined &&
    currentLevel(state, id) < content.campaign.intel.force.setLevel &&
    state.decisionsLeft > 0 &&
    state.pendingScouts.length < scoutLimit(state, content) &&
    !state.pendingScouts.some((p) => p.kingdomId === id);
  const near = state.coalition?.phase === "declared" && canScout(COALITION_ID);
  add("watchtower", "coalition", near ? 1 : 0);
  const heroes = state.heroRaid?.phase === "declared" && canScout(HEROES_ID);
  add("watchtower", "heroes", heroes ? 1 : 0);

  // 망루(지도·리포트): 계절이 바뀌어 믿을 등급이 내려간 리포트.
  add(
    "watchtower",
    "staleReport",
    Object.values(state.intel).filter((r) => r.level < r.takenLevel).length,
  );

  return out;
}
