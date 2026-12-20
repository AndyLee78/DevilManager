import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import type { AutoFamily } from "@game/autoFamily";
import { autoSeason, type AutoPolicy } from "@game/autoplay";
import { sortiePower, type AutoCouncil, type AutoGrowth } from "@game/autoWorld";
import { mapView } from "@game/forecast";
import { activeGenerals } from "@game/generals";
import { generalSlots, rankAtLeast } from "@game/levels";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import type { GameState, GeneralState } from "@game/types";

/**
 * 월드 측정(5단계 T60). 같은 시드의 새 게임을 월드 방침마다 25년(100계절)씩 돌린다.
 * 군사 방침은 모두 「속국 위주」(conquestVassal), 가문 방침은 교육 집중이다. 월드 방침은
 * src/game/autoWorld.ts다(성장: 병영 위주/시장 위주, 평의회: 따름/무시, 망명 장군 영입).
 *
 *   pnpm world-lab [--n 300] [--years 25] [--seed 1] [--jobs 6]
 *
 * 구성마다 시드를 나눠 자식 프로세스(--worker)로 돌리고, 부모가 합쳐 표를 찍는다.
 *
 * 측정(작업 지시서 5단계 T60)
 * - 시장 대 병영: 5·10·20년 차 출전 전력(출전 11개 평균 유효 능력 = 능력 × 연대 반영).
 * - 장군 공백: 현역 장군 < 장군 슬롯인 계절의 비율, 연차별 출신별 현역 장군 수.
 * - 평의회: 과제 따름 / 무시의 연차별 레벨과 20년 차 차이.
 * - 칠 곳: 계절 첫머리에 선포할 수 있는 왕국(영지 아님, 잠김 없음)도, 보상(공물 > 0)이 남은
 *   던전(잠김 없음)도 없는 계절의 비율.
 * - 공성: 공성 성공률, 야전 뒤 왕국에 남은 부대 수별 성공률(Q-023 (3)).
 * - 반란: 주둔 전투 승률, 불만 구간별(Q-023 (5)).
 * - 혈통: 구애·85 − 볼모·40 성년 자식 평균 능력 차(목표 11~13, Q-038).
 * - 등급: 상급 악마 도달 연차(21장: 12년 차 안팎).
 *
 * 검증 문장 2·4와 혈통 격차는 탈환 공주가 없는 판으로 판정한다(Q-030). 있는 판도 함께 낸다.
 * 거짓이면 실패로 끝내지 않고 docs/질문.md에 기록한다. 계수는 기획 쪽이 정한다.
 */

interface Options {
  n: number;
  years: number;
  seed: number;
  jobs: number;
  worker?: string;
  /** 돌릴 구성 key(쉼표). 없으면 전부. */
  only?: string[];
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    n: 300,
    years: 25,
    seed: 1,
    jobs: Math.max(1, Math.min(8, cpus().length - 2)),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const next = argv[i + 1];
    if (next === undefined) continue;
    if (argv[i] === "--n") options.n = Number(next);
    else if (argv[i] === "--years") options.years = Number(next);
    else if (argv[i] === "--seed") options.seed = Number(next);
    else if (argv[i] === "--jobs") options.jobs = Number(next);
    else if (argv[i] === "--worker") options.worker = next;
    else if (argv[i] === "--only") options.only = next.split(",");
    else continue;
    i += 1;
  }
  return options;
}

const MILITARY: AutoPolicy = "conquestVassal";
const SEASONS_PER_YEAR = 4;
const PROLOGUE_TRIES = 20;
/** 자식 프로세스 하나가 맡는 시드 수. */
const CHUNK = 50;
const ORIGINS: readonly GeneralState["origin"][] = [
  "retainer",
  "surrendered",
  "awakened",
  "family",
  "exile",
];
const ORIGIN_LABEL: Record<GeneralState["origin"], string> = {
  retainer: "가신",
  surrendered: "투항",
  awakened: "각성",
  exile: "망명",
  family: "가문",
};
const POWER_YEARS = [5, 10, 15, 20, 25] as const;
const REPORT_YEARS = [1, 5, 10, 15, 20, 25] as const;
/** 검증 문장 3의 비교 연차와 범위. */
const COUNCIL_YEAR = 20;
const COUNCIL_GAP = [6, 10] as const;
const EMPTY_MAX = 0.5;
const NO_TARGET_MAX = 0.1;
const LINEAGE_GAP = [11, 13] as const;

interface Config {
  key: string;
  label: string;
  growth: AutoGrowth;
  council: AutoCouncil;
  family: AutoFamily;
  /** 속국마다 주둔 부대 수를 상한(conquest.maxGarrison)까지 채운다. 없으면 자동 방침 기본. */
  fullGarrison?: boolean;
  /**
   * 평의회를 줄인 가정(C-4). seasonTasks: 계절 과제와 신임만 없다(연간 과제와 특전은 남는다). all: 평의회가 없다.
   * 게임 규칙이 아니라 측정용이다. 과제를 비우고 신임을 시작값에 묶는다.
   */
  councilCut?: "seasonTasks" | "all";
  keep: boolean;
}

const BASE: readonly Omit<Config, "keep">[] = [
  {
    key: "base",
    label: "병영·평의회 따름·구애85",
    growth: "barracks",
    council: "follow",
    family: "courtship85",
  },
  {
    key: "market",
    label: "시장·평의회 따름·구애85",
    growth: "market",
    council: "follow",
    family: "courtship85",
  },
  {
    key: "ignore",
    label: "병영·평의회 무시·구애85",
    growth: "barracks",
    council: "ignore",
    family: "courtship85",
  },
  {
    key: "h40",
    label: "병영·평의회 따름·볼모40",
    growth: "barracks",
    council: "follow",
    family: "hostage40",
  },
  {
    key: "g5",
    label: "병영·따름·구애85·주둔 상한",
    growth: "barracks",
    council: "follow",
    family: "courtship85",
    fullGarrison: true,
  },
  {
    key: "annual",
    label: "병영·연간 과제만·구애85",
    growth: "barracks",
    council: "follow",
    family: "courtship85",
    councilCut: "seasonTasks",
  },
  {
    key: "none",
    label: "병영·평의회 없음·구애85",
    growth: "barracks",
    council: "ignore",
    family: "courtship85",
    councilCut: "all",
  },
];

const CONFIGS: readonly Config[] = [false, true].flatMap((keep) =>
  BASE.map((c) => ({ ...c, key: `${c.key}${keep ? "+p" : ""}`, keep })),
);

/** 자식 프로세스가 돌려주는 날값. 합치기 쉽게 배열과 합만 둔다. */
interface Row {
  games: number;
  seasons: number;
  emptySeasons: number;
  noTargetSeasons: number;
  /** 연차 → 판마다의 출전 전력. */
  power: Record<number, number[]>;
  /** 연차 → 판마다의 레벨. */
  level: Record<number, number[]>;
  /** 연차 → 출신 → 현역 장군 수 합. */
  origins: Record<number, Record<string, number>>;
  /** [야전 뒤 왕국에 남은 부대 수, 이김 1/짐 0]. */
  sieges: [number, number][];
  /** [불만, 이김 1/짐 0]. */
  rebellions: [number, number][];
  grown: number[];
  /** 상급 악마 도달 시점(흐른 햇수). 못 닿은 판은 없다. */
  arch: number[];
  /** 등급 → 도달 시점(흐른 햇수). 못 닿은 판은 없다. */
  ranks: Record<string, number[]>;
  /** 이룬 과제 수 합과 고른 연간 과제 수 합. */
  council: { season: number; annual: number; annualTried: number };
  ms: number;
}

function emptyRow(): Row {
  return {
    games: 0,
    seasons: 0,
    emptySeasons: 0,
    noTargetSeasons: 0,
    power: {},
    level: {},
    origins: {},
    sieges: [],
    rebellions: [],
    grown: [],
    arch: [],
    ranks: {},
    council: { season: 0, annual: 0, annualTried: 0 },
    ms: 0,
  };
}

function merge(a: Row, b: Row): Row {
  const cat = (x: Record<number, number[]>, y: Record<number, number[]>) => {
    const out: Record<number, number[]> = { ...x };
    for (const [k, v] of Object.entries(y)) out[Number(k)] = [...(out[Number(k)] ?? []), ...v];
    return out;
  };
  const origins: Record<number, Record<string, number>> = structuredClone(a.origins);
  for (const [year, c] of Object.entries(b.origins)) {
    const into = (origins[Number(year)] ??= {});
    for (const [o, n] of Object.entries(c)) into[o] = (into[o] ?? 0) + n;
  }
  const ranks: Record<string, number[]> = { ...a.ranks };
  for (const [k, v] of Object.entries(b.ranks)) ranks[k] = [...(ranks[k] ?? []), ...v];
  return {
    ranks,
    council: {
      season: a.council.season + b.council.season,
      annual: a.council.annual + b.council.annual,
      annualTried: a.council.annualTried + b.council.annualTried,
    },
    games: a.games + b.games,
    seasons: a.seasons + b.seasons,
    emptySeasons: a.emptySeasons + b.emptySeasons,
    noTargetSeasons: a.noTargetSeasons + b.noTargetSeasons,
    power: cat(a.power, b.power),
    level: cat(a.level, b.level),
    origins,
    sieges: [...a.sieges, ...b.sieges],
    rebellions: [...a.rebellions, ...b.rebellions],
    grown: [...a.grown, ...b.grown],
    arch: [...a.arch, ...b.arch],
    ms: a.ms + b.ms,
  };
}

function startState(seed: number, keep: boolean, content: Content): GameState {
  const g = newGame(seed, content);
  if (keep) return autoPrologue(g, content, PROLOGUE_TRIES);
  delete g.prologue;
  return g;
}

/** 선포할 수 있는 왕국도, 보상이 남은 던전도 없는가(검증 문장 4). */
function noTarget(state: GameState, content: Content): boolean {
  return !mapView(state, content).nodes.some((n) => {
    if (n.locked !== undefined) return false;
    if (n.kind === "kingdom") return n.territory === undefined && !n.foughtThisSeason;
    if (n.kind !== "dungeon" || n.rewardedThisSeason) return false;
    const d = content.dungeons.find((x) => x.id === n.id);
    return d !== undefined && d.reward.tribute > 0;
  });
}

/** councilCut의 과제를 비운다. 계절마다 새 과제가 뽑히므로 계절 첫머리마다 부른다. */
function cutCouncil(state: GameState, cfg: Config): GameState {
  if (cfg.councilCut === undefined) return state;
  const next = structuredClone(state);
  next.council.season = null;
  if (cfg.councilCut === "all") next.council.offer = [];
  return next;
}

/** councilCut이면 연간 과제가 신임을 움직이지 않는다(감찰관도, 신임 80의 추가 선택도 없다). */
function cutTrust(cfg: Config, content: Content): Content {
  if (cfg.councilCut === undefined) return content;
  const next = structuredClone(content);
  next.campaign.council.annual.trust = 0;
  next.campaign.council.annual.failTrust = 0;
  return next;
}

function runOne(row: Row, seed: number, years: number, cfg: Config, base: Content): void {
  const content = cutTrust(cfg, base);
  const fam = { family: cfg.family, education: "focus" } as const;
  const world = {
    growth: cfg.growth,
    council: cfg.council,
    exiles: true,
    ...(cfg.fullGarrison === true ? { garrison: content.campaign.conquest.maxGarrison } : {}),
  };
  let state = startState(seed, cfg.keep, content);
  let arch = false;
  let { rank } = state.lord;
  const total = years * SEASONS_PER_YEAR;
  row.games += 1;
  for (let i = 0; i < total; i += 1) {
    state = cutCouncil(state, cfg);
    if (noTarget(state, content)) row.noTargetSeasons += 1;
    const r = autoSeason(state, MILITARY, content, fam, world);
    state = r.state;
    row.seasons += 1;
    for (const l of state.council.last) {
      if (l.kind === "annual") row.council.annualTried += 1;
      if (l.done) row.council[l.kind] += 1;
    }
    if (state.lord.rank !== rank) {
      rank = state.lord.rank;
      (row.ranks[rank] ??= []).push((i + 1) / SEASONS_PER_YEAR);
    }
    if (activeGenerals(state.player.generals).length < generalSlots(state, content)) {
      row.emptySeasons += 1;
    }
    row.grown.push(...r.summary.family.grown.map((g) => g.avg));
    for (const b of r.summary.battles) {
      if (b.siege !== undefined) row.sieges.push([b.siege.kingdomLeft, b.won ? 1 : 0]);
    }
    for (const b of r.summary.rebellionBattles) row.rebellions.push([b.unrest, b.won ? 1 : 0]);
    if (!arch && rankAtLeast(state.lord.rank, "archdemon", content)) {
      arch = true;
      row.arch.push((i + 1) / SEASONS_PER_YEAR);
    }
    if ((i + 1) % SEASONS_PER_YEAR === 0) {
      const year = (i + 1) / SEASONS_PER_YEAR;
      (row.power[year] ??= []).push(sortiePower(state, content));
      (row.level[year] ??= []).push(state.lord.level);
      const c = (row.origins[year] ??= {});
      for (const g of activeGenerals(state.player.generals)) c[g.origin] = (c[g.origin] ?? 0) + 1;
    }
  }
}

/** 자식 프로세스: --worker key:from:count */
function worker(spec: string, o: Options): void {
  const [key, from, count] = spec.split(":");
  const cfg = CONFIGS.find((c) => c.key === key);
  if (cfg === undefined) throw new Error(`unknown config ${key}`);
  const content = loadContent();
  const row = emptyRow();
  const t0 = performance.now();
  for (let i = 0; i < Number(count); i += 1) runOne(row, Number(from) + i, o.years, cfg, content);
  row.ms = performance.now() - t0;
  process.stdout.write(`\n@@ROW${JSON.stringify(row)}\n`);
}

function runWorker(spec: string, o: Options): Promise<Row> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "pnpm",
      [
        "exec",
        "vite-node",
        "tools/world-lab.ts",
        "--",
        "--worker",
        spec,
        "--years",
        String(o.years),
      ],
      { shell: true, stdio: ["ignore", "pipe", "inherit"] },
    );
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

async function measureAll(o: Options): Promise<Map<string, Row>> {
  const specs: string[] = [];
  const cfgs = CONFIGS.filter((c) => o.only === undefined || o.only.includes(c.key));
  // 동시 수보다 묶음이 적으면 묶음을 잘게 나눈다.
  const chunk = Math.max(1, Math.min(CHUNK, Math.ceil((o.n * cfgs.length) / o.jobs)));
  for (const cfg of cfgs) {
    for (let from = 0; from < o.n; from += chunk) {
      specs.push(`${cfg.key}:${o.seed + from}:${Math.min(chunk, o.n - from)}`);
    }
  }
  const rows = new Map<string, Row>(CONFIGS.map((c) => [c.key, emptyRow()]));
  let next = 0;
  let done = 0;
  const t0 = performance.now();
  async function lane(): Promise<void> {
    while (next < specs.length) {
      const spec = specs[next]!;
      next += 1;
      const row = await runWorker(spec, o);
      const key = spec.split(":")[0]!;
      rows.set(key, merge(rows.get(key)!, row));
      done += 1;
      process.stderr.write(
        `  ${done}/${specs.length} ${spec} (${((performance.now() - t0) / 1000).toFixed(0)}s)\n`,
      );
    }
  }
  await Promise.all(Array.from({ length: o.jobs }, () => lane()));
  return rows;
}

function mean(xs: readonly number[] | undefined): number | undefined {
  return xs === undefined || xs.length === 0
    ? undefined
    : xs.reduce((a, b) => a + b, 0) / xs.length;
}

function median(xs: readonly number[]): number | undefined {
  if (xs.length === 0) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function num(x: number | undefined, digits = 1): string {
  return x === undefined ? "—" : x.toFixed(digits);
}

function pct(a: number, b: number): string {
  return b === 0 ? "—" : `${((a / b) * 100).toFixed(1)}%`;
}

function diff(a: number | undefined, b: number | undefined): number | undefined {
  return a === undefined || b === undefined ? undefined : a - b;
}

function winRate(xs: readonly [number, number][]): string {
  return `${pct(
    xs.reduce((s, x) => s + x[1], 0),
    xs.length,
  )} (${xs.length})`;
}

interface Verdict {
  powerY5: { market?: number; barracks?: number };
  powerY10: { market?: number; barracks?: number };
  empty?: number;
  councilGap?: number;
  noTarget?: number;
  lineage?: number;
}

function report(o: Options, rows: Map<string, Row>, keep: boolean): Verdict {
  const out = process.stdout;
  const sfx = keep ? "+p" : "";
  const row = (key: string) => rows.get(`${key}${sfx}`)!;
  const keys = BASE.map((c) => c.key).filter((k) => row(k).games > 0);
  const label = (key: string) => CONFIGS.find((c) => c.key === `${key}${sfx}`)!.label;
  out.write(`\n===== ${keep ? "탈환 공주 있음" : "탈환 공주 없음"} =====\n`);
  for (const key of keys) {
    out.write(`  ${label(key)}: ${row(key).games}판, CPU ${(row(key).ms / 1000).toFixed(0)}s\n`);
  }

  out.write("\n시장 대 병영: 출전 전력(출전 11개 평균 유효 능력)\n");
  out.write(`${"방침".padEnd(22)}${POWER_YEARS.map((y) => `${y}년`.padStart(8)).join("")}\n`);
  for (const key of ["base", "market", "ignore", "annual", "none"]) {
    out.write(
      `${label(key).padEnd(22)}${POWER_YEARS.map((y) => num(mean(row(key).power[y])).padStart(9)).join("")}\n`,
    );
  }

  out.write("\n장군 공백(현역 장군 < 장군 슬롯인 계절)\n");
  for (const key of keys) {
    const r = row(key);
    out.write(`${label(key).padEnd(22)}${pct(r.emptySeasons, r.seasons).padStart(8)}\n`);
  }
  out.write(`\n출신별 현역 장군 수(판 평균, 연차 끝) — ${label("base")}\n`);
  out.write(
    `${"연차".padEnd(6)}${ORIGINS.map((x) => ORIGIN_LABEL[x].padStart(7)).join("")}${"합".padStart(7)}\n`,
  );
  for (const year of REPORT_YEARS) {
    if (year > o.years) continue;
    const c = row("base").origins[year] ?? {};
    const g = row("base").games;
    const total = ORIGINS.reduce((s, x) => s + (c[x] ?? 0), 0);
    out.write(
      `${`${year}년`.padEnd(6)}${ORIGINS.map((x) => ((c[x] ?? 0) / g).toFixed(2).padStart(8)).join("")}${(total / g).toFixed(2).padStart(8)}\n`,
    );
  }

  out.write("\n평의회: 연차별 레벨(판 평균)\n");
  out.write(`${"방침".padEnd(22)}${REPORT_YEARS.map((y) => `${y}년`.padStart(7)).join("")}\n`);
  for (const key of ["base", "ignore", "annual", "none"]) {
    out.write(
      `${label(key).padEnd(22)}${REPORT_YEARS.map((y) => num(mean(row(key).level[y])).padStart(8)).join("")}\n`,
    );
  }
  const councilGap = diff(
    mean(row("base").level[COUNCIL_YEAR]),
    mean(row("ignore").level[COUNCIL_YEAR]),
  );
  out.write(`${COUNCIL_YEAR}년 차 레벨 차(따름 − 무시): ${num(councilGap)}\n`);

  out.write("\n평의회: 판마다 이룬 과제(계절 · 연간 이룸/고름)\n");
  for (const key of keys) {
    const { games, council: c } = row(key);
    out.write(
      `${label(key).padEnd(22)}${num(c.season / games).padStart(7)}${num(c.annual / games).padStart(8)} / ${num(c.annualTried / games)}\n`,
    );
  }
  out.write("\n등급 도달 연차(중앙값, 괄호는 도달한 판)\n");
  for (const key of keys) {
    const { games, ranks } = row(key);
    const cells = Object.entries(ranks).map(
      ([id, xs]) => `${id} ${num(median(xs), 2)} (${pct(xs.length, games)})`,
    );
    out.write(`${label(key).padEnd(22)} ${cells.join("  ")}\n`);
  }

  out.write("\n칠 곳이 없는 계절(계절 첫머리)\n");
  for (const key of keys) {
    const r = row(key);
    out.write(`${label(key).padEnd(22)}${pct(r.noTargetSeasons, r.seasons).padStart(8)}\n`);
  }

  const sieges = keys.flatMap((k) => row(k).sieges);
  out.write(`\n공성(구성 합): 성공률 ${winRate(sieges)}\n`);
  out.write("야전 뒤 왕국에 남은 부대 수별\n");
  const siegeBands: [string, number, number][] = [
    ["0~2", 0, 2],
    ["3~5", 3, 5],
    ["6~8", 6, 8],
    ["9~11", 9, 11],
    ["12+", 12, Infinity],
  ];
  for (const [name, lo, hi] of siegeBands) {
    out.write(`  ${name.padEnd(6)}${winRate(sieges.filter((s) => s[0] >= lo && s[0] <= hi))}\n`);
  }

  const unrestBands: [string, number, number][] = [
    ["70~79", 70, 79],
    ["80~89", 80, 89],
    ["90~100", 90, 100],
  ];
  out.write("\n반란 주둔 전투 승률(판수)\n");
  out.write(
    `${"방침".padEnd(22)}${"전체".padStart(14)}${unrestBands.map((b) => `불만 ${b[0]}`.padStart(16)).join("")}\n`,
  );
  for (const key of keys) {
    const rebels = row(key).rebellions;
    out.write(
      `${label(key).padEnd(22)}${winRate(rebels).padStart(15)}${unrestBands.map(([, lo, hi]) => winRate(rebels.filter((s) => s[0] >= lo && s[0] <= hi)).padStart(17)).join("")}\n`,
    );
  }

  const c85 = mean(row("base").grown);
  const h40 = mean(row("h40").grown);
  const lineage = diff(c85, h40);
  out.write(
    `\n혈통: 구애·85 ${num(c85)} (${row("base").grown.length}명) − 볼모·40 ${num(h40)} (${row("h40").grown.length}명) = ${num(lineage)} (목표 ${LINEAGE_GAP[0]}~${LINEAGE_GAP[1]})\n`,
  );

  out.write("\n등급: 상급 악마 도달 연차(중앙값 · 평균 · 도달한 판)\n");
  for (const key of keys) {
    const r = row(key);
    out.write(
      `${label(key).padEnd(22)}${num(median(r.arch)).padStart(6)}${num(mean(r.arch)).padStart(7)}${pct(r.arch.length, r.games).padStart(9)}\n`,
    );
  }

  return {
    powerY5: { market: mean(row("market").power[5]), barracks: mean(row("base").power[5]) },
    powerY10: { market: mean(row("market").power[10]), barracks: mean(row("base").power[10]) },
    empty: ratio(row("base").emptySeasons, row("base").seasons),
    councilGap,
    noTarget: ratio(row("base").noTargetSeasons, row("base").seasons),
    lineage,
  };
}

function ratio(a: number, b: number): number | undefined {
  return b === 0 ? undefined : a / b;
}

function gt(a: number | undefined, b: number | undefined): boolean {
  return a !== undefined && b !== undefined && a > b;
}

function verdicts(v: Verdict): [string, boolean, string][] {
  return [
    [
      "1. 시장은 빠르지만 정석을 이기지 못한다",
      gt(v.powerY10.barracks, v.powerY10.market) && gt(v.powerY5.market, v.powerY5.barracks),
      `10년 병영 ${num(v.powerY10.barracks)} / 시장 ${num(v.powerY10.market)}, 5년 시장 ${num(v.powerY5.market)} / 병영 ${num(v.powerY5.barracks)}`,
    ],
    [
      "2. 장군 공백은 공급원이 메운다",
      v.empty !== undefined && v.empty < EMPTY_MAX,
      `공백 ${pct(v.empty ?? 0, v.empty === undefined ? 0 : 1)}`,
    ],
    [
      "3. 평의회는 방향을 준다",
      v.councilGap !== undefined &&
        v.councilGap >= COUNCIL_GAP[0] &&
        v.councilGap <= COUNCIL_GAP[1],
      `레벨 차 ${num(v.councilGap)} (목표 ${COUNCIL_GAP[0]}~${COUNCIL_GAP[1]})`,
    ],
    [
      "4. 첫 플레이는 칠 곳이 마르지 않는다",
      v.noTarget !== undefined && v.noTarget < NO_TARGET_MAX,
      `없는 계절 ${pct(v.noTarget ?? 0, v.noTarget === undefined ? 0 : 1)}`,
    ],
    [
      "혈통 격차(4단계)",
      v.lineage !== undefined && v.lineage >= LINEAGE_GAP[0] && v.lineage <= LINEAGE_GAP[1],
      `차 ${num(v.lineage)}`,
    ],
  ];
}

async function main(): Promise<void> {
  const o = parseArgs(process.argv.slice(2));
  if (o.worker !== undefined) {
    worker(o.worker, o);
    return;
  }
  process.stdout.write(
    `월드 측정: ${o.n}판 × ${CONFIGS.length}구성, ${o.years}년, 시드 ${o.seed}~, 동시 ${o.jobs}\n`,
  );
  const rows = await measureAll(o);
  const none = report(o, rows, false);
  const with_ = report(o, rows, true);
  process.stdout.write("\n===== 검증 문장 (판정: 탈환 공주 없음 · 참고: 있음) =====\n");
  const a = verdicts(none);
  const b = verdicts(with_);
  for (let i = 0; i < a.length; i += 1) {
    const [name, ok, detail] = a[i]!;
    const [, okP, detailP] = b[i]!;
    process.stdout.write(
      `${ok ? "참" : "거짓"}  ${name}: ${detail}  | 공주 있음 ${okP ? "참" : "거짓"}: ${detailP}\n`,
    );
  }
}

void main();
