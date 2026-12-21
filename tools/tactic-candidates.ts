import type { Content } from "@content/schema";
import type { TacticId } from "@game/types";

/**
 * 전술 후보 배치(Q-037). 측정 도구가 함께 쓴다. 게임 데이터(tactics.json)가 아니다.
 */

export type Slot = { cell: string; troop: string };

/** 상성 순환을 이루는 기본 셋. 측정 표의 「기본 셋」은 이것이다(사선 좌·우는 게임 전술이지만 넣지 않는다). */
export const BASE3: readonly TacticId[] = ["bulwark", "wedge", "wings"];
const S = (cells: string, troop: string): Slot[] =>
  cells.split(" ").map((cell) => ({ cell, troop }));

export const LABELS: Record<string, string> = {
  bulwark: "방벽",
  wedge: "쐐기",
  wings: "날개",
  crescent: "초승달",
  column: "종심",
  hammer: "망치",
  spread: "산개",
  wall: "철벽",
  battery: "포대",
  charge: "기병돌격",
  obliqueLeft: "사선좌",
  obliqueRight: "사선우",
  chapel: "성가대",
  pincer: "집게",
};

export const CANDIDATES: Record<string, Slot[]> = {
  crescent: [
    ...S("F3 F4 F5", "shield"),
    ...S("M3 M4 M5", "priest"),
    ...S("B1 B2 B4 B6 B7", "archer"),
  ],
  column: [
    ...S("F2 F3 F4 F5 F6", "shield"),
    ...S("M3 M4 M5", "priest"),
    ...S("B3 B4 B5", "archer"),
  ],
  hammer: [
    ...S("F1 F7 B1 B7", "cavalry"),
    ...S("F3 F4 F5", "shield"),
    ...S("M4", "priest"),
    ...S("B3 B4 B5", "archer"),
  ],
  spread: [
    ...S("F1 F3 F5 F7", "shield"),
    ...S("M2 M4 M6", "priest"),
    ...S("B1 B3 B5 B7", "archer"),
  ],
  wall: [...S("F2 F3 F4 F5 F6", "shield"), ...S("M2 M3 M4 M5 M6", "priest"), ...S("B4", "archer")],
  battery: [
    ...S("F3 F4 F5", "shield"),
    ...S("M4", "priest"),
    ...S("B1 B2 B3 B4 B5 B6 B7", "archer"),
  ],
  charge: [
    ...S("F1 F2 F6 F7 B1 B2 B6 B7", "cavalry"),
    ...S("F4", "shield"),
    ...S("M4", "priest"),
    ...S("B4", "archer"),
  ],
  chapel: [
    ...S("F3 F4 F5", "shield"),
    ...S("M1 M2 M3 M4 M5 M6 M7", "priest"),
    ...S("B4", "archer"),
  ],
  pincer: [
    ...S("F1 F7 B1 B7", "cavalry"),
    ...S("F3 F4 F5", "shield"),
    ...S("M3 M5", "priest"),
    ...S("B3 B5", "archer"),
  ],
};

/** 기본 전술 셋에 후보를 더한 content. 후보마다 11칸·칸 겹침 없음을 확인한다. */
export function withCandidates(base: Content): Content {
  for (const [k, v] of Object.entries(CANDIDATES)) {
    if (v.length !== 11 || new Set(v.map((x) => x.cell)).size !== 11) throw new Error(k);
  }
  return { ...base, tactics: { ...base.tactics, ...CANDIDATES } } as unknown as Content;
}

export const label = (id: string): string => LABELS[id] ?? id;

/**
 * 배정 순서의 가정(Q-039). assignFormation은 칸 목록 순서대로 좋은 부대를 넣는다. 칸은 그대로 두고 순서만 바꾼다.
 * - now: 지금. 기본 셋은 왼쪽(낮은 레인)부터다.
 * - center: 열마다 가운데 레인부터 바깥으로. 거리가 같으면 왼쪽 먼저.
 * - balanced: center와 같되 거리가 같은 짝마다 먼저 채우는 쪽을 번갈아 바꾼다.
 */
export const ORDERS = ["now", "center", "balanced"] as const;
export type Order = (typeof ORDERS)[number];

export function withOrder(base: Content, order: Order): Content {
  if (order === "now") return base;
  const center = (base.balance.grid.lanes + 1) / 2;
  const lane = (s: { cell: string }) => Number(s.cell.slice(1));
  const sort = <T extends { cell: string }>(slots: readonly T[]): T[] => {
    let leftFirst = true;
    return ["F", "M", "B"].flatMap((row) => {
      const line = slots
        .filter((s) => s.cell.startsWith(row))
        .sort(
          (a, b) => Math.abs(lane(a) - center) - Math.abs(lane(b) - center) || lane(a) - lane(b),
        );
      if (order === "center") return line;
      for (let i = 0; i + 1 < line.length; i += 1) {
        if (Math.abs(lane(line[i]!) - center) !== Math.abs(lane(line[i + 1]!) - center)) continue;
        if (!leftFirst) [line[i], line[i + 1]] = [line[i + 1]!, line[i]!];
        leftFirst = !leftFirst;
        i += 1;
      }
      return line;
    });
  };
  return {
    ...base,
    tactics: Object.fromEntries(Object.entries(base.tactics).map(([k, v]) => [k, sort(v)])),
  } as unknown as Content;
}
