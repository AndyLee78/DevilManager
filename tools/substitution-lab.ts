import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { loadContent } from "@content/load";
import { isFinished, startBattle, stepRound } from "@engine/battle/simulate";
import type { Substitution } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { NO_FAMILY } from "@game/autoFamily";
import { autoSeason } from "@game/autoplay";
import { armyFrom } from "@game/expedition";
import { assignFormation, TACTIC_IDS } from "@game/formation";
import { newGame } from "@game/newGame";
import { substitutionAdvice } from "@game/substitutionAdvice";
import type { GameState } from "@game/types";
import { garrisonOf } from "@game/vassal";

/**
 * 참모의 교체 제안 측정(T93). 세월 넘기기로 판을 진행하고, 정한 연차 끝마다 독립 왕국과 싸운다.
 * 같은 난수로 세 번 싸운다: 교체하지 않음, 제안을 다 받아들임, 제안을 다 거절함(뜨는 수만 센다).
 * 화면은 라운드 도중에도 제안을 띄우지만, 여기서는 라운드 끝의 부대로 만든다.
 *
 *   pnpm substitution-lab [--seeds 30] [--years 1,3,6,10] [--n 6] [--near 2] [--jobs 10]
 */

const args = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1]! : d;
};
const content = loadContent();
content.campaign.substitutionAdvice.nearRout = Number(
  arg("--near", String(content.campaign.substitutionAdvice.nearRout)),
);
const YEARS = arg("--years", "1,3,6,10").split(",").map(Number);
const N = Number(arg("--n", "6"));
const SORTIE = 11;
const WORLD = { growth: "barracks", council: "follow", exiles: true } as const;

/** 한 전투: 이겼는가, 제안이 뜬 수, 까닭이 패주인 제안의 수, 실패한 교체의 수. */
interface Fight {
  won: boolean;
  shown: number;
  rout: number;
  failed: number;
  rounds: number;
}
interface Row {
  base: Fight;
  accept: Fight;
  refuse: Fight;
}

function fight(
  input: { a: ReturnType<typeof armyFrom>; b: ReturnType<typeof armyFrom> },
  tag: number,
  mode: "none" | "accept" | "refuse",
): Fight {
  const session = startBattle({ ...input, recordEvents: false }, content, createRng(tag));
  const dismissed = new Set<string>();
  const out: Fight = { won: false, shown: 0, rout: 0, failed: 0, rounds: 0 };
  while (!isFinished(session)) {
    const pending: Substitution[] = [];
    for (;;) {
      if (mode === "none") break;
      const advice = substitutionAdvice({
        units: session.units,
        session,
        side: "a",
        pending,
        dismissed,
      });
      if (advice === undefined) break;
      out.shown += 1;
      if (advice.reason === "rout") out.rout += 1;
      if (mode === "accept") {
        pending.push({ side: "a", emptyCell: advice.cell, inReserveId: advice.inReserveId });
      } else dismissed.add(advice.fallenId);
    }
    stepRound(session, { substitutions: pending });
    out.failed += session.lastSubstitutionFailures.length;
  }
  out.won = session.result!.winner === "a";
  out.rounds = session.round;
  return out;
}

function measure(state: GameState, seed: number, rows: Row[]): void {
  const pool = state.player.units.filter((u) => garrisonOf(state, u.id) === undefined);
  if (pool.length < SORTIE) return;
  let tag = seed * 1000;
  for (const [id, k] of Object.entries(state.kingdoms)) {
    if (state.territories[id] !== undefined || k.units.length < SORTIE) continue;
    if (Object.keys(k.formation.cells).length < SORTIE) continue;
    const b = armyFrom(k.units, k.generals, k.formation, undefined, k.formation.reserves, content);
    for (let i = 0; i < N; i += 1) {
      const f = assignFormation(pool, TACTIC_IDS[i % TACTIC_IDS.length]!, content);
      const { units, generals } = state.player;
      const input = { a: armyFrom(units, generals, f, undefined, f.reserves, content), b };
      tag += 1;
      rows.push({
        base: fight(input, tag, "none"),
        accept: fight(input, tag, "accept"),
        refuse: fight(input, tag, "refuse"),
      });
    }
  }
}

const WORKER = arg("--worker", "");
if (WORKER !== "") {
  const rows: Row[] = [];
  for (const seed of WORKER.split(",").map(Number)) {
    let state = newGame(seed, content);
    delete state.prologue;
    for (let season = 1; season <= Math.max(...YEARS) * 4; season += 1) {
      state = autoSeason(state, "conquestVassal", content, NO_FAMILY, WORLD).state;
      if (season % 4 === 0 && YEARS.includes(season / 4)) measure(state, seed * 100 + season, rows);
    }
  }
  process.stdout.write(`\n@@${JSON.stringify(rows)}\n`);
} else {
  const seeds = Array.from({ length: Number(arg("--seeds", "30")) }, (_, i) => i + 1);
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
          ["exec", "vite-node", "tools/substitution-lab.ts", "--", "--worker", mine, ...args],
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
  const pct = (list: Row[], f: (r: Row) => boolean) =>
    `${((100 * list.filter(f).length) / Math.max(1, list.length)).toFixed(1)}%`;
  const avg = (f: (r: Row) => number) =>
    (rows.reduce((s, r) => s + f(r), 0) / Math.max(1, rows.length)).toFixed(2);
  console.log(`전투 ${rows.length}, 평균 라운드 ${avg((r) => r.base.rounds)}`);
  console.log(
    `승률: 교체 없음 ${pct(rows, (r) => r.base.won)}, 제안대로 ${pct(rows, (r) => r.accept.won)}`,
  );
  console.log(
    `뒤집힌 전투: 패배→승리 ${pct(rows, (r) => !r.base.won && r.accept.won)}, 승리→패배 ${pct(rows, (r) => r.base.won && !r.accept.won)}`,
  );
  for (const mode of ["accept", "refuse"] as const) {
    const counts = rows.map((r) => r[mode].shown).sort((a, b) => a - b);
    const at = (q: number) => counts[Math.floor(q * (counts.length - 1))];
    console.log(
      `${mode === "accept" ? "다 받아들일 때" : "다 거절할 때"}: 전투당 제안 ${avg((r) => r[mode].shown)} (패주 ${avg((r) => r[mode].rout)}), 중앙값 ${at(0.5)}, 90% ${at(0.9)}, 최대 ${at(1)}, 하나도 없는 전투 ${pct(rows, (r) => r[mode].shown === 0)}, 실패한 교체 ${avg((r) => r[mode].failed)}`,
    );
  }
}
