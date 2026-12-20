import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { finishBattle, isFinished, stepRound } from "@engine/battle/simulate";
import type { BattleResult, BattleSession } from "@engine/battle/types";
import { assignGeneral } from "@game/barracks";
import {
  advanceWeek,
  battleExpedition,
  declareExpedition,
  resolveExpeditionBattle,
  setExpeditionFormation,
  startExpeditionBattle,
} from "@game/expedition";
import { assignFormation, TACTIC_IDS } from "@game/formation";
import { currentLevel } from "@game/intel";
import { bestAgainstSnapshot, counterTactic, tacticFormation } from "@game/intelPolicy";
import { activeGenerals } from "@game/generals";
import { newGame } from "@game/newGame";
import { resolvePrologue, startPrologueBattle } from "@game/prologue";
import type { Result } from "@game/result";
import { applyDecision, drillLimit, endSeason, setDrill } from "@game/season";
import type { GameState, TacticId } from "@game/types";
import { unitAbility } from "@game/units";
import { resolveVanguard, startVanguardBattle, vanguardError } from "@game/vanguard";

/**
 * 첫 30분 측정(개선 기획서 4절, T74). 캠페인 도입 3절이 권하는 대로 첫해를 진행한다.
 * 탈환전(이길 때까지) → 계절마다 변방 던전 두 곳과 에델 정찰 한 번 → 흉마귀가 되면 멈춘다.
 * 2계절에는 던전 뒤 선발대(T75)와 리포트가 가리키는 대응 전술로 이길 때까지(최대 3번) 싸운다.
 * 탈환 뒤 장군 둘을 배속하고, 배치는 자동 편성 그대로다(사람의 배치 실력은 재지 않는다).
 *
 *   pnpm opening-lab [--n 300] [--seed 1]
 *
 * 측정
 * - 흉마귀가 되는 계절, 그때까지의 전투 수와 던전 수, 던전별 승률(계절별), 전투 라운드.
 * - 실제 시간 추정: 전투는 잰 라운드 × 9초(기획서 13.5절의 8~10초), 화면 시간은 아래 SCREEN의 가정.
 * - 들개 굴의 승률: 전술을 바꿔 칠 때. 이웃 약소국 야전의 승률: 계절마다 그때의 군대로 친다고 가정한 값. 등급 제한만 풀고 사본에서 싸운다.
 *   기본 배치 / 등급 2의 자주 쓰는 전술에 맞선 전술 / 등급 3 사진에 맞춘 배치.
 * 흉마귀 레벨을 낮춘 가정(4, 3)도 같은 표로 낸다. 가정은 측정용이고 게임 규칙이 아니다.
 */

const SCOUT_TARGET = "edel";
/** 본거지와 길로 이어진 약소국. 흉마귀가 되면 처음 칠 수 있는 곳이다. */
const NEIGHBOURS = ["edel", "bern", "sael"] as const;
const HARD_DUNGEON = "jackalDen";
/** 자동 진행의 기본 전술(autoplay.ts)과 같다. */
const DEFAULT_TACTIC = "bulwark";
const MAX_SEASONS = 8;
const ROUND_SEC = 9;
/** 화면에서 쓰는 시간(초)의 가정. 캠페인 도입 2절의 예산을 나눈 값이다. */
const SCREEN = {
  newGame: 180,
  hostage: 120,
  /** 전투 하나의 선포·배치·결과. */
  perBattle: 100,
  /** 정산과 소식 60, 훈련 30, 정찰과 리포트 30. */
  perSeason: 120,
} as const;

type Plan = "fixed" | "counter" | "photo";
const PLANS: readonly Plan[] = ["fixed", "counter", "photo"];
const PLAN_LABEL: Record<Plan, string> = {
  fixed: "기본 배치",
  counter: "등급 2 대응 전술",
  photo: "등급 3 사진 배치",
};

interface Rate {
  won: number;
  n: number;
}

interface Row {
  fiend: number[];
  minutesToEdel: number[];
  dungeonsToFiend: number[];
  prologueTries: number[];
  rounds: number[];
  /** 던전 → 계절 → 승률. */
  dungeon: Record<string, Rate[]>;
  /** 「왕국 배치」 → 계절 첫머리에 그 왕국을 쳤을 때의 승률. */
  kingdom: Record<string, Rate[]>;
  /** 전술 → 계절 첫머리에 들개 굴을 쳤을 때의 승률. */
  den: Record<string, Rate[]>;
  /** 전술 → 선발대전의 첫 도전 승률. first는 리포트대로 맞선 실제 첫 도전. */
  vanguard: Record<string, Rate[]>;
}

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function run(session: BattleSession): BattleResult {
  while (!isFinished(session)) stepRound(session);
  return finishBattle(session);
}

function add(list: Rate[], i: number, won: boolean): void {
  const r = (list[i] ??= { won: 0, n: 0 });
  r.n += 1;
  if (won) r.won += 1;
}

function toBattle(state: GameState, content: Content): GameState {
  let next = state;
  for (let i = 0; i < 30 && battleExpedition(next) === undefined; i += 1) {
    next = must(advanceWeek(next, "continue", content));
  }
  return next;
}

/** 본거지 편성 그대로 던전을 친다. 이기고 지고와 관계없이 돌아올 때까지. */
function dungeon(state: GameState, id: string, content: Content) {
  const f = state.player.formation;
  const cells = Object.values(f.cells) as string[];
  let next = must(declareExpedition(state, { kind: "dungeon", id }, cells, f.reserves, content));
  next = toBattle(next, content);
  const result = run(startExpeditionBattle(next, content, { recordEvents: false }));
  next = must(resolveExpeditionBattle(next, result, content));
  for (let i = 0; i < 30 && next.expeditions.some((e) => e.phase !== "done"); i += 1) {
    next = must(advanceWeek(next, "continue", content));
  }
  return { state: next, result };
}

/** 놀고 있는 장군을 출전 부대 중 능력이 높은 부대에 배속한다. */
function assignGenerals(state: GameState, content: Content): GameState {
  let next = state;
  const fielded = new Set(Object.values(state.player.formation.cells));
  const free = state.player.units
    .filter((u) => fielded.has(u.id) && u.generalId === undefined)
    .sort((a, b) => unitAbility(b, content) - unitAbility(a, content) || a.id.localeCompare(b.id));
  for (const g of activeGenerals(state.player.generals)) {
    if (state.player.units.some((u) => u.generalId === g.id)) continue;
    const u = free.shift();
    if (u === undefined) break;
    const r = assignGeneral(next, u.id, g.id, content);
    if (r.ok) next = r.state;
  }
  return next;
}

/** 들개 굴을 그 전술로 친다고 가정한다(사본). */
function tryDen(state: GameState, tactic: TacticId, content: Content): boolean {
  const f = state.player.formation;
  const cells = Object.values(f.cells) as string[];
  const target = { kind: "dungeon", id: HARD_DUNGEON } as const;
  let s = structuredClone(state);
  s.lord.rank = "ember";
  s = toBattle(must(declareExpedition(s, target, cells, f.reserves, content)), content);
  const t = tacticFormation(s, tactic, content);
  s = must(setExpeditionFormation(s, t.cells, t.reserves, content));
  return run(startExpeditionBattle(s, content, { recordEvents: false })).winner === "a";
}

/** 지금 군대로 이웃 왕국을 친다고 가정한다. 사본에서 등급만 흉마귀로 둔다. 실제 판은 그대로다. */
function tryKingdom(state: GameState, id: string, plan: Plan, content: Content): boolean {
  let s = structuredClone(state);
  s.lord.rank = "fiend";
  s.decisionsLeft = 3;
  const f = s.player.formation;
  const cells = Object.values(f.cells) as string[];
  if (plan === "counter" && currentLevel(s, id) < 2) {
    s = must(applyDecision(s, { kind: "scout", kingdomId: id, mode: "scout" }, content));
  }
  s = must(declareExpedition(s, { kind: "kingdom", id }, cells, f.reserves, content));
  s = toBattle(s, content);
  let tactic = tacticFormation(s, DEFAULT_TACTIC, content);
  if (plan === "counter") {
    const t = counterTactic(s, id);
    if (t !== undefined) tactic = tacticFormation(s, t, content);
  }
  if (plan === "photo") {
    const c = advanceWeek(s, "confirmScout", content);
    if (c.ok) s = c.state;
    const r = s.intel[id];
    if (r !== undefined && r.takenLevel >= 3 && r.snapshot.level === 3) {
      tactic = bestAgainstSnapshot(s, r.snapshot, content).formation;
    }
  }
  s = must(setExpeditionFormation(s, tactic.cells, tactic.reserves, content));
  return run(startExpeditionBattle(s, content, { recordEvents: false })).winner === "a";
}

/** 그 전술(home은 본거지 편성 그대로)로 선발대전을 연다. */
function vanguardWith(state: GameState, tactic: TacticId | "home", content: Content) {
  const s = structuredClone(state);
  if (tactic !== "home") s.player.formation = assignFormation(s.player.units, tactic, content);
  return startVanguardBattle(s, content, { recordEvents: false });
}

function play(seed: number, content: Content, row: Row, rates: boolean): void {
  let s = newGame(seed, content);
  let seconds = SCREEN.newGame + SCREEN.hostage;
  let tries = 0;
  while (s.prologue !== undefined) {
    const result = run(startPrologueBattle(s, content, { recordEvents: false }));
    s = must(resolvePrologue(s, result, content));
    tries += 1;
    seconds += result.endRound * ROUND_SEC + SCREEN.perBattle;
    row.rounds.push(result.endRound);
  }
  row.prologueTries.push(tries);
  s = assignGenerals(s, content);
  let dungeons = 0;
  for (let season = 0; season < MAX_SEASONS; season += 1) {
    if (rates && season < 5) {
      for (const id of NEIGHBOURS) {
        for (const p of PLANS) {
          add((row.kingdom[`${id} ${p}`] ??= []), season, tryKingdom(s, id, p, content));
        }
      }
      for (const t of TACTIC_IDS) add((row.den[t] ??= []), season, tryDen(s, t, content));
    }
    if (s.lord.rank !== "ember") {
      row.fiend.push(season);
      row.minutesToEdel.push(seconds / 60);
      row.dungeonsToFiend.push(dungeons);
      return;
    }
    const year = s.clock.season;
    // 2계절부터 훈련 방침(캠페인 도입의 안내 trainingPolicy): 출전 부대 중 연대가 낮은 부대를 편성 훈련.
    if (season > 0) {
      const fielded = new Set(Object.values(s.player.formation.cells));
      const low = s.player.units
        .filter((u) => fielded.has(u.id))
        .sort((a, b) => a.cohesion - b.cohesion || a.id.localeCompare(b.id))
        .slice(0, drillLimit(s, content));
      for (const u of low) {
        const d = setDrill(s, u.id, "formation", content);
        if (d.ok) s = d.state;
      }
    }
    for (const id of ["ruinedWatch", "jackalDen"]) {
      if (s.clock.season !== year) break;
      const r = dungeon(s, id, content);
      add((row.dungeon[id] ??= []), season, r.result.winner === "a");
      s = r.state;
      dungeons += 1;
      seconds += r.result.endRound * ROUND_SEC + SCREEN.perBattle;
      row.rounds.push(r.result.endRound);
      if (id === "ruinedWatch" && s.clock.season === year) {
        const scout = applyDecision(
          s,
          { kind: "scout", kingdomId: SCOUT_TARGET, mode: "scout" },
          content,
        );
        if (scout.ok) s = scout.state;
      }
    }
    for (let i = 0; i < 3 && vanguardError(s) === undefined; i += 1) {
      for (const t of ["home", ...TACTIC_IDS] as const) {
        if (i === 0 && rates)
          add((row.vanguard[t] ??= []), 0, run(vanguardWith(s, t, content)).winner === "a");
      }
      const t = counterTactic(s, SCOUT_TARGET) ?? "home";
      if (i === 0) add((row.vanguard.first ??= []), 0, false);
      const session = vanguardWith(s, t, content);
      const result = run(session);
      if (i === 0 && result.winner === "a") row.vanguard.first![0]!.won += 1;
      s = must(resolveVanguard(s, result, content));
      seconds += result.endRound * ROUND_SEC + SCREEN.perBattle;
    }
    if (s.clock.season === year) s = endSeason(s, content);
    seconds += SCREEN.perSeason;
  }
}

/** 흉마귀 레벨만 바꾼 사본. */
function withFiendLevel(base: Content, level: number): Content {
  const c = structuredClone(base);
  c.campaign.levels.ranks.find((r) => r.id === "fiend")!.level = level;
  return c;
}

function quantile(list: number[], q: number): number {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? NaN;
}

function pct(r: Rate | undefined): string {
  return (r === undefined ? "—" : `${((r.won / r.n) * 100).toFixed(0)}% (${r.n})`).padStart(12);
}

function mean(list: number[]): number {
  return list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
}

function print(label: string, row: Row, n: number): void {
  console.log(`\n===== ${label} =====`);
  console.log(
    `흉마귀가 열리는 때: ${[1, 2, 3, 4, 5, 6, 7]
      .map(
        (k) => `${k}계절 뒤 ${((row.fiend.filter((x) => x === k).length / n) * 100).toFixed(0)}%`,
      )
      .join(" · ")} · ${MAX_SEASONS}계절 안에 못 닿음 ${n - row.fiend.length}판`,
  );
  console.log(
    `에델을 칠 수 있을 때까지(추정): 중앙값 ${quantile(row.minutesToEdel, 0.5).toFixed(0)}분, 빠른 10% ${quantile(row.minutesToEdel, 0.1).toFixed(0)}분, 느린 10% ${quantile(row.minutesToEdel, 0.9).toFixed(0)}분`,
  );
  console.log(
    `그때까지 던전 전투 ${mean(row.dungeonsToFiend).toFixed(1)}번, 탈환전 시도 ${mean(row.prologueTries).toFixed(2)}번, 전투당 ${mean(row.rounds).toFixed(1)}라운드`,
  );
  console.log("던전 승률(계절별)");
  for (const [id, list] of Object.entries(row.dungeon)) {
    console.log(`  ${id.padEnd(12)}${[0, 1, 2, 3].map((i) => pct(list[i])).join("")}`);
  }
  console.log(
    `선발대전 첫 도전 승률: ${Object.entries(row.vanguard)
      .map(([t, r]) => `${t} ${pct(r[0]).trim()}`)
      .join(" · ")}`,
  );
  if (Object.keys(row.den).length === 0) return;
  console.log("그 계절 첫머리에 들개 굴을 전술을 골라 친다면(승률, 1~5계절)");
  for (const t of TACTIC_IDS) {
    console.log(`  ${[0, 1, 2, 3, 4].map((i) => pct(row.den[t]?.[i])).join("")}  ${t}`);
  }
  console.log("그 계절 첫머리에 왕국을 친다면(승률, 1~5계절)");
  for (const id of NEIGHBOURS) {
    for (const p of PLANS) {
      const list = row.kingdom[`${id} ${p}`];
      console.log(
        `  ${[0, 1, 2, 3, 4].map((i) => pct(list?.[i])).join("")}  ${id} ${PLAN_LABEL[p]}`,
      );
    }
  }
}

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(name);
  return i < 0 ? fallback : Number(process.argv[i + 1]);
}

const n = arg("--n", 300);
const first = arg("--seed", 1);
const base = loadContent();
const now = base.campaign.levels.ranks.find((r) => r.id === "fiend")!.level;
for (const level of [now, now - 1, now - 2]) {
  const content = level === now ? base : withFiendLevel(base, level);
  const row: Row = {
    fiend: [],
    minutesToEdel: [],
    dungeonsToFiend: [],
    prologueTries: [],
    rounds: [],
    dungeon: {},
    kingdom: {},
    den: {},
    vanguard: {},
  };
  for (let i = 0; i < n; i += 1) play(first + i, content, row, level === now);
  print(level === now ? `지금 (흉마귀 레벨 ${level})` : `가정: 흉마귀 레벨 ${level}`, row, n);
}
