import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { loadContent } from "@content/load";
import { simulateBattle } from "@engine/battle/simulate";
import type { CellId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { NO_FAMILY } from "@game/autoFamily";
import { autoSeason } from "@game/autoplay";
import { deployView, type DeployView } from "@game/deployView";
import { duelForecast } from "@game/duelForecast";
import {
  armyFrom,
  declareExpedition,
  setExpeditionFormation,
  startExpeditionBattle,
} from "@game/expedition";
import { assignFormation, TACTIC_IDS } from "@game/formation";
import { projectReport } from "@game/intel";
import { newGame } from "@game/newGame";
import { recommendFormation } from "@game/recommendFormation";
import { tacticAdvice } from "@game/tacticAdvice";
import type { FormationState, GameState, IntelLevel, TacticId } from "@game/types";
import { unitAbility } from "@game/units";
import { resolvePrologue, setPrologueFormation, startPrologueBattle } from "@game/prologue";
import { endSeason } from "@game/season";
import { startVanguardBattle, vanguardError } from "@game/vanguard";
import { garrisonOf } from "@game/vassal";
import { assignGenerals, dungeon, must, run, toBattle } from "./opening-play";

/**
 * 추천 배치 측정(T95). 세월 넘기기로 판을 진행하고, 정한 연차 끝마다 독립 왕국의 실제 편성과 싸운다.
 * 정보 등급마다, 전술을 누른 자동 배치와 거기서 추천을 누른 배치의 승률을 같은 난수로 견준다.
 * 첫해의 탈환전·던전·선발대도 같은 식으로 잰다.
 *
 *   pnpm recommend-lab [--seeds 20] [--years 1,3,6,10] [--n 10] [--first 15] [--jobs 10]
 */

const args = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1]! : d;
};
const content = loadContent();
const YEARS = arg("--years", "1,3,6,10").split(",").map(Number);
const N = Number(arg("--n", "10"));
/** 시드마다 첫해를 진행해 볼 판의 수. */
const FIRST = Number(arg("--first", "15"));
const SORTIE = 11;
const WORLD = { growth: "barracks", council: "follow", exiles: true } as const;
const LEVELS = [1, 2, 3, 4] as const satisfies readonly IntelLevel[];

/** 첫해의 전투 하나: 편성 그대로와, 거기서 추천을 눌렀을 때의 승패. */
interface First {
  fight: string;
  auto: boolean;
  recommend: boolean;
}

/** 첫해(T74·T80이 맞춘 구간)의 전투가 추천으로 얼마나 쉬워지는지. 사본에서 싸운다. */
function opening(seed: number, out: First[]): void {
  const record = (
    fight: string,
    s: GameState,
    set: (f: FormationState) => GameState,
    win: (s: GameState) => boolean,
  ) => {
    const v = deployView(s, content)!;
    for (const tactic of ["bulwark", "obliqueLeft"] as const) {
      const ids = new Set(v.pool.map((u) => u.id));
      const f = assignFormation(
        s.player.units.filter((u) => ids.has(u.id)),
        tactic,
        content,
      );
      const r = recommendFormation(s, v, f.cells, content)!;
      out.push({
        fight: `${fight} ${tactic}`,
        auto: win(set(f)),
        recommend: win(set(r.formation)),
      });
    }
  };
  let s = newGame(seed, content);
  record(
    "탈환전",
    s,
    (f) => must(setPrologueFormation(s, f.cells, f.reserves, content)),
    (x) => run(startPrologueBattle(x, content, { recordEvents: false })).winner === "a",
  );
  while (s.prologue !== undefined) {
    s = must(resolvePrologue(s, run(startPrologueBattle(s, content)), content));
  }
  s = assignGenerals(s, content);
  for (const id of ["ruinedWatch", "jackalDen"]) {
    const f = s.player.formation;
    const at = toBattle(
      must(
        declareExpedition(
          s,
          { kind: "dungeon", id },
          Object.values(f.cells) as string[],
          f.reserves,
          content,
        ),
      ),
      content,
    );
    record(
      id,
      at,
      (x) => must(setExpeditionFormation(at, x.cells, x.reserves, content)),
      (x) => run(startExpeditionBattle(x, content, { recordEvents: false })).winner === "a",
    );
    s = dungeon(s, id, content).state;
  }
  if (s.clock.season === 0) s = endSeason(s, content);
  if (vanguardError(s) !== undefined) return;
  record(
    "선발대",
    s,
    (f) => ({ ...s, player: { ...s.player, formation: f } }),
    (x) => run(startVanguardBattle(x, content, { recordEvents: false })).winner === "a",
  );
}

interface Row {
  level: number;
  tactic: TacticId;
  /** 이 대진의 승수: auto는 전술만 누른 것, advice는 권하는 전술을 누른 것, 나머지는 추천. */
  wins: Record<string, number>;
  good: Record<string, number>;
  bad: Record<string, number>;
  ms: number;
}

function viewOf(state: GameState, id: string, pool: GameState["player"]["units"]): DeployView {
  const r = state.intel[id]!;
  const snap = r.snapshot;
  const mid = (l: { cohesionBand: readonly [number, number] }[]) =>
    l.reduce((s, u) => s + (u.cohesionBand[0] + u.cohesionBand[1]) / 2, 0) / l.length;
  const enemy: DeployView["enemy"] =
    "cells" in snap
      ? {
          kind: "silhouette",
          level: r.level,
          cells: snap.cells,
          reserveCount: snap.reserveCount,
          stale: false,
          cohesion: mid(snap.units),
        }
      : "units" in snap
        ? {
            kind: "fog",
            level: r.level,
            list: snap.units,
            usualTactic: snap.usualTactic,
            cohesion: mid(snap.units),
          }
        : { kind: "fog", level: r.level };
  return {
    targetKind: "kingdom",
    targetId: id,
    fieldSize: SORTIE,
    maxReserves: content.balance.substitution.maxReserves,
    pool: pool.map((u) => ({
      id: u.id,
      name: u.name,
      troop: u.troop,
      ability: unitAbility(u, content),
      cohesion: u.cohesion,
    })),
    formation: { cells: {}, reserves: [] },
    generals: [],
    enemy,
  };
}

function measure(base: GameState, seed: number, rows: Row[]): void {
  const pool = base.player.units.filter((u) => garrisonOf(base, u.id) === undefined);
  if (pool.length < SORTIE) return;
  let tag = seed * 1000;
  for (const [id, k] of Object.entries(base.kingdoms)) {
    if (base.territories[id] !== undefined || k.units.length < SORTIE) continue;
    if (Object.keys(k.formation.cells).length < SORTIE) continue;
    const b = armyFrom(k.units, k.generals, k.formation, undefined, k.formation.reserves, content);
    tag += N;
    const play = (f: FormationState): number => {
      const { units, generals } = base.player;
      const a = armyFrom(units, generals, f, undefined, f.reserves, content);
      let w = 0;
      for (let i = 0; i < N; i += 1) {
        const r = simulateBattle({ a, b, recordEvents: false }, content, createRng(tag + i));
        if (r.winner === "a") w += 1;
      }
      return w;
    };
    const auto = Object.fromEntries(
      TACTIC_IDS.map((t) => {
        const f = assignFormation(pool, t, content);
        return [t, { f, wins: play(f) }];
      }),
    );
    // 승부가 갈릴 만한 대진만 잰다: 다섯 전술 자동 배치의 평균 승률이 20~80%.
    const avg = TACTIC_IDS.reduce((x, t) => x + auto[t]!.wins, 0) / (TACTIC_IDS.length * N);
    if (avg < 0.2 || avg > 0.8) continue;
    for (const level of LEVELS) {
      const state: GameState = {
        ...base,
        intel: {
          ...base.intel,
          [id]: {
            kingdomId: id,
            level,
            takenAt: { ...base.clock },
            takenLevel: level,
            detected: false,
            snapshot: projectReport(k, level, content, createRng(tag)),
          },
        },
      };
      const view = viewOf(state, id, pool);
      for (const tactic of TACTIC_IDS) {
        const from = auto[tactic]!;
        const v = { ...view, formation: from.f };
        const count = (cells: Partial<Record<CellId, string>>, mark: string) =>
          duelForecast(state, v, cells, content).filter((d) => d.mark === mark).length;
        const good = tacticAdvice(v, content).good;
        const told = level === 2 && good !== undefined ? auto[good]! : from;
        const row: Row = {
          level,
          tactic,
          wins: { auto: from.wins, advice: told.wins },
          good: { auto: count(from.f.cells, "good") },
          bad: { auto: count(from.f.cells, "bad") },
          ms: 0,
        };
        const t0 = performance.now();
        const r = recommendFormation(state, v, from.f.cells, content)!;
        row.ms = performance.now() - t0;
        row.wins.recommend = play(r.formation);
        row.good.recommend = count(r.formation.cells, "good");
        row.bad.recommend = count(r.formation.cells, "bad");
        rows.push(row);
      }
    }
  }
}

interface Part {
  rows: Row[];
  first: First[];
}

const WORKER = arg("--worker", "");
if (WORKER !== "") {
  const rows: Row[] = [];
  const first: First[] = [];
  for (const seed of WORKER.split(",").map(Number)) {
    for (let i = 0; i < FIRST; i += 1) opening(seed * 1000 + i, first);
    let state = newGame(seed, content);
    delete state.prologue;
    for (let season = 1; season <= Math.max(...YEARS) * 4; season += 1) {
      state = autoSeason(state, "conquestVassal", content, NO_FAMILY, WORLD).state;
      if (season % 4 === 0 && YEARS.includes(season / 4)) measure(state, seed * 100 + season, rows);
    }
  }
  process.stdout.write(`\n@@${JSON.stringify({ rows, first })}\n`);
} else {
  const seeds = Array.from({ length: Number(arg("--seeds", "20")) }, (_, i) => i + 1);
  const jobs = Math.min(
    Number(arg("--jobs", String(Math.max(1, cpus().length - 2)))),
    seeds.length,
  );
  const parts = await Promise.all(
    Array.from({ length: jobs }, (_, j) => {
      const mine = seeds.filter((_s, i) => i % jobs === j).join(",");
      return new Promise<Part>((resolve, reject) => {
        const child = spawn(
          "pnpm",
          ["exec", "vite-node", "tools/recommend-lab.ts", "--", "--worker", mine, ...args],
          { shell: true, stdio: ["ignore", "pipe", "inherit"] },
        );
        let text = "";
        child.stdout.on("data", (d: Buffer) => (text += d.toString()));
        child.on("close", (code) => {
          if (code !== 0) reject(new Error(`worker exited ${code}`));
          else resolve(JSON.parse(text.slice(text.indexOf("@@") + 2)) as Part);
        });
      });
    }),
  );
  const rows = parts.flatMap((p) => p.rows);
  const first = parts.flatMap((p) => p.first);
  const mean = (list: Row[], f: (r: Row) => number) =>
    list.reduce((s, r) => s + f(r), 0) / Math.max(1, list.length);
  const pct = (x: number) => `${((100 * x) / N).toFixed(1)}%`.padStart(8);
  const print = (label: string, list: Row[]) => {
    console.log(`\n${label} (줄마다 대진 ${list.length / LEVELS.length}, 대진마다 ${N}전)`);
    console.log("등급   전술만  유리한 전술    추천   유리·불리 전 → 뒤");
    for (const level of LEVELS) {
      const l = list.filter((r) => r.level === level);
      const g = (k: string) =>
        `${mean(l, (r) => r.good[k]!).toFixed(1)}·${mean(l, (r) => r.bad[k]!).toFixed(1)}`;
      console.log(
        `${level}   ${["auto", "advice", "recommend"].map((k) => pct(mean(l, (r) => r.wins[k]!))).join("  ")}   ${g("auto")} → ${g("recommend")}`,
      );
    }
  };
  print("승부가 갈릴 만한 대진", rows);
  for (const t of TACTIC_IDS) {
    print(
      `${t}에서`,
      rows.filter((r) => r.tactic === t),
    );
  }
  console.log("\n첫해의 전투(승률): 전술만 → 추천");
  for (const fight of new Set(first.map((f) => f.fight))) {
    const l = first.filter((f) => f.fight === fight);
    const rate = (f: (x: First) => boolean) =>
      `${((100 * l.filter(f).length) / l.length).toFixed(1)}%`;
    console.log(`  ${fight}: ${rate((x) => x.auto)} → ${rate((x) => x.recommend)} (${l.length}전)`);
  }
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  console.log(
    `\n추천 한 번: 가운데값 ${ms[ms.length >> 1]?.toFixed(1)}ms, 최대 ${ms.at(-1)?.toFixed(1)}ms`,
  );
}
