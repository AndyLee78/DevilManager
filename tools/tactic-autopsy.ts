import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, BattleEvent, CellId, Phase, Side } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { classifyTactic } from "@game/expedition";
import { TACTIC_IDS } from "@game/formation";
import { BEATS } from "@game/kingdomAi";
import type { TacticId } from "@game/types";
import { CANDIDATES, label, withCandidates } from "./tactic-candidates.ts";
import { buildWinrateArmy, measureBothSides } from "./winrate.ts";

/**
 * 종심 해부(Q-037 진단 1·5). 같은 능력·연대의 두 배치를 맞붙여 이벤트 로그를 모은다.
 * 1. 어느 단계(주도권 사격·사격·전열 충돌·중열)에서 피해가 나고, 어느 레인에서 싸우고,
 *    어떤 부대가 한 번도 치지도 고치지도 못하고 노는지.
 * 5. 왕국이 읽는 플레이어 습관(classifyTactic)이 후보 배치를 무엇으로 읽고, 그 대응이 실제로 이기는지.
 *
 *   pnpm tactic-autopsy [--n 300] [--ability 70] [--cohesion 50]
 */

const args = process.argv.slice(2);
const arg = (k: string, d: number) => {
  const i = args.indexOf(k);
  return i >= 0 ? Number(args[i + 1]) : d;
};
const n = arg("--n", 300);
const ability = arg("--ability", 70);
const cohesion = arg("--cohesion", 50);

const content = withCandidates(loadContent());
const attach = content.balance.general.attachCohesion;
const PHASES: readonly Phase[] = ["initiativeFire", "rangedFire", "frontClash", "middle"];
const PHASE_LABEL: Record<string, string> = {
  initiativeFire: "주도권사격",
  rangedFire: "사격",
  frontClash: "전열충돌",
  middle: "중열공격",
  heal: "치유",
};
const REASON_LABEL: Record<string, string> = {
  rout: "패주",
  frontLanes: "전열레인",
  hpSum: "체력합",
  defenderTie: "수비동률",
};
const LANES = content.balance.grid.lanes;

/** 진영 접두어를 붙인 군대. 이벤트의 src·dst로 진영을 가린다. */
function army(tactic: string, side: Side): ArmyInput {
  const a = buildWinrateArmy(content, { tactic: tactic as never, ability, cohesion }, attach);
  return { units: a.units.map((u) => ({ ...u, id: `${side}:${u.cell}` })) };
}

interface Tally {
  battles: number;
  wins: number;
  rounds: number;
  reasons: Record<string, [number, number]>; // [X 승, X 패]
  dealt: Record<"x" | "y", Record<string, number>>;
  laneTaken: Record<"x" | "y", number[]>;
  idle: Record<"x" | "y", Record<string, number>>;
  duels: number;
  duelWins: number;
  duelDraws: number;
  outRow: Record<"x" | "y", Record<string, number>>;
}

function emptyTally(): Tally {
  const per = () => Object.fromEntries([...PHASES, "heal"].map((p) => [p, 0]));
  return {
    battles: 0,
    wins: 0,
    rounds: 0,
    reasons: {},
    dealt: { x: per(), y: per() },
    laneTaken: { x: Array<number>(LANES + 1).fill(0), y: Array<number>(LANES + 1).fill(0) },
    idle: { x: {}, y: {} },
    duels: 0,
    duelWins: 0,
    duelDraws: 0,
    outRow: { x: { F: 0, M: 0, B: 0 }, y: { F: 0, M: 0, B: 0 } },
  };
}

function add(m: Record<string | number, number> | number[], k: string | number, v: number): void {
  const r = m as Record<string | number, number>;
  r[k] = (r[k] ?? 0) + v;
}

function cellOf(id: string): CellId {
  return id.slice(2) as CellId;
}

function fight(x: string, y: string, xSide: Side, seed: number, t: Tally): void {
  const who = (id: string): "x" | "y" => (id.startsWith(`${xSide}:`) ? "x" : "y");
  const rng = createRng(seed);
  for (let i = 0; i < n; i += 1) {
    const input =
      xSide === "a"
        ? { a: army(x, "a"), b: army(y, "b"), recordEvents: true }
        : { a: army(y, "a"), b: army(x, "b"), recordEvents: true };
    const r = simulateBattle(input, content, rng);
    const won = r.winner === xSide;
    t.battles += 1;
    t.wins += won ? 1 : 0;
    t.rounds += r.endRound;
    const reason = (t.reasons[r.reason] ??= [0, 0]);
    reason[won ? 0 : 1] += 1;
    const active = new Set<string>();
    for (const e of r.events as BattleEvent[]) {
      if (e.t === "hit") {
        add(t.dealt[who(e.src)], e.phase, e.amount);
        add(t.laneTaken[who(e.dst)], Number(cellOf(e.dst).slice(1)), e.amount);
        active.add(e.src);
      } else if (e.t === "heal") {
        add(t.dealt[who(e.src)], "heal", e.amount);
        if (e.amount > 0) active.add(e.src);
      } else if (e.t === "duel") {
        t.duels += 1;
        if (e.result === "draw") t.duelDraws += 1;
        else if ((e.result === "aWin") === (xSide === "a")) t.duelWins += 1;
      } else if (e.t === "out") {
        add(t.outRow[who(e.unit)], cellOf(e.unit)[0]!, 1);
      }
    }
    for (const u of input.a.units.concat(input.b.units)) {
      if (!active.has(u.id)) {
        const s = who(u.id);
        t.idle[s][u.cell] = (t.idle[s][u.cell] ?? 0) + 1;
      }
    }
  }
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const out = process.stdout;

function report(x: string, y: string, seed: number): void {
  const t = emptyTally();
  fight(x, y, "a", seed, t);
  fight(x, y, "b", seed + 1, t);
  const b = t.battles;
  out.write(
    `\n■ ${label(x)} 대 ${label(y)}: ${label(x)} 승률 ${pct(t.wins / b)}, 평균 ${(t.rounds / b).toFixed(1)}라운드\n`,
  );
  const reasons = Object.entries(t.reasons)
    .map(([k, [w, l]]) => `${REASON_LABEL[k] ?? k} ${w}승 ${l}패`)
    .join(" · ");
  out.write(`  끝난 까닭(${label(x)} 기준): ${reasons}\n`);
  if (t.duels > 0) {
    out.write(
      `  겹침 결투: 판당 ${(t.duels / b).toFixed(1)}번, ${label(x)} 승 ${pct(t.duelWins / t.duels)} · 무승부 ${pct(t.duelDraws / t.duels)}\n`,
    );
  }
  out.write(
    `  판당 피해·치유      ${[...PHASES, "heal"].map((p) => PHASE_LABEL[p]!.padStart(6)).join("")}      합\n`,
  );
  for (const s of ["x", "y"] as const) {
    const d = t.dealt[s];
    const total = PHASES.reduce((a, p) => a + d[p]!, 0);
    out.write(
      `  ${label(s === "x" ? x : y).padEnd(8)}가 준 것 ${[...PHASES, "heal"].map((p) => String(Math.round(d[p]! / b)).padStart(7)).join("")} ${String(Math.round(total / b)).padStart(7)}\n`,
    );
  }
  out.write(
    `  레인별 받은 피해(판당)  ${Array.from({ length: LANES }, (_, i) => `L${i + 1}`.padStart(6)).join("")}\n`,
  );
  for (const s of ["x", "y"] as const) {
    out.write(
      `  ${label(s === "x" ? x : y).padEnd(8)}         ${t.laneTaken[s]
        .slice(1)
        .map((v) => String(Math.round(v / b)).padStart(6))
        .join("")}\n`,
    );
  }
  for (const s of ["x", "y"] as const) {
    const idle = Object.entries(t.idle[s])
      .filter(([, c]) => c / b >= 0.5)
      .sort((p, q) => q[1] - p[1])
      .map(([cell, c]) => `${cell} ${pct(c / b)}`);
    const total = Object.values(t.idle[s]).reduce((a, c) => a + c, 0) / b;
    out.write(
      `  ${label(s === "x" ? x : y)} 노는 부대(치지도 고치지도 못함): 판당 ${total.toFixed(1)}개${idle.length > 0 ? ` · 절반 넘게 노는 칸 ${idle.join(", ")}` : ""}\n`,
    );
  }
  out.write(
    `  이탈(판당, 전·중·후열): ${label(x)} ${(["F", "M", "B"] as const).map((r) => (t.outRow.x[r]! / b).toFixed(1)).join("·")} · ${label(y)} ${(["F", "M", "B"] as const).map((r) => (t.outRow.y[r]! / b).toFixed(1)).join("·")}\n`,
  );
}

out.write(
  `종심 해부(Q-037 진단 1): 능력 ${ability}, 연대 ${cohesion}, 대진마다 ${n}전 × 2(공수 교대)\n`,
);
const PAIRS: [string, string][] = [
  ["column", "bulwark"],
  ["column", "wedge"],
  ["column", "wings"],
  ["column", "spread"],
  ["bulwark", "wedge"],
  ["wedge", "wings"],
  ["wings", "bulwark"],
];
let seed = 1;
for (const [x, y] of PAIRS) {
  report(x, y, seed);
  seed += 2;
}

// 진단 5(같은 능력·연대): 습관 분류와 그 대응
out.write(
  `\n\n습관 분류(Q-037 진단 5): 왕국은 플레이어 배치를 칸이 가장 많이 겹치는 기본 전술로 읽고, 그것을 이기는 전술의 가중치를 올린다.\n`,
);
out.write(`배치      읽힘    왕국 대응   대응의 승률   기본 셋 중 가장 잘 듣는 것\n`);
const ids = [...TACTIC_IDS, ...Object.keys(CANDIDATES)];
for (const id of ids) {
  const cells = Object.fromEntries(
    (content.tactics as Record<string, { cell: string }[]>)[id]!.map((s) => [s.cell, s.cell]),
  );
  const read = classifyTactic({ cells, reserves: [] }, content);
  const counter = BEATS[read];
  const vs: Record<string, number> = {};
  for (const k of TACTIC_IDS) {
    if (k === id) continue;
    vs[k] = measureBothSides(
      content as Content,
      { tactic: k, ability, cohesion },
      { tactic: id as TacticId, ability, cohesion },
      Math.round(n / 2),
      0,
      seed,
      seed + 1,
    );
    seed += 2;
  }
  const best = Object.entries(vs).sort((p, q) => q[1] - p[1])[0];
  const cr = vs[counter];
  out.write(
    `${label(id).padEnd(8)}${label(read).padEnd(8)}${label(counter).padEnd(10)}${(cr === undefined ? "—" : pct(cr)).padStart(8)}      ${best === undefined ? "—" : `${label(best[0])} ${pct(best[1])}`}\n`,
  );
}
