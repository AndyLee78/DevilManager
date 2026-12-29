import type { Content } from "@content/schema";
import { bloodCandidates, bloodOpen, sleepingBlood } from "./bloodline";
import { currentRank, rankAtLeast } from "./levels";
import { lineageDef } from "./lineage";
import { dungeonDef } from "./territory";
import type { GameState, GeneralState, RankId, TraitId } from "./types";

/**
 * 시련 던전(T147, 기획서 14장). 악마부터 해마다 한 번 들어간다. 병사의 각성 판정이 잦고,
 * 대악마부터는 혈통 각성(bloodline.ts)의 문이다.
 */

export function isTrial(dungeonId: string, content: Content): boolean {
  return dungeonDef(dungeonId, content)?.kind === "trial";
}

/** 시련 던전에 들어갈 수 없는 까닭. 선포와 지도가 함께 쓴다. 시련이 아니면 막지 않는다. */
export function trialLock(
  state: GameState,
  dungeonId: string,
  content: Content,
): "trialRankTooLow" | "trialEntered" | undefined {
  if (!isTrial(dungeonId, content)) return undefined;
  if (!rankAtLeast(currentRank(state, content).id, content.campaign.trial.minRank, content)) {
    return "trialRankTooLow";
  }
  // 싸움에 들어간 해를 센다. 이겼든 졌든 그해에는 닫힌다. TODO(Q-100)
  return state.dungeons[dungeonId]?.enteredAt?.year === state.clock.year
    ? "trialEntered"
    : undefined;
}

/** 이 편성으로 시련을 이기면 일어날 수 있는 일. 화면은 이 값만 읽는다. */
export interface TrialOutlook {
  /** 혈통 각성이 열리는 등급과, 지금 열렸는가. */
  bloodRank: RankId;
  bloodOpen: boolean;
  /** 깨어날 수 있는 특성: 군주의 출신과 같다. */
  trait: TraitId;
  /** 후보 한 사람이 깨어날 확률. */
  chance: number;
  /** 병사가 각성하는 판정의 배수. */
  soldierMult: number;
  /** 이 부대들을 이끌고 있어 판정을 받을 장군. */
  ready: GeneralState[];
  /** 자격은 있지만 이 부대들을 이끌지 않거나, 태업해서 빠지는 장군. */
  others: GeneralState[];
}

export function trialOutlook(
  state: GameState,
  unitIds: Iterable<string>,
  content: Content,
): TrialOutlook {
  const { trait } = lineageDef(state.lord.lineage, content);
  const { chance, minRank } = content.campaign.bloodline;
  const ready = bloodCandidates(state, unitIds, content);
  return {
    bloodRank: minRank,
    bloodOpen: bloodOpen(state, content),
    trait,
    chance,
    soldierMult: content.campaign.trial.awakeningMult,
    ready,
    others: sleepingBlood(state.player.generals, trait).filter((g) => !ready.includes(g)),
  };
}
