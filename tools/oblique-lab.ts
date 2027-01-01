import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import type { BattleInput, CellId } from "@engine/battle/types";
import { createRng, type Rng } from "@engine/rng";
import { NO_FAMILY } from "@game/autoFamily";
import { autoSeason } from "@game/autoplay";
import { armyFrom, classifyTactic } from "@game/expedition";
import { startMoraleBonus } from "@game/family";
import { assignFormation, mirrorFormation, TACTIC_IDS } from "@game/formation";
import {
  betterCandidate,
  chooseFormation,
  kingdomCandidates,
  kingdomContext,
  rumorArmy,
  tacticWeights,
  type Shape,
} from "@game/kingdomAi";
import type { DeployView } from "@game/deployView";
import { currentRank, withRankBonus } from "@game/levels";
import { newGame } from "@game/newGame";
import { countersAt, tacticAdvice } from "@game/tacticAdvice";
import type { FormationState, GameState, KingdomState, TacticId, UnitState } from "@game/types";
import { garrisonOf } from "@game/vassal";
import { autoPrologue } from "@game/prologue";
import { endSeason } from "@game/season";
import { trainArmy } from "@game/autoplay";
import { fight, type March } from "./march";
import { assignGenerals, dungeon } from "./opening-play";

/**
 * 사선만 고르는 것이 이득인지 잰다(T92 뒤). 세월 넘기기로 판을 진행하고, 정한 연차 끝마다 승부가 갈릴 만한
 * 왕국과 ROUNDS번 이어 싸운다. 군대는 그대로 두고 편성만 바뀐다. 왕국은 판마다 실제 규칙(chooseFormation)으로
 * 편성을 다시 짠다: 플레이어의 바로 앞 배치를 소문으로 알고 evalChance 확률로 맞선다. 첫 판은 셈하지 않는다.
 *
 *   pnpm oblique-lab [--seeds 30] [--years 3,6,10,15] [--jobs 10] [--eval 0.7] [--moves 1,2] [--split] [--mirror]
 *     [--start 5] [--march 4 [--march-side b]] [--oblique-weight 4] [--meet] [--only 사선,날개]
 */

const args = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1]! : d;
};
const YEARS = arg("--years", "3,6,10,15").split(",").map(Number);
const JOBS = Math.max(1, Number(arg("--jobs", String(Math.max(1, cpus().length - 2)))));
const WORKER = arg("--worker", "");
const ROUNDS = 6;
/** 판마다 같은 편성끼리 싸우는 수. */
const N = 10;
const SORTIE = 11;
const CONTESTED = [0.2, 0.8] as const;
const WORLD = { growth: "barracks", council: "follow", exiles: true } as const;
const BASIC: readonly TacticId[] = ["bulwark", "wedge", "wings"];
const content = loadContent();
// 맞대응 확률의 가정. 게임 데이터는 바꾸지 않는다.
content.campaign.kingdomAi.evalChance = Number(
  arg("--eval", String(content.campaign.kingdomAi.evalChance)),
);
// 편성 뒤 같은 열 빈 칸으로 옮기는 부대 수(변형)의 가정.
const MOVES = arg("--moves", content.campaign.kingdomAi.variantMoves.join(","))
  .split(",")
  .map(Number);
content.campaign.kingdomAi.variantMoves = [MOVES[0]!, MOVES[1]!];

/**
 * 탐색으로 찾은 「가운데 비우기」. 같은 능력의 예시 군대끼리는 다섯 전술을 모두 이긴다.
 * --split이면 왕국의 평가 후보에 넣는다. 게임 데이터가 아니다.
 */
const SPLIT = ["F1", "F2", "F3", "F5", "F6", "F7", "M2", "B1", "B2", "B6", "B7"] as const;
const SPLIT_KINGDOM = args.includes("--split");
const MIRROR = args.includes("--mirror");
/** --march 4: 놀고 있는 부대가 4라운드부터 옆 레인으로 붙는다는 가정(march.ts). --march-side b면 왕국만. */
const MARCH: March | undefined =
  arg("--march", "") === ""
    ? undefined
    : { from: Number(arg("--march", "")), side: arg("--march-side", "both") as March["side"] };
/** --oblique-weight 4: 문화 성향에서 사선 좌·우의 가중치의 가정. 왕국의 병종에는 닿지 않게 잴 때만 바꾼다. */
const OBLIQUE_WEIGHT = arg("--oblique-weight", "");
/** --start 5: 세월 넘기기 대신 첫해처럼 던전과 훈련만 하며 이 계절 수까지 계절마다 잰다. */
const START = Number(arg("--start", "0"));
/** --meet: 왕국이 소문을 아직 못 들은 첫 판도 따로 적는다. */
const MEET = args.includes("--meet");
/** --only 사선,날개: (빈칸은 ·로 적은) 이름이 이렇게 시작하는 방침만 잰다. */
const ONLY = arg("--only", "") === "" ? undefined : arg("--only", "").split(",");
const ASSUMED = SPLIT_KINGDOM || MIRROR || MARCH !== undefined;
const battle = (input: BattleInput, c: Content, rng: Rng) => fight(input, c, rng, MARCH);
const splitContent = structuredClone(content);
splitContent.tactics.bulwark = SPLIT.map((cell) => ({
  cell,
  troop: cell[0] === "F" ? "shield" : cell[0] === "M" ? "priest" : "archer",
}));
const splitOf = (units: readonly UnitState[]) => assignFormation(units, "bulwark", splitContent);

/** 방침이 고를 때 아는 것. enemy는 정찰(등급 3 이상)로 본 이번 배치다. */
interface Known {
  round: number;
  last: TacticId | undefined;
  usual: TacticId;
  seen: TacticId;
  counters: Partial<Record<TacticId, TacticId>>;
  /** 그 전술을 쓰는 적 앞에서 게임이 권하는 전술(T174: 우리 병종도 본다). 여럿이면 차례로 쓴다. */
  told: (enemy: TacticId) => TacticId;
  /** 이번 적을 상대로 그 편성이 이기는 비율(모의 전투 8번). */
  trial: (f: FormationState) => number;
  make: (t: TacticId) => FormationState;
  split: FormationState;
}

const other = (t: TacticId | undefined): TacticId =>
  t === "obliqueLeft" ? "obliqueRight" : "obliqueLeft";
const isOblique = (t: TacticId) => t === "obliqueLeft" || t === "obliqueRight";
/** 뚜렷한 상대가 없을 때 차례로 돌려 쓰는 기본 셋. */
const turn = (k: Known): TacticId => BASIC[k.round % BASIC.length]!;

const POLICIES: Record<string, (k: Known) => FormationState> = {
  "기본 셋 번갈아 (정찰 없이)": (k) => k.make(turn(k)),
  날개만: (k) => k.make("wings"),
  "사선(좌)만": (k) => k.make("obliqueLeft"),
  "사선 좌우 번갈아": (k) => k.make(other(k.last)),
  "상성만 보고, 자주 쓰는 전술(등급 2)": (k) => k.make(k.counters[k.usual] ?? turn(k)),
  "상성만 보고, 보이는 배치(등급 3)": (k) => k.make(k.counters[k.seen] ?? turn(k)),
  "조언대로, 자주 쓰는 전술(등급 2)": (k) => k.make(k.told(k.usual)),
  "조언대로, 보이는 배치(등급 3)": (k) => k.make(k.told(k.seen)),
  "사선 + 정찰: 사선이면 반대쪽(등급 3)": (k) =>
    k.make(isOblique(k.seen) ? other(k.seen) : other(k.last)),
  "가운데 비우기만": (k) => k.split,
  "여덟 배치를 모의로 대 보고(등급 4)": (k) => {
    const list = TACTIC_IDS.flatMap((t) => {
      const f = k.make(t);
      return isOblique(t) ? [f] : [f, mirrorFormation(f)];
    });
    const rates = list.map(k.trial);
    return list[rates.indexOf(Math.max(...rates))]!;
  },
};

/**
 * 왕국의 평가를 바꾼 가정. --split이면 「가운데 비우기」도 후보에 넣고, --mirror면 소문으로 들은 모양과
 * 그 좌우 뒤집은 모양 둘 다에 대 본 승수와 여유를 더한다. 평가하지 않는 판은 그대로다.
 */
function assumed(k: KingdomState, shape: Shape, plain: FormationState, rng: Rng): FormationState {
  if (rng.next() >= content.campaign.kingdomAi.evalChance) return plain;
  const flipped: Shape = Object.fromEntries(
    Object.entries(shape).map(([c, troop]) => [`${c[0]}${8 - Number(c[1])}`, troop]),
  );
  const shapes = MIRROR ? [shape, flipped] : [shape];
  const list = kingdomCandidates(k, content).map((c) => c.formation);
  if (SPLIT_KINGDOM) list.push(splitOf(k.units));
  const sims = content.campaign.kingdomAi.evalSims;
  const scored = list.map((formation, c) => {
    let wins = 0;
    let margin = 0;
    for (const [s, known] of shapes.entries()) {
      const a = rumorArmy(known, k, content);
      const b = armyFrom(k.units, k.generals, formation, undefined, formation.reserves, content);
      for (let i = 0; i < sims; i += 1) {
        const r = battle({ a, b, recordEvents: false }, content, rng.fork(`${c}:${s}:${i}`));
        if (r.winner === "b") wins += 1;
        margin += r.survivors.b - r.survivors.a;
      }
    }
    return { formation, wins, margin };
  });
  return scored.reduce((p, q) => (betterCandidate(q, p) ? q : p)).formation;
}

type Tally = Record<
  string,
  {
    wins: number;
    n: number;
    chains: number[];
    foe: Record<string, number>;
    beat: Record<string, number>;
  }
>;

function measure(state: GameState, seed: number, out: Tally): number {
  const pool: UnitState[] = state.player.units.filter((u) => garrisonOf(state, u.id) === undefined);
  if (pool.length < SORTIE) return 0;
  const troop = new Map(pool.map((u) => [u.id, u.troop]));
  const bonus = startMoraleBonus(state, currentRank(state, content).moraleBonus, content);
  const made = new Map(TACTIC_IDS.map((t) => [t, assignFormation(pool, t, content)]));
  const split = splitOf(pool);
  const make = (t: TacticId) => made.get(t)!;
  const mean = (l: readonly UnitState[]) => l.reduce((s, u) => s + u.cohesion, 0) / l.length;
  const rate = (f: FormationState, k: KingdomState, ef: FormationState, n: number, tag: number) => {
    const rng = createRng(tag);
    const a = withRankBonus(
      armyFrom(state.player.units, state.player.generals, f, undefined, f.reserves, content),
      bonus,
    );
    const b = armyFrom(k.units, k.generals, ef, undefined, ef.reserves, content);
    let w = 0;
    for (let i = 0; i < n; i += 1) {
      if (battle({ a, b, recordEvents: false }, content, rng).winner === "a") w += 1;
    }
    return w / n;
  };
  let cases = 0;
  let tag = seed;
  for (const [id, k] of Object.entries(state.kingdoms)) {
    if (state.territories[id] !== undefined || k.units.length < SORTIE) continue;
    if (Object.keys(k.formation.cells).length < SORTIE) continue;
    // 첫해의 군대는 기본 셋으로 거의 못 이긴다. 다섯 전술의 평균으로 고른다.
    const picks = START > 0 ? TACTIC_IDS : BASIC;
    const base =
      picks.reduce((s, t) => s + rate(make(t), k, k.formation, N, (tag += 1)), 0) / picks.length;
    if (base < CONTESTED[0] || base > CONTESTED[1]) continue;
    cases += 1;
    const ctx = kingdomContext(state, id, content);
    const weights = tacticWeights(k, ctx, content);
    const usual = TACTIC_IDS.reduce((p, t) => (weights[t] > weights[p] ? t : p));
    const counters = countersAt(Math.max(mean(k.units), mean(pool)), content);
    const told = (enemy: TacticId, round: number): TacticId => {
      const view = {
        targetKind: "kingdom",
        fieldSize: SORTIE,
        pool,
        formation: make("wedge"),
        enemy: { kind: "fog", level: 2, usualTactic: enemy, cohesion: mean(k.units) },
      } as unknown as DeployView;
      const { picks } = tacticAdvice(view, content);
      return picks[round % picks.length]!;
    };
    for (const [name, policy] of Object.entries(POLICIES)) {
      if (ONLY !== undefined && !ONLY.some((x) => name.replaceAll(" ", "·").startsWith(x)))
        continue;
      const rng = createRng(seed * 31 + cases).fork(name);
      let last: TacticId | undefined;
      let shape: Shape | undefined;
      let won = 0;
      const row = (out[name] ??= { wins: 0, n: 0, chains: [], foe: {}, beat: {} });
      for (let round = 0; round < ROUNDS; round += 1) {
        let enemy = chooseFormation(
          k,
          {
            clock: ctx.clock,
            history: ctx.history,
            routed: {},
            ...(shape && !ASSUMED ? { shape } : {}),
          },
          content,
          rng,
        ).formation;
        if (ASSUMED && shape !== undefined) enemy = assumed(k, shape, enemy, rng);
        const seen = classifyTactic(enemy, content);
        const f = policy({
          round,
          last,
          usual,
          seen,
          counters,
          told: (x) => told(x, round),
          make,
          split,
          trial: (x) => rate(x, k, enemy, 8, (tag += 1)),
        });
        if (round === 0 && MEET) {
          const r = rate(f, k, enemy, N, (tag += 1));
          const meet = (out[`첫 만남 · ${name}`] ??= {
            wins: 0,
            n: 0,
            chains: [],
            foe: {},
            beat: {},
          });
          meet.wins += r;
          meet.n += 1;
          meet.chains.push(r);
          meet.foe[seen] = (meet.foe[seen] ?? 0) + 1;
          meet.beat[seen] = (meet.beat[seen] ?? 0) + r;
        }
        if (round > 0) {
          const r = rate(f, k, enemy, N, (tag += 1));
          won += r;
          row.wins += r;
          row.n += 1;
          row.foe[seen] = (row.foe[seen] ?? 0) + 1;
          row.beat[seen] = (row.beat[seen] ?? 0) + r;
        }
        last = classifyTactic(f, content);
        shape = Object.fromEntries(
          (Object.entries(f.cells) as [CellId, string][]).map(([c, u]) => [c, troop.get(u)!]),
        );
      }
      row.chains.push(won / (ROUNDS - 1));
    }
  }
  return cases;
}

function merge(into: Tally, from: Tally): void {
  for (const [name, r] of Object.entries(from)) {
    const t = (into[name] ??= { wins: 0, n: 0, chains: [], foe: {}, beat: {} });
    t.wins += r.wins;
    t.n += r.n;
    t.chains.push(...r.chains);
    for (const [k, v] of Object.entries(r.foe)) t.foe[k] = (t.foe[k] ?? 0) + v;
    for (const [k, v] of Object.entries(r.beat)) t.beat[k] = (t.beat[k] ?? 0) + v;
  }
}

if (WORKER !== "") {
  const out: Tally = {};
  const weighted = (run: () => void) => {
    const before = structuredClone(content.cultures);
    if (OBLIQUE_WEIGHT !== "") {
      for (const w of Object.values(content.cultures)) {
        w.obliqueLeft = Number(OBLIQUE_WEIGHT);
        w.obliqueRight = Number(OBLIQUE_WEIGHT);
      }
    }
    run();
    content.cultures = before;
  };
  for (const seed of WORKER.split(",").map(Number)) {
    if (START > 0) {
      let s = assignGenerals(autoPrologue(newGame(seed, content), content, 20), content);
      for (let season = 1; season <= START; season += 1) {
        s = trainArmy(dungeon(s, "ruinedWatch", content).state, content);
        s = endSeason(s, content);
        if (season >= 2) weighted(() => measure(s, seed * 1000 + season, out));
      }
      continue;
    }
    let state = newGame(seed, content);
    delete state.prologue;
    for (let season = 1; season <= Math.max(...YEARS) * 4; season += 1) {
      state = autoSeason(state, "conquestVassal", content, NO_FAMILY, WORLD).state;
      if (season % 4 === 0 && YEARS.includes(season / 4)) {
        weighted(() => measure(state, seed * 1000 + season, out));
      }
    }
  }
  process.stdout.write(`@@${JSON.stringify(out)}`);
} else {
  const seeds = Array.from({ length: Number(arg("--seeds", "30")) }, (_, i) => i + 1);
  const jobs = Math.min(JOBS, seeds.length);
  const total: Tally = {};
  await Promise.all(
    Array.from({ length: jobs }, (_, j) => {
      const mine = seeds.filter((_s, i) => i % jobs === j).join(",");
      return new Promise<void>((resolve, reject) => {
        const child = spawn(
          "pnpm",
          ["exec", "vite-node", "tools/oblique-lab.ts", "--", "--worker", mine, ...args],
          { shell: true, stdio: ["ignore", "pipe", "inherit"] },
        );
        let text = "";
        child.stdout.on("data", (d: Buffer) => (text += d.toString()));
        child.on("close", (code) => {
          if (code !== 0) return reject(new Error(`worker exited ${code}`));
          merge(total, JSON.parse(text.slice(text.indexOf("@@") + 2)) as Tally);
          resolve();
        });
      });
    }),
  );
  for (const [name, r] of Object.entries(total)) {
    const m = r.wins / r.n;
    const sd = Math.sqrt(
      r.chains.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, r.chains.length - 1),
    );
    const err = Math.round((196 * sd) / Math.sqrt(r.chains.length));
    const foe = TACTIC_IDS.map((t) => {
      const n = r.foe[t] ?? 0;
      const won = n === 0 ? "-" : Math.round((100 * r.beat[t]!) / n);
      return `${t} ${Math.round((100 * n) / r.n)}→${won}`;
    });
    process.stdout.write(
      `${Math.round(100 * m)}% ±${err}  ${name}  (대진 ${r.chains.length}) 적 배치 %→승률 %: ${foe.join(", ")}\n`,
    );
  }
}
