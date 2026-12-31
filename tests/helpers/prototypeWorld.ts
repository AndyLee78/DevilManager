import type { Content } from "@content/schema";

/**
 * 3단계 프로토타입 지도(기획서 10.3절: 본거지, 약소국 3개, 변방 던전 2개, 보급로 던전 1개)만 남긴 콘텐츠.
 * 5단계 T50이 지도를 12국으로 넓혔다. 그 전 코드로 만든 기록(골든 세이브)과 비교하는 테스트는 같은 세계로
 * 돌려야 하므로 이 콘텐츠를 쓴다. 최종전 등급(T107)은 그 코드에 없었고 왕국이 셋뿐이면 일찍 걸리므로 꺼 둔다. 이 콘텐츠로 올린 세이브에는 새 왕국이 붙지 않는다.
 */
const KINGDOMS = new Set(["edel", "bern", "kron"]);
const DUNGEONS = new Set(["ruinedWatch", "jackalDen", "kronCanal"]);

export function prototypeContent(content: Content): Content {
  const keep = new Set(["home", ...KINGDOMS, ...DUNGEONS]);
  return {
    ...content,
    campaign: {
      ...content.campaign,
      levels: { ...content.campaign.levels, finaleRank: "ember" },
    },
    kingdoms: content.kingdoms.filter((k) => KINGDOMS.has(k.id)),
    dungeons: content.dungeons.filter((d) => DUNGEONS.has(d.id)),
    map: {
      nodes: content.map.nodes.filter((n) => keep.has(n.id)),
      edges: content.map.edges.filter((e) => keep.has(e.a) && keep.has(e.b)),
    },
  };
}

/**
 * 왕국의 배치 평가(Q-037, 플레이어의 지난 배치 모양에 맞서 편성을 고른다)를 끈 콘텐츠.
 * 평가가 생기기 전 코드로 만든 기록(골든 세이브)과 비교하는 테스트가 쓴다.
 */
export function noKingdomEval(content: Content): Content {
  return {
    ...content,
    campaign: {
      ...content.campaign,
      kingdomAi: { ...content.campaign.kingdomAi, evalChance: 0 },
    },
  };
}

/** 약소국의 훈련 시설이 1곳이던 때(T156, Q-109 전)의 콘텐츠. 그때 만든 기록(골든 세이브)과 비교할 때 쓴다. */
export function slowMinors(content: Content): Content {
  const { kingdomAi } = content.campaign;
  return {
    ...content,
    campaign: {
      ...content.campaign,
      kingdomAi: { ...kingdomAi, facilities: { ...kingdomAi.facilities, minor: 1 } },
    },
  };
}

/** 본거지와 메리단을 잇는 길이 없던 때(T164, Q-111 전)의 콘텐츠. 그때 만든 기록(골든 세이브)과 비교할 때 쓴다. */
export function noMeridanRoad(content: Content): Content {
  const edges = content.map.edges.filter((e) => !(e.a === "home" && e.b === "meridan"));
  return { ...content, map: { ...content.map, edges } };
}

/** 전투 기록에서 배치 모양(Q-037)을 뺀다. 그 칸이 없던 코드의 기록과 비교할 때 쓴다. */
export function withoutShapes<T extends { shape?: unknown }>(history: readonly T[]): T[] {
  return history.map((b) => {
    const c = { ...b };
    delete c.shape;
    return c;
  });
}
