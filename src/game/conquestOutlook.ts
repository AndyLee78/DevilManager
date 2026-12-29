import type { Content } from "@content/schema";
import type { ConquestChoice } from "./conquest";
import { courtshipTerms } from "./courtship";
import { activeGenerals } from "./generals";
import type { GameState } from "./types";

/**
 * 점령 선택의 장기 결과(T66, 개선 기획서 I-06): 왕족 공급과 반란·잔당.
 * 공개된 규칙(계수)과 플레이어의 리포트·가문만 읽는다. 왕국의 실제 명부나 연대는 보지 않는다.
 * 그래서 왕국군의 높은 연대가 더하는 불만처럼 아직 모르는 것은 범위(soonest~latest)로만 적는다.
 */

/** 봄마다 왕족이 하나 태어날 확률과, 속국이 된 뒤 성년 공주에게 구애하는 값. */
export interface RoyalOutlook {
  /** 손에 든 리포트에 적힌 왕족 수. 등급 2 아래면 모른다. */
  seen?: { adults: number; minors: number };
  /** 그 나라 출신의 가문 사람. 멸망하면 상성이 내려간다(compat.ruined). */
  kin: string[];
  /** 멸망만(T143): 남은 성년 왕자가 충성을 맹세할 확률과, 충성이 내려갈 그 나라 출신 왕자 장군. */
  princes?: { sworn: number; kin: string[]; loss: number };
  birthYearly: number;
  court: { seasons: number; gift: number };
}

export interface RevoltOutlook {
  start: number;
  threshold: number;
  /** 주둔을 두지 않을 때 불만이 문턱에 닿는 계절 수. */
  soonest: number;
  latest: number;
}

export interface ConquestOutlook {
  royals: RoyalOutlook;
  /** 속국만. */
  revolt?: RevoltOutlook;
  /** 멸망만: 해마다 잔당이 일어날 확률과, 진압 전까지 남는 수입의 비율. */
  remnant?: { yearly: number; incomeMult: number };
}

export function conquestOutlook(
  state: GameState,
  kingdomId: string,
  choice: ConquestChoice,
  content: Content,
): ConquestOutlook {
  const { conquest, unrest, royals } = content.campaign;
  const snap = state.intel[kingdomId]?.snapshot;
  const asVassal = {
    territories: {
      [kingdomId]: { kingdomId, status: "vassal" as const, since: state.clock, garrison: [] },
    },
  };
  const terms = courtshipTerms(asVassal, kingdomId, content);
  const out: ConquestOutlook = {
    royals: {
      ...(snap !== undefined && snap.level >= 2 && "adultPrincesses" in snap
        ? { seen: { adults: snap.adultPrincesses.length, minors: snap.minorRoyals.length } }
        : {}),
      kin: state.family.filter((m) => m.kingdomId === kingdomId).map((m) => m.profile.name),
      birthYearly: royals.birthChance,
      court: { seasons: terms.need, gift: terms.gift },
    },
  };
  if (choice === "ruin") {
    out.royals.princes = {
      sworn: conquest.generalFate.surrender,
      kin: activeGenerals(state.player.generals)
        .filter((g) => g.origin === "prince" && g.homeland === kingdomId)
        .map((g) => g.name),
      loss: -content.campaign.prince.homeRuined,
    };
    out.remnant = { yearly: unrest.remnantYearly, incomeMult: unrest.remnantIncomeMult };
    return out;
  }
  // 괴뢰 왕조는 기본 불만만 다르다(T149).
  const base = choice === "puppet" ? conquest.puppet.unrest : unrest.base;
  const gap = unrest.rebelThreshold - conquest.vassalStartUnrest;
  const idle = base + unrest.noGarrison;
  out.revolt = {
    start: conquest.vassalStartUnrest,
    threshold: unrest.rebelThreshold,
    soonest: Math.ceil(gap / (idle + unrest.veteranArmy)),
    latest: Math.ceil(gap / idle),
  };
  return out;
}
