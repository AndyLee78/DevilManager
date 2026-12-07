import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { measureBothSides, type TacticId } from "./winrate.ts";

/**
 * 전술 후보 측정(Q-037). 기본 전술 셋과 후보 배치를 모두 맞붙여 승률표를 내고,
 * 「각자 둘을 이기고 둘에게 지는」 5개 순환이 있는지 찾는다. 후보는 이 도구 안의 측정용 배치이고
 * 게임 데이터(tactics.json)가 아니다.
 *
 *   pnpm tactic-lab [--n 300] [--ability 70] [--cohesion 50]
 */

type Slot = { cell: string; troop: string };
const S = (cells: string, troop: string): Slot[] =>
  cells.split(" ").map((cell) => ({ cell, troop }));

const LABELS: Record<string, string> = {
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
  oblique: "사선",
  chapel: "성가대",
  pincer: "집게",
};

/** 5개 순환에서 이긴다고 볼 승률. */
const DECISIVE = 0.55;

const CANDIDATES: Record<string, Slot[]> = {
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
  oblique: [
    ...S("F1 F2", "cavalry"),
    ...S("F3 F4", "shield"),
    ...S("M2 M3 M4", "priest"),
    ...S("B1 B2 B3 B4", "archer"),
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

const args = process.argv.slice(2);
const arg = (k: string, d: number) => {
  const i = args.indexOf(k);
  return i >= 0 ? Number(args[i + 1]) : d;
};
const n = arg("--n", 150);
const ability = arg("--ability", 70);
const cohesion = arg("--cohesion", 50);

const base = loadContent();
for (const [k, v] of Object.entries(CANDIDATES)) {
  if (v.length !== 11 || new Set(v.map((x) => x.cell)).size !== 11) throw new Error(k);
}
const content = {
  ...base,
  tactics: { ...base.tactics, ...CANDIDATES },
} as unknown as Content;
const ids = Object.keys(content.tactics);
const m: Record<string, Record<string, number>> = {};
let seed = 1;
for (let i = 0; i < ids.length; i += 1) {
  for (let j = i + 1; j < ids.length; j += 1) {
    const a = ids[i]!;
    const b = ids[j]!;
    const r = measureBothSides(
      content,
      { tactic: a as TacticId, ability, cohesion },
      { tactic: b as TacticId, ability, cohesion },
      n,
      0,
      seed,
      seed + 1,
    );
    seed += 2;
    (m[a] ??= {})[b] = r;
    (m[b] ??= {})[a] = 1 - r;
  }
}
const out = process.stdout;
const label = (id: string) => LABELS[id] ?? id;
const avg = (id: string) =>
  ids.filter((x) => x !== id).reduce((a, x) => a + m[id]![x]!, 0) / (ids.length - 1);
out.write(
  `능력 ${ability}, 연대 ${cohesion}, 쌍마다 ${n}전 × 2(공수 교대). 행이 열을 상대로 한 승률\n`,
);
out.write(`${"".padEnd(6)}${ids.map((x) => label(x).slice(0, 3).padStart(5)).join("")}   평균\n`);
for (const a of ids) {
  const cells = ids.map((b) => (a === b ? "-" : `${Math.round(m[a]![b]! * 100)}`).padStart(6));
  out.write(`${label(a).padEnd(6)}${cells.join("")}   ${Math.round(avg(a) * 100)}%\n`);
}

function* choose(xs: readonly string[], k: number, from = 0): Generator<string[]> {
  if (k === 0) {
    yield [];
    return;
  }
  for (let i = from; i <= xs.length - k; i += 1) {
    for (const rest of choose(xs, k - 1, i + 1)) yield [xs[i]!, ...rest];
  }
}
const cycles: string[][] = [];
for (const sub of choose(ids, 5)) {
  const ok = sub.every((a) => {
    const others = sub.filter((b) => b !== a);
    const win = others.filter((b) => m[a]![b]! >= DECISIVE).length;
    const lose = others.filter((b) => m[a]![b]! <= 1 - DECISIVE).length;
    return win === 2 && lose === 2;
  });
  if (ok) cycles.push(sub);
}
out.write(
  `\n5개 순환(각자 둘을 ${Math.round(DECISIVE * 100)}% 이상으로 이기고 둘에게 진다): ${cycles.length}개\n`,
);
for (const c of cycles) out.write(`  ${c.map(label).join(" · ")}\n`);
