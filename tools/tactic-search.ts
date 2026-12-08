import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { createRng, type Rng } from "@engine/rng";
import { TACTIC_IDS } from "@game/formation";
import { CANDIDATES, label, type Slot, withCandidates } from "./tactic-candidates.ts";
import { measureBothSides } from "./winrate.ts";

/**
 * 가장 강한 배치 자동 탐색(Q-037 진단 3). 같은 능력·연대에서 11칸 배치를 언덕 오르기로 고친다.
 * 목표는 상대 무리(처음엔 왕국이 쓰는 기본 셋)에 대한 평균 승률이다. 한 판(round)이 끝나면
 * 찾은 최강 배치를 상대 무리에 넣고 다시 찾는다. 최강이 한 모양으로 굳는지, 서로 물고 도는지 본다.
 *
 *   pnpm tactic-search [--mix free|4,4,3,0] [--rounds 3] [--iters 250] [--n 40] [--final 400]
 *                      [--ability 70] [--cohesion 50]
 *
 * --mix: free면 병종 수도 바꾼다. 방패,사제,궁수,경기병 수를 주면 그 구성으로만 찾는다
 *        (실제 캠페인 군대는 경기병이 거의 없다).
 */

const args = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1]! : d;
};
const MIX = arg("--mix", "free");
const ROUNDS = Number(arg("--rounds", "3"));
const ITERS = Number(arg("--iters", "250"));
const N = Number(arg("--n", "40"));
const FINAL = Number(arg("--final", "400"));
const ability = Number(arg("--ability", "70"));
const cohesion = Number(arg("--cohesion", "50"));

const base = withCandidates(loadContent());
const TROOPS = ["shield", "priest", "archer", "cavalry"] as const;
type Troop = (typeof TROOPS)[number];
const LETTER: Record<Troop, string> = { shield: "S", priest: "P", archer: "A", cavalry: "C" };
const LANES = base.balance.grid.lanes;
const CELLS = (["F", "M", "B"] as const).flatMap((r) =>
  Array.from({ length: LANES }, (_, i) => `${r}${i + 1}`),
);
const SORTIE = 11;
const mix: Record<Troop, number> | undefined =
  MIX === "free"
    ? undefined
    : (Object.fromEntries(MIX.split(",").map((v, i) => [TROOPS[i], Number(v)])) as Record<
        Troop,
        number
      >);
if (mix !== undefined && TROOPS.reduce((a, t) => a + mix[t], 0) !== SORTIE) {
  throw new Error(`--mix must sum to ${SORTIE}`);
}

type Genome = Map<string, Troop>;
const slots = (g: Genome): Slot[] =>
  CELLS.filter((c) => g.has(c)).map((cell) => ({ cell, troop: g.get(cell)! }));
const key = (g: Genome) => CELLS.map((c) => (g.has(c) ? LETTER[g.get(c)!] : ".")).join("");
const fromSlots = (s: readonly { cell: string; troop: string }[]): Genome =>
  new Map(s.map((x) => [x.cell, x.troop as Troop]));

/** 후보 칸은 두고 병종을 구성에 맞춘다. 원래 병종을 되도록 살린다. */
function fitMix(g: Genome): Genome {
  if (mix === undefined) return new Map(g);
  const left = { ...mix };
  const out: Genome = new Map();
  const rest: string[] = [];
  for (const [cell, t] of g) {
    if (left[t] > 0) {
      out.set(cell, t);
      left[t] -= 1;
    } else rest.push(cell);
  }
  for (const cell of rest) {
    const t = TROOPS.find((x) => left[x] > 0)!;
    out.set(cell, t);
    left[t] -= 1;
  }
  return out;
}

function randomGenome(rng: Rng): Genome {
  const cells = [...CELLS];
  const g: Genome = new Map();
  for (let i = 0; i < SORTIE; i += 1) {
    const cell = cells.splice(Math.floor(rng.next() * cells.length), 1)[0]!;
    g.set(cell, TROOPS[Math.floor(rng.next() * TROOPS.length)]!);
  }
  return fitMix(g);
}

function mutate(g: Genome, rng: Rng): Genome {
  const next = new Map(g);
  const steps = 1 + Math.floor(rng.next() * 2);
  for (let s = 0; s < steps; s += 1) {
    const occupied = [...next.keys()];
    const pick = <T>(xs: T[]) => xs[Math.floor(rng.next() * xs.length)]!;
    const kind = rng.next();
    if (kind < 0.5) {
      // 한 부대를 빈 칸으로 옮긴다
      const from = pick(occupied);
      const to = pick(CELLS.filter((c) => !next.has(c)));
      next.set(to, next.get(from)!);
      next.delete(from);
    } else if (kind < 0.8 || mix !== undefined) {
      // 두 부대의 자리를 바꾼다
      const a = pick(occupied);
      const b = pick(occupied);
      const ta = next.get(a)!;
      next.set(a, next.get(b)!);
      next.set(b, ta);
    } else {
      next.set(pick(occupied), pick([...TROOPS]));
    }
  }
  return next;
}

/** 상대 무리마다 a 승률. 같은 씨앗을 써서 후보끼리 비교할 때 흔들림을 줄인다. */
function scores(g: Genome | string, opps: (Genome | string)[], n: number, seed: number): number[] {
  const tactics: Record<string, Slot[]> = {
    ...(base.tactics as unknown as Record<string, Slot[]>),
  };
  const id = (x: Genome | string, name: string) => {
    if (typeof x === "string") return x;
    tactics[name] = slots(x);
    return name;
  };
  const me = id(g, "__me");
  return opps.map((o, i) => {
    const oid = id(o, `__o${i}`);
    const content = { ...base, tactics } as unknown as Content;
    return measureBothSides(
      content,
      { tactic: me as never, ability, cohesion },
      { tactic: oid as never, ability, cohesion },
      n,
      0,
      seed + i * 2,
      seed + i * 2 + 1,
    );
  });
}
const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
const pct = (v: number) => `${Math.round(v * 100)}%`;

function grid(g: Genome): string {
  return (["F", "M", "B"] as const)
    .map(
      (r) =>
        `      ${r} ${Array.from({ length: LANES }, (_, i) => {
          const t = g.get(`${r}${i + 1}`);
          return t === undefined ? "." : LETTER[t];
        }).join(" ")}`,
    )
    .join("\n");
}

const out = process.stdout;
const t0 = Date.now();
out.write(
  `가장 강한 배치 자동 탐색(Q-037 진단 3): 능력 ${ability}, 연대 ${cohesion}, 병종 구성 ${mix === undefined ? "자유" : TROOPS.map((t) => `${LETTER[t]}${mix[t]}`).join(" ")}\n`,
);
out.write(
  `판마다 출발점 ${TACTIC_IDS.length + Object.keys(CANDIDATES).length + 3}개 × 언덕 오르기 ${ITERS}걸음, 걸음마다 상대마다 ${N}전×2, 마지막 평가 ${FINAL}전×2\n`,
);
out.write(`칸 표기: S 방패, P 사제, A 궁수, C 경기병, . 빈 칸. 왼쪽이 레인 1\n`);

const champions: { name: string; g: Genome }[] = [];
const rng = createRng(20_261_208);
let seed = 1000;
for (let round = 1; round <= ROUNDS; round += 1) {
  const opps: (Genome | string)[] = [...TACTIC_IDS, ...champions.map((c) => c.g)];
  const oppNames = [...TACTIC_IDS.map(label), ...champions.map((c) => c.name)];
  const starts: Genome[] = [
    ...[...TACTIC_IDS, ...Object.keys(CANDIDATES)].map((t) =>
      fitMix(fromSlots((base.tactics as unknown as Record<string, Slot[]>)[t]!)),
    ),
    ...champions.map((c) => new Map(c.g)),
    randomGenome(rng),
    randomGenome(rng),
    randomGenome(rng),
  ];
  const found = new Map<string, { g: Genome; fit: number }>();
  const evalSeed = (seed += 100);
  for (const start of starts) {
    let cur = start;
    let fit = mean(scores(cur, opps, N, evalSeed));
    for (let i = 0; i < ITERS; i += 1) {
      const cand = mutate(cur, rng);
      const f = mean(scores(cand, opps, N, evalSeed));
      if (f >= fit) {
        cur = cand;
        fit = f;
      }
    }
    found.set(key(cur), { g: cur, fit });
  }
  // 상위 다섯을 새 씨앗·많은 판으로 다시 잰다(탐색 씨앗에 맞춘 운을 걷어낸다)
  const top = [...found.values()].sort((a, b) => b.fit - a.fit).slice(0, 5);
  const finalSeed = (seed += 100);
  const judged = top
    .map((x) => ({ ...x, s: scores(x.g, opps, FINAL, finalSeed) }))
    .sort((a, b) => mean(b.s) - mean(a.s));
  out.write(
    `\n━ ${round}판: 상대 ${oppNames.join("·")} (${Math.round((Date.now() - t0) / 1000)}s)\n`,
  );
  // 비교: 이미 있는 배치 중 가장 나은 것
  const known = [...TACTIC_IDS, ...Object.keys(CANDIDATES)].map((t) => ({
    t,
    s: scores(
      fitMix(fromSlots((base.tactics as unknown as Record<string, Slot[]>)[t]!)),
      opps,
      FINAL,
      finalSeed,
    ),
  }));
  const bestKnown = known.sort((a, b) => mean(b.s) - mean(a.s))[0]!;
  out.write(
    `  있던 배치 중 최고: ${label(bestKnown.t)}${mix === undefined ? "" : "(구성 맞춤)"} 평균 ${pct(mean(bestKnown.s))} · ${bestKnown.s.map((v, i) => `${oppNames[i]} ${pct(v)}`).join(" ")}\n`,
  );
  judged.forEach((x, i) => {
    const counts = TROOPS.map(
      (t) => `${LETTER[t]}${[...x.g.values()].filter((v) => v === t).length}`,
    ).join(" ");
    const lanes = new Set([...x.g.keys()].map((c) => c.slice(1))).size;
    out.write(
      `  ${i + 1}위 평균 ${pct(mean(x.s))}, 최저 ${pct(Math.min(...x.s))} · ${x.s.map((v, j) => `${oppNames[j]} ${pct(v)}`).join(" ")} · ${counts} · 쓰는 레인 ${lanes}\n${grid(x.g)}\n`,
    );
  });
  champions.push({ name: `탐색${round}`, g: judged[0]!.g });
}

// 마지막: 기본 셋·후보·탐색 최강끼리 맞대결 표(행이 이긴 비율)
const field: { name: string; g: Genome | string }[] = [
  ...TACTIC_IDS.map((t) => ({ name: label(t), g: t as string })),
  { name: label("column"), g: "column" },
  { name: label("oblique"), g: "oblique" },
  ...champions,
];
out.write(
  `\n맞대결(행의 승률, ${FINAL}전×2)\n        ${field.map((f) => f.name.padStart(6)).join("")}\n`,
);
const fseed = seed + 100;
for (const row of field) {
  const s = scores(
    row.g,
    field.map((f) => f.g),
    FINAL,
    fseed,
  );
  out.write(
    `${row.name.padEnd(6)}${s.map((v, i) => (field[i] === row ? "     —" : pct(v).padStart(6))).join("")}\n`,
  );
}
out.write(`\n(${Math.round((Date.now() - t0) / 1000)}s)\n`);
