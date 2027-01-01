import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { loadContent } from "@content/load";
import { simulateBattle } from "@engine/battle/simulate";
import type { ArmyInput, BattleInput } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { NO_FAMILY } from "@game/autoFamily";
import { autoSeason } from "@game/autoplay";
import { armyFrom } from "@game/expedition";
import { assignFormation, TACTIC_IDS } from "@game/formation";
import { lossReason, lossTrials, type LossReason } from "@game/lossReason";
import { newGame } from "@game/newGame";
import { garrisonOf } from "@game/vassal";

/**
 * 진 까닭(T175)의 측정. 세월 넘기기로 판을 진행하고 정한 연차 끝마다 독립 왕국과 한 번씩 싸워, 진 전투만 모은다.
 * 결과 화면이 말할 까닭을 구한 뒤, 게임이 쓰지 않는 난수로 더 많이 싸워 그 말이 맞는지 본다.
 *
 *   pnpm loss-lab [--seeds 20] [--years 1,2,3,6,10] [--n 60] [--jobs 10]
 */

const args = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1]! : d;
};
const content = loadContent();
const YEARS = arg("--years", "1,2,3,6,10").split(",").map(Number);
const N = Number(arg("--n", "60"));
const SORTIE = 11;
const WORLD = { growth: "barracks", council: "follow", exiles: true } as const;

interface Row {
  year: number;
  reason: LossReason;
  ms: number;
  same: number;
  /** 까닭대로 고쳤을 때: 권한 전술의 승률, 또는 모자란 것을 채운 승률. */
  fixed: number;
  /** 다섯 전술 가운데 가장 나은 승률. */
  best: number;
  lacks: (number | undefined)[];
}

/** 게임이 쓰는 시드(1~sims)를 피해 셈한 승률. lossTrials는 1부터 쓰므로 앞의 것을 뺀다. */
function fresh(rate: (sims: number) => number): (sims: number) => number {
  const used = content.campaign.lossReason.sims;
  return (n) => (rate(used + n) * (used + n) - rate(used) * used) / n;
}

function check(input: BattleInput, year: number): Row {
  const t0 = performance.now();
  const reason = lossReason(input, "a", content);
  const ms = performance.now() - t0;
  const at = (f: (t: ReturnType<typeof lossTrials>) => number | undefined) =>
    fresh((n) => f(lossTrials(input, "a", content, n)) ?? Number.NaN)(N);
  const rates = TACTIC_IDS.map((x) => at((t) => t.tactic(x)));
  const same = at((t) => t.same());
  const lacks = (["numbers", "cohesion", "ability"] as const).map((l) => at((t) => t.lack(l)));
  const fixed =
    reason.kind === "close"
      ? same
      : reason.kind === "formation"
        ? rates[TACTIC_IDS.indexOf(reason.tactic)]!
        : reason.lack === undefined
          ? same
          : lacks[["numbers", "cohesion", "ability"].indexOf(reason.lack)]!;
  return { year, reason, ms, same, fixed, best: Math.max(...rates), lacks };
}

function play(seed: number, rows: Row[]): void {
  let state = newGame(seed, content);
  delete state.prologue;
  for (let season = 1; season <= Math.max(...YEARS) * 4; season += 1) {
    state = autoSeason(state, "conquestVassal", content, NO_FAMILY, WORLD).state;
    const year = season / 4;
    if (!YEARS.includes(year)) continue;
    const { units, generals } = state.player;
    const pool = units.filter((u) => garrisonOf(state, u.id) === undefined);
    if (pool.length < SORTIE) continue;
    for (const [i, [id, k]] of Object.entries(state.kingdoms).entries()) {
      if (state.territories[id] !== undefined || k.units.length < SORTIE) continue;
      const tactic = TACTIC_IDS[(seed + season + i) % TACTIC_IDS.length]!;
      const f = assignFormation(pool, tactic, content);
      const a: ArmyInput = armyFrom(units, generals, f, undefined, f.reserves, content);
      const kf = k.formation;
      const b = armyFrom(k.units, k.generals, kf, undefined, kf.reserves, content);
      const input = { a, b, recordEvents: false };
      const rng = createRng(seed * 1000 + season).fork(id);
      if (simulateBattle(input, content, rng).winner === "b") rows.push(check(input, year));
    }
  }
}

const WORKER = arg("--worker", "");
if (WORKER !== "") {
  const rows: Row[] = [];
  for (const seed of WORKER.split(",").map(Number)) play(seed, rows);
  process.stdout.write(`\n@@${JSON.stringify(rows)}\n`);
} else {
  const seeds = Array.from({ length: Number(arg("--seeds", "20")) }, (_, i) => i + 1);
  const jobs = Math.min(
    Number(arg("--jobs", String(Math.max(1, cpus().length - 2)))),
    seeds.length,
  );
  const parts = await Promise.all(
    Array.from({ length: jobs }, (_, j) => {
      const mine = seeds.filter((_s, i) => i % jobs === j).join(",");
      return new Promise<Row[]>((resolve, reject) => {
        const child = spawn(
          "pnpm",
          ["exec", "vite-node", "tools/loss-lab.ts", "--", "--worker", mine, ...args],
          { shell: true, stdio: ["ignore", "pipe", "inherit"] },
        );
        let text = "";
        child.stdout.on("data", (d: Buffer) => (text += d.toString()));
        child.on("close", (code) => {
          if (code !== 0) reject(new Error(`worker exited ${code}`));
          else resolve(JSON.parse(text.slice(text.indexOf("@@") + 2)) as Row[]);
        });
      });
    }),
  );
  const rows = parts.flat();
  const label = (r: LossReason) => (r.kind === "power" ? `power:${r.lack ?? "-"}` : r.kind);
  const pct = (list: Row[], f: (r: Row) => number) =>
    `${((100 * list.reduce((s, r) => s + f(r), 0)) / Math.max(1, list.length)).toFixed(0)}%`;
  const line = (name: string, list: Row[]) =>
    console.log(
      `${name.padEnd(16)} ${String(list.length).padStart(5)}  그대로 ${pct(list, (r) => r.same)}  말대로 고치면 ${pct(list, (r) => r.fixed)}  가장 나은 배치 ${pct(list, (r) => r.best)}  고쳐서 절반 넘김 ${pct(list, (r) => (r.fixed >= 0.5 ? 1 : 0))}`,
    );
  console.log(`진 전투 ${rows.length}개, 확인은 까닭마다 ${N}번`);
  for (const l of [...new Set(rows.map((r) => label(r.reason)))].sort()) {
    line(
      l,
      rows.filter((r) => label(r.reason) === l),
    );
  }
  for (const y of YEARS) {
    const list = rows.filter((r) => r.year === y);
    const n: Record<string, number> = {};
    for (const r of list) n[label(r.reason)] = (n[label(r.reason)] ?? 0) + 1;
    console.log(`${y}년 차 끝`, JSON.stringify(n));
  }
  const ms = rows.map((r) => r.ms).sort((x, y) => x - y);
  console.log(
    `까닭 하나: 가운데값 ${ms[ms.length >> 1]?.toFixed(0)}ms, 최대 ${ms.at(-1)?.toFixed(0)}ms`,
  );
}
