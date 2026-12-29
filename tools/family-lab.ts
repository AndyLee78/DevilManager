import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import type { StatId } from "@engine/battle/types";
import type { AutoEducation, AutoFamily, AutoFamilyOptions } from "@game/autoFamily";
import { autoSeason, type AutoPolicy } from "@game/autoplay";
import { compatibility, type CompatGrade } from "@game/compat";
import { activeGenerals } from "@game/generals";
import { generalSlots } from "@game/levels";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import type { GameState, GeneralState } from "@game/types";

/**
 * 가문 측정(4단계 T48). 같은 시드의 새 게임을 가문 방침마다 25년(100계절)씩 돌린다.
 * 군사 방침은 모두 「속국 위주」(src/game/autoplay.ts conquestVassal)다. 속국이 있어야 볼모와
 * 25장 완료 조건을 잴 수 있다. 가문 방침은 src/game/autoFamily.ts다.
 *
 *   pnpm family-lab [--n 300] [--years 25] [--seed 1]
 *
 * 측정
 * - 획득 방식과 자질: 구애·85 대기 / 볼모·40 즉시 / 볼모·85 대기(셋 다 교육 집중)의
 *   성년 자식 평균 능력(8능력 평균), 첫 출생 시점(시작부터 흐른 햇수), 판당 자식 수.
 * - 교육: 구애·85 대기에서 교육 집중 / 방치의 성년 능력 차.
 * - 세대 교체: 연차별 현역 장군의 출신 비율(가신·투항·각성·가문), 20년 차 출신별 평균 능력.
 * - 장군 공백: 현역 장군 < 장군 슬롯인 계절의 비율. 「가문 방치」가 3단계와 같은 조건이다.
 * - 첫 플레이 완료 조건(기획서 25장): 속국이 있고, 가문 출신 장군이 배속된 부대가 있는 계절에
 *   전투를 치른 판의 비율과 그 시점. 「연대 차이로 승부가 뒤집힌 전투」는 재지 않는다(자동 방침은
 *   이길 만할 때만 친다). 근사치다.
 *
 * 검증 문장(작업 지시서 4단계 목표)
 * 1. 「빠른 획득은 나쁜 혈통을 남긴다.」 구애·85의 성년 자식 평균 능력 − 볼모·40 ≥ 15.
 * 2. 「장군의 본체는 가문이다.」 20년 차 가문 출신 장군 평균 능력 > 가신·투항 장군 평균.
 * 거짓이면 실패로 끝내지 않고 docs/질문.md에 기록한다. 기획 쪽이 수치를 조정한다.
 *
 * 탈환 공주(T49): 모든 표를 탈환 공주가 없는 판(탈환전을 건너뜀)과 있는 판(새 게임의 편성 그대로
 * 탈환전을 이길 때까지 치름)으로 두 번 낸다. 두 검증 문장이 탈환 공주 때문에 달라지는지 끝에 비교한다.
 */

interface Options {
  n: number;
  years: number;
  seed: number;
  /** Q-038 진단: 자동 방침이 이 친밀 아래 배우자에게 부부의 시간을 쓰지 않는다(D안). */
  coupleMin?: number;
  /** Q-038 진단: 교육 자리(campaign.education.slots)를 이 값으로 바꿔 잰다. */
  eduSlots?: number;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { n: 300, years: 25, seed: 1 };
  for (let i = 0; i < argv.length; i += 1) {
    const next = argv[i + 1];
    if (next === undefined) continue;
    if (argv[i] === "--n") options.n = Number(next);
    else if (argv[i] === "--years") options.years = Number(next);
    else if (argv[i] === "--seed") options.seed = Number(next);
    else if (argv[i] === "--couple-min") options.coupleMin = Number(next);
    else if (argv[i] === "--edu-slots") options.eduSlots = Number(next);
    else continue;
    i += 1;
  }
  return options;
}

const MILITARY: AutoPolicy = "conquestVassal";
const SEASONS_PER_YEAR = 4;
const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];
const ORIGINS: readonly GeneralState["origin"][] = [
  "retainer",
  "surrendered",
  "awakened",
  "family",
  "exile",
  "prince",
];
const ORIGIN_LABEL: Record<GeneralState["origin"], string> = {
  retainer: "가신",
  surrendered: "투항",
  awakened: "각성",
  exile: "망명",
  family: "가문",
  prince: "왕자",
};
/** 출신 비율을 찍는 연차. */
const REPORT_YEARS = [1, 5, 10, 15, 20, 25] as const;
/** 출신별 평균 능력을 비교하는 연차(검증 문장 2). */
const VERDICT_YEAR = 20;
/** 검증 문장 1의 차이. */
const QUALITY_GAP = 15;

interface Config {
  key: string;
  label: string;
  family: AutoFamily;
  education: AutoEducation;
}

/** 탈환전을 이길 때까지 다시 도전하는 횟수 상한(측정용). */
const PROLOGUE_TRIES = 20;

const CONFIGS: readonly Config[] = [
  { key: "c85", label: "구애·85 대기", family: "courtship85", education: "focus" },
  { key: "h40", label: "볼모·40 즉시", family: "hostage40", education: "focus" },
  { key: "h85", label: "볼모·85 대기", family: "hostage85", education: "focus" },
  { key: "c85raw", label: "구애·85, 교육 방치", family: "courtship85", education: "neglect" },
  { key: "none", label: "가문 방치", family: "neglect", education: "neglect" },
];

interface Row {
  /** 성년 자식마다의 8능력 평균. */
  grown: number[];
  births: number;
  /** 첫 출생 시점(흐른 햇수). 판마다 하나, 못 낳으면 없다. */
  firstBirth: number[];
  /** 연차 → 출신 → 현역 장군 수 합계. */
  originCount: Map<number, Record<GeneralState["origin"], number>>;
  /** VERDICT_YEAR 시점 출신별 능력 합과 수. */
  verdictSum: Record<GeneralState["origin"], { sum: number; n: number }>;
  emptySlotSeasons: number;
  seasons: number;
  /** 25장 조건이 처음 성립한 시점(흐른 햇수). */
  firstPlay: number[];
  /** 전투만 빼고 성립한 시점: 속국이 있고 가문 장군이 야전 부대에 있다. */
  readyPlay: number[];
  /** 연차마다 치른 전투 수 합계. */
  battlesByYear: number[];
  /** 부부 상성(혼인한 계절의 등급)별 배우자 수와 그 배우자가 낳은 아이 수(M4). */
  spouses: Record<CompatGrade, number>;
  spouseBirths: Record<CompatGrade, number>;
  ms: number;
}

function zeroGrades(): Record<CompatGrade, number> {
  return { low: 0, mid: 0, high: 0 };
}

function zeroOrigins(): Record<GeneralState["origin"], number> {
  return { retainer: 0, surrendered: 0, awakened: 0, family: 0, exile: 0, prince: 0 };
}

function ability(g: GeneralState): number {
  return STATS.reduce((s, id) => s + g.stats[id], 0) / STATS.length;
}

function hasVassal(state: GameState): boolean {
  return Object.values(state.territories).some((t) => t.status === "vassal");
}

/** 주둔하지 않은 부대 중 가문 출신 장군이 배속된 부대가 있는가. */
function familyInField(state: GameState): boolean {
  const family = new Set(
    state.player.generals.filter((g) => g.origin === "family" && !g.retired).map((g) => g.id),
  );
  const garrison = new Set(Object.values(state.territories).flatMap((t) => t.garrison));
  return state.player.units.some(
    (u) => u.generalId !== undefined && family.has(u.generalId) && !garrison.has(u.id),
  );
}

/** 측정의 시작 상태: 탈환 공주가 있으면 탈환전을 치르고, 없으면 탈환전을 건너뛴다. */
function startState(seed: number, keep: boolean, content: Content): GameState {
  const g = newGame(seed, content);
  if (keep) return autoPrologue(g, content, PROLOGUE_TRIES);
  delete g.prologue;
  return g;
}

function runOne(
  row: Row,
  seed: number,
  o: Options,
  cfg: Config,
  keep: boolean,
  content: Content,
): void {
  const opts: AutoFamilyOptions = { family: cfg.family, education: cfg.education };
  if (o.coupleMin !== undefined) opts.coupleMinAffinity = o.coupleMin;
  let state = startState(seed, keep, content);
  let born = false;
  let played = false;
  let ready = false;
  /** 배우자 id → 혼인한 계절의 상성. */
  const gradeOf = new Map<string, CompatGrade>();
  const total = o.years * SEASONS_PER_YEAR;
  for (let i = 0; i < total; i += 1) {
    const before = state;
    const r = autoSeason(state, MILITARY, content, opts);
    state = r.state;
    const elapsed = (i + 1) / SEASONS_PER_YEAR;
    const f = r.summary.family;
    for (const m of state.family) {
      if (m.marriedAt === undefined || gradeOf.has(m.id)) continue;
      const grade = compatibility(state, m, content).grade;
      gradeOf.set(m.id, grade);
      row.spouses[grade] += 1;
    }
    const had = new Set((before.children ?? []).map((c) => c.id));
    for (const c of state.children ?? []) {
      if (had.has(c.id)) continue;
      const grade = gradeOf.get(c.motherId);
      if (grade !== undefined) row.spouseBirths[grade] += 1;
    }
    row.grown.push(...f.grown.map((g) => g.avg));
    row.births += f.born.length;
    if (!born && f.born.length > 0) {
      born = true;
      row.firstBirth.push(elapsed);
    }
    row.seasons += 1;
    if (activeGenerals(state.player.generals).length < generalSlots(state, content)) {
      row.emptySlotSeasons += 1;
    }
    // 25장: 속국이 있고 가문 장군이 야전 부대에 있는 채로 이 계절에 전투를 치렀다.
    row.battlesByYear[Math.floor(i / SEASONS_PER_YEAR)]! += r.summary.battles.length;
    if (!ready && hasVassal(state) && familyInField(state)) {
      ready = true;
      row.readyPlay.push(elapsed);
    }
    if (!played && r.summary.battles.length > 0 && hasVassal(before) && familyInField(before)) {
      played = true;
      row.firstPlay.push(elapsed);
    }
    if ((i + 1) % SEASONS_PER_YEAR === 0) {
      const year = (i + 1) / SEASONS_PER_YEAR;
      const counts = row.originCount.get(year) ?? zeroOrigins();
      for (const g of activeGenerals(state.player.generals)) {
        counts[g.origin] += 1;
        if (year === VERDICT_YEAR) {
          row.verdictSum[g.origin].sum += ability(g);
          row.verdictSum[g.origin].n += 1;
        }
      }
      row.originCount.set(year, counts);
    }
  }
}

function measure(o: Options, cfg: Config, keep: boolean, content: Content): Row {
  const row: Row = {
    grown: [],
    births: 0,
    firstBirth: [],
    originCount: new Map(),
    verdictSum: {
      retainer: { sum: 0, n: 0 },
      surrendered: { sum: 0, n: 0 },
      awakened: { sum: 0, n: 0 },
      family: { sum: 0, n: 0 },
      exile: { sum: 0, n: 0 },
      prince: { sum: 0, n: 0 },
    },
    emptySlotSeasons: 0,
    seasons: 0,
    firstPlay: [],
    readyPlay: [],
    battlesByYear: new Array<number>(o.years).fill(0),
    spouses: zeroGrades(),
    spouseBirths: zeroGrades(),
    ms: 0,
  };
  const t0 = performance.now();
  for (let i = 0; i < o.n; i += 1) runOne(row, o.seed + i, o, cfg, keep, content);
  row.ms = performance.now() - t0;
  return row;
}

function mean(xs: readonly number[]): number | undefined {
  return xs.length === 0 ? undefined : xs.reduce((a, b) => a + b, 0) / xs.length;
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

interface Verdict {
  c85?: number;
  h40?: number;
  gap?: number;
  lineage: boolean;
  family?: number;
  others?: number;
  body: boolean;
}

/** 한 묶음(탈환 공주 있음/없음)의 표를 모두 찍고 검증 문장의 값을 돌려준다. */
function report(o: Options, keep: boolean, content: Content): Verdict {
  const out = process.stdout;
  out.write(`\n===== ${keep ? "탈환 공주 있음" : "탈환 공주 없음"} =====\n`);
  const rows = new Map<string, Row>();
  for (const cfg of CONFIGS) {
    rows.set(cfg.key, measure(o, cfg, keep, content));
    out.write(`  ${cfg.label}: ${(rows.get(cfg.key)!.ms / 1000).toFixed(1)}s\n`);
  }
  const row = (key: string) => rows.get(key)!;

  out.write("\n획득 방식과 자질 (교육 집중)\n");
  out.write(
    `${"방침".padEnd(12)}${"성년 자식 능력".padStart(12)}${"성년 수".padStart(8)}${"첫 출생(년, 중앙값)".padStart(18)}${"낳은 판".padStart(9)}${"판당 자식".padStart(9)}\n`,
  );
  for (const key of ["c85", "h40", "h85"]) {
    const r = row(key);
    const cfg = CONFIGS.find((c) => c.key === key)!;
    out.write(
      `${cfg.label.padEnd(12)}${num(mean(r.grown)).padStart(14)}${String(r.grown.length).padStart(10)}${num(median(r.firstBirth), 2).padStart(20)}${pct(r.firstBirth.length, o.n).padStart(11)}${(r.births / o.n).toFixed(2).padStart(11)}\n`,
    );
  }

  out.write("\n부부 상성 (혼인한 계절의 등급, 배우자 수 · 배우자당 아이)\n");
  for (const key of ["c85", "h40", "h85"]) {
    const r = row(key);
    const cfg = CONFIGS.find((c) => c.key === key)!;
    const cell = (g: CompatGrade) =>
      `${g} ${r.spouses[g]}명 · ${r.spouses[g] === 0 ? "—" : (r.spouseBirths[g] / r.spouses[g]).toFixed(2)}`;
    out.write(
      `${cfg.label.padEnd(12)}${(["low", "mid", "high"] as const).map(cell).join("   ")}\n`,
    );
  }

  const focus = mean(row("c85").grown);
  const raw = mean(row("c85raw").grown);
  out.write("\n교육 (구애·85 대기)\n");
  out.write(
    `집중 ${num(focus)} (${row("c85").grown.length}명) · 방치 ${num(raw)} (${row("c85raw").grown.length}명) · 차 ${focus === undefined || raw === undefined ? "—" : (focus - raw).toFixed(1)}\n`,
  );

  out.write("\n세대 교체 (현역 장군 출신 비율, 연차 끝)\n");
  for (const key of ["c85", "h40", "none"]) {
    const r = row(key);
    const cfg = CONFIGS.find((c) => c.key === key)!;
    out.write(`${cfg.label}\n`);
    out.write(
      `${"연차".padEnd(6)}${ORIGINS.map((x) => ORIGIN_LABEL[x].padStart(8)).join("")}${"평균 인원".padStart(9)}\n`,
    );
    for (const year of REPORT_YEARS) {
      if (year > o.years) continue;
      const c = r.originCount.get(year) ?? zeroOrigins();
      const total = ORIGINS.reduce((s, x) => s + c[x], 0);
      out.write(
        `${`${year}년`.padEnd(6)}${ORIGINS.map((x) => pct(c[x], total).padStart(9)).join("")}${(total / o.n).toFixed(2).padStart(10)}\n`,
      );
    }
    const v = r.verdictSum;
    out.write(
      `${VERDICT_YEAR}년 차 출신별 평균 능력: ${ORIGINS.map((x) => `${ORIGIN_LABEL[x]} ${v[x].n === 0 ? "—" : (v[x].sum / v[x].n).toFixed(1)}`).join(" · ")}\n\n`,
    );
  }

  out.write("장군 공백 (현역 장군 < 장군 슬롯인 계절의 비율). 가문 방치 = 3단계 조건\n");
  for (const cfg of CONFIGS) {
    const r = row(cfg.key);
    out.write(`${cfg.label.padEnd(14)}${pct(r.emptySlotSeasons, r.seasons).padStart(8)}\n`);
  }

  out.write("\n첫 플레이 완료 조건 (기획서 25장, 근사: 속국 + 가문 장군 야전 부대 + 전투)\n");
  for (const cfg of CONFIGS) {
    const r = row(cfg.key);
    out.write(
      `${cfg.label.padEnd(14)}${pct(r.firstPlay.length, o.n).padStart(8)} · 시점 중앙값 ${num(median(r.firstPlay), 2)}년 · 전투만 빼고 성립 ${pct(r.readyPlay.length, o.n)}, 중앙값 ${num(median(r.readyPlay), 2)}년\n`,
    );
  }
  out.write("\n판당 전투 수 (연차별, 군사 방침 속국 위주)\n");
  for (const cfg of CONFIGS) {
    const r = row(cfg.key);
    out.write(
      `${cfg.label.padEnd(14)}${r.battlesByYear.map((b) => (b / o.n).toFixed(1)).join(" ")}\n`,
    );
  }

  const c85 = mean(row("c85").grown);
  const h40 = mean(row("h40").grown);
  const gap = c85 === undefined || h40 === undefined ? undefined : c85 - h40;
  const lineage = gap !== undefined && gap >= QUALITY_GAP;
  const v = row("c85").verdictSum;
  const family = v.family.n === 0 ? undefined : v.family.sum / v.family.n;
  const othersN = v.retainer.n + v.surrendered.n;
  const others = othersN === 0 ? undefined : (v.retainer.sum + v.surrendered.sum) / othersN;
  const body = family !== undefined && others !== undefined && family > others;
  const verdict: Verdict = { lineage, body };
  if (c85 !== undefined) verdict.c85 = c85;
  if (h40 !== undefined) verdict.h40 = h40;
  if (gap !== undefined) verdict.gap = gap;
  if (family !== undefined) verdict.family = family;
  if (others !== undefined) verdict.others = others;
  return verdict;
}

function verdictLines(v: Verdict): string[] {
  return [
    `1. 빠른 획득은 나쁜 혈통을 남긴다: 구애·85 ${num(v.c85)} − 볼모·40 ${num(v.h40)} = ${num(v.gap)} ≥ ${QUALITY_GAP}: ${v.lineage ? "맞다" : "아니다 → docs/질문.md"}`,
    `2. 장군의 본체는 가문이다(구애·85, ${VERDICT_YEAR}년 차): 가문 ${num(v.family)} > 가신·투항 ${num(v.others)}: ${v.body ? "맞다" : "아니다 → docs/질문.md"}`,
  ];
}

function main(): void {
  const o = parseArgs(process.argv.slice(2));
  const loaded = loadContent();
  const content: Content =
    o.eduSlots === undefined
      ? loaded
      : {
          ...loaded,
          campaign: {
            ...loaded.campaign,
            education: { ...loaded.campaign.education, slots: o.eduSlots },
          },
        };
  const out = process.stdout;
  out.write("가문 측정 (4단계 T48, T49 탈환 공주)\n");
  out.write(
    `시드 ${o.seed}~${o.seed + o.n - 1}, ${o.years}년(${o.years * SEASONS_PER_YEAR}계절), 방침마다 ${o.n}판, 군사 방침 속국 위주\n`,
  );
  if (o.coupleMin !== undefined || o.eduSlots !== undefined) {
    out.write(
      `진단(Q-038): 부부의 시간 친밀 하한 ${o.coupleMin ?? "없음"} · 교육 자리 ${content.campaign.education.slots}\n`,
    );
  }
  const without = report(o, false, content);
  const withKeep = report(o, true, content);
  out.write("\n검증 문장\n");
  out.write("탈환 공주 없음\n");
  for (const line of verdictLines(without)) out.write(`  ${line}\n`);
  out.write("탈환 공주 있음\n");
  for (const line of verdictLines(withKeep)) out.write(`  ${line}\n`);
  const same = without.lineage === withKeep.lineage && without.body === withKeep.body;
  out.write(`탈환 공주 때문에 판정이 ${same ? "달라지지 않는다" : "달라진다 → docs/질문.md"}\n`);
}

main();
