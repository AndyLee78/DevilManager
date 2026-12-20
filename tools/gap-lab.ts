import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { createRng } from "@engine/rng";
import { trainArmy } from "@game/autoplay";
import {
  advanceWeek,
  declareExpedition,
  resolveExpeditionBattle,
  setExpeditionFormation,
  startExpeditionBattle,
} from "@game/expedition";
import { TACTIC_IDS } from "@game/formation";
import { counterTactic, tacticFormation } from "@game/intelPolicy";
import { mapView } from "@game/forecast";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import { applyDecision, endSeason } from "@game/season";
import type { GameState, TacticId } from "@game/types";
import { sortiePower } from "@game/autoWorld";
import { resolveVanguard, vanguardError } from "@game/vanguard";
import { GAP_VARIANTS, gapContent } from "./gap-variants";
import {
  assignGenerals,
  dungeon,
  marchKingdom,
  must,
  run,
  toBattle,
  tryKingdom,
  vanguardWith,
} from "./opening-play";

/**
 * 흉마귀 뒤 공백 측정(개선 기획서 4절, T76). 사람을 흉내 낸 진행으로 흉마귀가 된 뒤 12계절을 본다.
 *
 *   pnpm gap-lab [--n 100] [--seed 1] [--jobs 10] [--only base,weak1]
 *
 * 진행
 * - 흉마귀까지: 탈환전, 계절마다 변방 던전 두 곳과 에델 정찰, 여름의 선발대(opening-lab과 같다).
 * - 늘: 능력이 낮은 부대부터 훈련하고, 공물이 되면 훈련 시설을 짓는다(세월 넘기기의 육성).
 * - 흉마귀 뒤: 계절 첫머리에 칠 수 있는 왕국과 보급로 던전의 승률을 사본에서 TRIALS번 싸워 안다고 친다.
 *   승률이 ATTACK 이상인 왕국이 있으면 가장 높은 곳을, 없으면 같은 기준의 보급로 던전을 친다. 둘 다 없으면 쉰다.
 *   배치는 확인 정찰 사진에 맞추고, 사진이 없으면 자주 쓰는 전술에 맞선다.
 *
 * 승률을 미리 아는 것은 사람보다 유리하다. 그래서 공백은 실제보다 짧게 나온다.
 */

const MAX_OPENING = 8;
const WATCH = 12;
const TRIALS = 6;
const ATTACK = 0.5;
const PROLOGUE_TRIES = 20;

interface Row {
  games: number;
  /** 흉마귀가 된 계절(흐른 계절 수). */
  fiend: number[];
  /** 흉마귀 뒤 왕국 첫 승리까지 흐른 계절. 첫 계절에 이기면 0. 없으면 WATCH. */
  firstWin: number[];
  /** 흉마귀 뒤 첫 승리(왕국이나 던전)까지. */
  firstAny: number[];
  /** 계절 → 칠 수 있는 왕국 중 가장 높은 승률의 합. */
  best: number[];
  bestDungeon: number[];
  /** 계절 → 승률 ATTACK 이상인 왕국이 있는 판. */
  open: number[];
  /** 계절 → 왕국도 던전도 칠 만하지 않은 판. */
  idle: number[];
  power: number[];
  tribute: number[];
  /** 왕국전 실제 [이김, 치름]. */
  wars: [number, number];
  /** 첫 승리 상대. */
  firstTarget: Record<string, number>;
  /** 24계절 안에 악마가 되는 판과 무관하게 WATCH 끝의 레벨. */
  level: number[];
}

const zeros = () => Array.from({ length: WATCH }, () => 0);
function emptyRow(): Row {
  return {
    games: 0,
    fiend: [],
    firstWin: [],
    firstAny: [],
    best: zeros(),
    bestDungeon: zeros(),
    open: zeros(),
    idle: zeros(),
    power: zeros(),
    tribute: zeros(),
    wars: [0, 0],
    firstTarget: {},
    level: [],
  };
}

/** 같은 상태에서 무작위만 다른 사본. */
function reseed(state: GameState, label: string): GameState {
  const s = structuredClone(state);
  s.rngState = createRng(state.rngState).fork(label).getState();
  return s;
}

function rate(state: GameState, label: string, win: (s: GameState) => boolean): number {
  let w = 0;
  for (let i = 0; i < TRIALS; i += 1) if (win(reseed(state, `gap:${label}:${i}`))) w += 1;
  return w / TRIALS;
}

function marchDungeon(state: GameState, id: string, tactic: TacticId, content: Content): GameState {
  const f = state.player.formation;
  const cells = Object.values(f.cells) as string[];
  let s = must(declareExpedition(state, { kind: "dungeon", id }, cells, f.reserves, content));
  s = toBattle(s, content);
  const t = tacticFormation(s, tactic, content);
  return must(setExpeditionFormation(s, t.cells, t.reserves, content));
}

/** 던전에 가장 잘 듣는 전술과 승률. 던전은 고정 편성이라 사람도 몇 번이면 안다. */
function dungeonRate(state: GameState, id: string, content: Content): [TacticId, number] {
  let best: [TacticId, number] = [TACTIC_IDS[0]!, -1];
  for (const t of TACTIC_IDS) {
    const r = rate(
      state,
      `${id}:${t}`,
      (s) =>
        run(
          startExpeditionBattle(marchDungeon(s, id, t, content), content, { recordEvents: false }),
        ).winner === "a",
    );
    if (r > best[1]) best = [t, r];
  }
  return best;
}

/** 전투 직전의 상태에서 싸우고 돌아온다. */
function fight(ready: GameState, content: Content): { state: GameState; won: boolean } {
  const result = run(startExpeditionBattle(ready, content, { recordEvents: false }));
  let s = must(resolveExpeditionBattle(ready, result, content));
  for (let i = 0; i < 30 && s.expeditions.some((e) => e.phase !== "done"); i += 1) {
    const phase = s.expeditions.find((e) => e.phase !== "done")!.phase;
    s = must(advanceWeek(s, phase === "siege" ? "retreat" : "continue", content));
  }
  return { state: s, won: result.winner === "a" };
}

function opening(seed: number, content: Content): { state: GameState; seasons: number } {
  let s = assignGenerals(autoPrologue(newGame(seed, content), content, PROLOGUE_TRIES), content);
  for (let season = 0; season < MAX_OPENING; season += 1) {
    if (s.lord.rank !== "ember") return { state: s, seasons: season };
    const now = s.clock.season;
    s = trainArmy(s, content);
    for (const id of ["ruinedWatch", "jackalDen"]) {
      if (s.clock.season !== now || s.decisionsLeft === 0) break;
      s = dungeon(s, id, content).state;
      if (id === "ruinedWatch" && s.clock.season === now) {
        const r = applyDecision(s, { kind: "scout", kingdomId: "edel", mode: "scout" }, content);
        if (r.ok) s = r.state;
      }
    }
    for (let i = 0; i < 3 && vanguardError(s) === undefined; i += 1) {
      const result = run(vanguardWith(s, counterTactic(s, "edel") ?? "home", content));
      s = must(resolveVanguard(s, result, content));
    }
    if (s.clock.season === now) s = endSeason(s, content);
  }
  return { state: s, seasons: MAX_OPENING };
}

function play(seed: number, content: Content, row: Row): void {
  const o = opening(seed, content);
  let s = o.state;
  row.games += 1;
  row.fiend.push(o.seasons);
  let firstWin = WATCH;
  let firstAny = WATCH;
  for (let k = 0; k < WATCH; k += 1) {
    const now = s.clock.season;
    s = trainArmy(assignGenerals(s, content), content);
    row.power[k]! += sortiePower(s, content);
    row.tribute[k]! += s.tribute;
    const nodes = mapView(s, content).nodes.filter((n) => n.locked === undefined);
    let kingdom: [string, number] = ["", 0];
    for (const n of nodes) {
      if (n.kind !== "kingdom" || n.territory !== undefined) continue;
      const r = rate(s, n.id, (c) => tryKingdom(c, n.id, "best", content));
      if (r > kingdom[1]) kingdom = [n.id, r];
    }
    let den: [string, TacticId, number] = ["", TACTIC_IDS[0]!, 0];
    for (const n of nodes) {
      if (n.kind !== "dungeon") continue;
      const [t, r] = dungeonRate(s, n.id, content);
      if (r > den[2]) den = [n.id, t, r];
    }
    row.best[k]! += kingdom[1];
    row.bestDungeon[k]! += den[2];
    if (kingdom[1] >= ATTACK) row.open[k]! += 1;
    else if (den[2] < ATTACK) row.idle[k]! += 1;
    if (kingdom[1] >= ATTACK) {
      const scouted = applyDecision(
        s,
        { kind: "scout", kingdomId: kingdom[0], mode: "scout" },
        content,
      );
      if (scouted.ok) s = scouted.state;
      const r = fight(marchKingdom(s, kingdom[0], "best", content), content);
      s = r.state;
      row.wars[1] += 1;
      if (r.won) {
        row.wars[0] += 1;
        if (firstWin === WATCH) {
          firstWin = k;
          row.firstTarget[kingdom[0]] = (row.firstTarget[kingdom[0]] ?? 0) + 1;
        }
        firstAny = Math.min(firstAny, k);
      }
    } else if (den[2] >= ATTACK) {
      const r = fight(marchDungeon(s, den[0], den[1], content), content);
      s = r.state;
      if (r.won) firstAny = Math.min(firstAny, k);
    }
    if (s.clock.season === now) s = endSeason(s, content);
  }
  row.firstWin.push(firstWin);
  row.firstAny.push(firstAny);
  row.level.push(s.lord.level);
}

function merge(a: Row, b: Row): Row {
  const sum = (x: number[], y: number[]) => x.map((v, i) => v + y[i]!);
  const firstTarget = { ...a.firstTarget };
  for (const [k, v] of Object.entries(b.firstTarget)) firstTarget[k] = (firstTarget[k] ?? 0) + v;
  return {
    games: a.games + b.games,
    fiend: [...a.fiend, ...b.fiend],
    firstWin: [...a.firstWin, ...b.firstWin],
    firstAny: [...a.firstAny, ...b.firstAny],
    best: sum(a.best, b.best),
    bestDungeon: sum(a.bestDungeon, b.bestDungeon),
    open: sum(a.open, b.open),
    idle: sum(a.idle, b.idle),
    power: sum(a.power, b.power),
    tribute: sum(a.tribute, b.tribute),
    wars: [a.wars[0] + b.wars[0], a.wars[1] + b.wars[1]],
    firstTarget,
    level: [...a.level, ...b.level],
  };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
}

function worker(spec: string): void {
  const [id, from, count] = spec.split(":");
  const content = gapContent(loadContent(), id!);
  const row = emptyRow();
  for (let i = 0; i < Number(count); i += 1) play(Number(from) + i, content, row);
  process.stdout.write(`\n@@ROW${JSON.stringify(row)}\n`);
}

function runWorker(spec: string): Promise<Row> {
  return new Promise((resolve, reject) => {
    const child = spawn("pnpm", ["exec", "vite-node", "tools/gap-lab.ts", "--", "--worker", spec], {
      shell: true,
      stdio: ["ignore", "pipe", "inherit"],
    });
    let buf = "";
    child.stdout.on("data", (d: Buffer) => {
      buf += d.toString("utf8");
    });
    child.on("close", (code) => {
      const line = buf.split("\n").find((l) => l.startsWith("@@ROW"));
      if (code !== 0 || line === undefined) reject(new Error(`worker ${spec} failed (${code})`));
      else resolve(JSON.parse(line.slice(5)) as Row);
    });
  });
}

function quantile(list: number[], q: number): number {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? NaN;
}

function report(label: string, r: Row): void {
  const pct = (x: number) => `${((x / r.games) * 100).toFixed(0)}%`.padStart(6);
  const avg = (x: number) => (x / r.games).toFixed(1).padStart(6);
  const line = (name: string, xs: number[], f: (x: number) => string) =>
    console.log(`  ${xs.map(f).join("")}  ${name}`);
  const within = (list: number[], k: number) => pct(list.filter((x) => x < k).length).trim();
  console.log(`\n===== ${label} (${r.games}판) =====`);
  console.log(
    `  흉마귀까지 중앙값 ${quantile(r.fiend, 0.5)}계절 · 왕국 첫 승리: 흉마귀가 된 첫 계절 ${within(r.firstWin, 1)}, 2계절 안 ${within(r.firstWin, 2)}, 4계절 안 ${within(r.firstWin, 4)}, 8계절 안 ${within(r.firstWin, 8)}, 중앙값 ${quantile(r.firstWin, 0.5) + 1}계절째`,
  );
  console.log(
    `  아무 승리나: 첫 계절 ${within(r.firstAny, 1)}, 2계절 안 ${within(r.firstAny, 2)} · 왕국전 ${r.wars[0]}/${r.wars[1]} · 첫 상대 ${JSON.stringify(r.firstTarget)} · 끝 레벨 ${(r.level.reduce((a, b) => a + b, 0) / r.games).toFixed(1)}`,
  );
  line("가장 쉬운 왕국의 승률", r.best, pct);
  line("가장 쉬운 던전의 승률", r.bestDungeon, pct);
  line("칠 만한 왕국이 있는 판", r.open, pct);
  line("칠 곳이 없는 판", r.idle, pct);
  line("출전 전력", r.power, avg);
  line("공물", r.tribute, avg);
}

async function main(): Promise<void> {
  const n = Number(arg("--n") ?? 100);
  const seed = Number(arg("--seed") ?? 1);
  const jobs = Number(arg("--jobs") ?? Math.max(1, cpus().length - 2));
  const only = arg("--only")?.split(",");
  const list = GAP_VARIANTS.filter((v) => only === undefined || only.includes(v.id));
  const chunk = Math.max(1, Math.ceil((n * list.length) / jobs / 3));
  const specs: string[] = [];
  for (const v of list) {
    for (let from = 0; from < n; from += chunk) {
      specs.push(`${v.id}:${seed + from}:${Math.min(chunk, n - from)}`);
    }
  }
  const rows = new Map<string, Row>(list.map((v) => [v.id, emptyRow()]));
  let next = 0;
  const lane = async () => {
    while (next < specs.length) {
      const spec = specs[next]!;
      next += 1;
      const row = await runWorker(spec);
      const id = spec.split(":")[0]!;
      rows.set(id, merge(rows.get(id)!, row));
    }
  };
  await Promise.all(Array.from({ length: jobs }, lane));
  for (const v of list) report(`${v.id}: ${v.label}`, rows.get(v.id)!);
}

const spec = arg("--worker");
if (spec === undefined) void main();
else worker(spec);
