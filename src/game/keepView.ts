import type { Content } from "@content/schema";
import { openExpeditions } from "./expeditionRoster";
import { manorLevel, manorMax, tutorCount } from "./family";
import type { ConstructionKind, GameState, Season } from "./types";

/**
 * 거점 그림(6단계 K2)에 필요한 것만 모은 값. 그림은 이것만 보고 그린다(화면이 규칙을 다시 계산하지 않게).
 * 모든 칸은 데이터의 끝값으로 자른다. 같은 값이면 같은 그림이다.
 */
export interface KeepView {
  season: Season;
  /** 성벽 단계: 성벽 수치 ÷ wallStep. 0..wallMax/wallStep. */
  wall: number;
  /** 훈련 시설 수. 0..trainingMax. */
  training: number;
  /** 병영 등급. 1..barracksCapacity 길이. */
  barracks: number;
  /** 저택 등급. 1..manorMax. */
  manor: number;
  /** 가정교사 시설 수. 0..tutorMax. */
  tutors: number;
  /** 공방(T129)이 섰는가. */
  workshop: boolean;
  /** 지금 공사 중인 시설. 그 자리에 비계가 선다. */
  building: ConstructionKind | null;
  /** 끝나지 않은 원정이 있다. 성문 깃발이 내려간다. */
  away: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.floor(v)));
}

export function keepView(state: GameState, content: Content): KeepView {
  const f = content.campaign.facilities;
  const pf = state.player.facilities;
  return {
    season: state.clock.season,
    wall: clamp(pf.wall / f.wallStep, 0, f.wallMax / f.wallStep),
    training: clamp(pf.training, 0, f.trainingMax),
    barracks: clamp(pf.barracks, 1, f.barracksCapacity.length),
    manor: clamp(manorLevel(state), 1, manorMax(content)),
    tutors: clamp(tutorCount(state), 0, content.campaign.manor.tutorMax),
    workshop: state.player.workshop !== undefined,
    building: state.construction?.kind ?? null,
    away: openExpeditions(state).length > 0,
  };
}
