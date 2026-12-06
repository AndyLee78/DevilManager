import type { Content } from "@content/schema";

/**
 * 3단계 프로토타입 지도(기획서 10.3절: 본거지, 약소국 3개, 변방 던전 2개, 보급로 던전 1개)만 남긴 콘텐츠.
 * 5단계 T50이 지도를 12국으로 넓혔다. 그 전 코드로 만든 기록(골든 세이브)과 비교하는 테스트는 같은 세계로
 * 돌려야 하므로 이 콘텐츠를 쓴다. 이 콘텐츠로 올린 세이브에는 새 왕국이 붙지 않는다.
 */
const KINGDOMS = new Set(["edel", "bern", "kron"]);
const DUNGEONS = new Set(["ruinedWatch", "jackalDen", "kronCanal"]);

export function prototypeContent(content: Content): Content {
  const keep = new Set(["home", ...KINGDOMS, ...DUNGEONS]);
  return {
    ...content,
    kingdoms: content.kingdoms.filter((k) => KINGDOMS.has(k.id)),
    dungeons: content.dungeons.filter((d) => DUNGEONS.has(d.id)),
    map: {
      nodes: content.map.nodes.filter((n) => keep.has(n.id)),
      edges: content.map.edges.filter((e) => keep.has(e.a) && keep.has(e.b)),
    },
  };
}
