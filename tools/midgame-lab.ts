import { readFileSync, writeFileSync } from "node:fs";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { simulateBattle } from "@engine/battle/simulate";
import type { BattleSession, EndReason } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { NO_FAMILY } from "@game/autoFamily";
import { autoSeason, type AutoWarOptions } from "@game/autoplay";
import { effectiveAbility } from "@game/autoWorld";
import { armyFrom } from "@game/expedition";
import { setFamilyPolicy, startMoraleBonus } from "@game/family";
import { mapView } from "@game/forecast";
import { assignFormation, MIRROR_TACTIC, mirrorFormation, TACTIC_IDS } from "@game/formation";
import { currentGoal } from "@game/guide";
import { unitsGauge } from "@game/intel";
import { currentRank, withRankBonus } from "@game/levels";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import type { FormationState, GameState, UnitState } from "@game/types";
import { unitAbility } from "@game/units";

/**
 * 중반 난이도 측정(T155). 5~15년 차의 왕국전이 얼마나 쉬운지, 공성이 왜 형식적인지 잰다.
 *
 *   pnpm exec vite-node tools/midgame-lab.ts -- [--n 24] [--seed 1] [--years 15] [--form advice|fixed|confirm]
 *                    [--keep vassal|ruin] [--pick careful|any] [--duel off] [--set 키=값,키=값]
 *                    [--out 파일] [--merge 파일,파일]
 *
 * - 살림은 finale-lab과 같다: 병영 위주, 평의회 따름, 망명 장군 영입, 병종을 섞어 창설, 상한이 높은 부대부터 훈련.
 * - pick careful은 리포트의 전력 눈금이 내 출전 눈금보다 높은 나라를 피한다(finale-lab과 같다). any는 안 가린다.
 *   둘 다 빚이 있으면 전쟁을 쉬고, 진 나라는 1년 쉬었다 다시 친다.
 * - 고를 수 있는 상대: 해마다 봄에 원정을 갈 수 있는 왕국마다 지금 출전 편성으로 야전만 치러 본 승률이다.
 *   「방벽」은 늘 방벽, 「맞춤」은 적의 실제 칸에 모의 전투로 고른 배치(사람이 낼 수 있는 위쪽 끝)다. 판에는 영향이 없다.
 * - set은 이번 측정에만 campaign.json의 값을 바꾼다. 파일은 그대로다.
 * - 시험용 규칙(T163, 게임에는 없다): truce N은 야전에서 이긴 나라를 N계절 동안 다시 치지 않는다.
 *   road a-b-주수,...는 지도에 길을 더한다. prefer middle은 칠 만한 중견국이 있으면 약소국보다 먼저 친다.
 *   prefer goal은 게임의 목표 줄이 권하는 중견국을 먼저 친다(T164).
 * - out은 표 대신 판을 파일로 적고, merge는 나눠 돌린 파일을 모아 표로 낸다(시드를 나눠 동시에 돌릴 때).
 * 계수는 바꾸지 않는다. 결과와 선택지는 docs/질문.md에 적는다.
 */

const SEASONS = 4;
const PROLOGUE_TRIES = 20;
const FAMILY_MIN = 100;
const REST_AFTER_LOSS = 4;
const PICK_SIMS = 8;
const DUEL_SIMS = 16;
const SORTIE = 11;
const BANDS: readonly [number, number][] = [
  [1, 4],
  [5, 7],
  [8, 10],
  [11, 14],
];
const SIZES = ["minor", "middle", "major"] as const;
type Size = (typeof SIZES)[number];
const SIZE_NAME: Record<Size, string> = { minor: "약소", middle: "중견", major: "강국" };

interface Fight {
  year: number;
  size: Size;
  siege: boolean;
  won: boolean;
  rounds: number;
  reason: EndReason;
  /** 처음 전장에 선 부대 수와 유효 능력 평균. */
  mine: number;
  theirs: number;
  minePower: number;
  theirPower: number;
  /** 이 나라를 야전에서 이긴 횟수(이 전투 전까지). */
  beaten: number;
  /** 끝났을 때 남은 우리 부대의 비율. */
  left: number;
}

/** 부대들의 표시 능력, 연대, 유효 능력의 평균. */
interface Body {
  ability: number;
  cohesion: number;
  power: number;
}

/** 한 해의 봄에 본 까닭(T163). */
interface Why {
  year: number;
  us: Body;
  /** 아직 차지하지 않은 약소국마다 지금까지 진 야전 수와 출전 부대. */
  minors: (Body & { beaten: number })[];
  /** 중견국마다 막힌 까닭. open은 칠 수 있음, mine은 이미 차지함. */
  middles: string[];
}

interface Chance {
  year: number;
  size: Size;
  fixed: number;
  best: number;
}

interface Game {
  fights: Fight[];
  /** 싸우지 않고 받은 항복(T156). */
  yields: number;
  chances: Chance[];
  why: Why[];
  /** 연차 끝마다. */
  years: {
    year: number;
    level: number;
    tribute: number;
    lands: number;
    threat: number;
    power: number;
    fights: number;
    home: number;
  }[];
}

function arg(name: string, or: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : (process.argv[i + 1] ?? or);
}

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const num = (x: number, d = 1): string => (Number.isFinite(x) ? x.toFixed(d) : "—");
const pct = (xs: readonly boolean[]): string =>
  xs.length === 0 ? "—" : `${Math.round(mean(xs.map(Number)) * 100)}%`;
const bandOf = (year: number) => BANDS.findIndex(([a, b]) => year >= a && year <= b);

function table(title: string, head: readonly string[], rows: readonly (readonly string[])[]): void {
  const line = (c: readonly string[]) => `| ${c.join(" | ")} |`;
  console.log(`\n${title}\n`);
  console.log([line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n"));
}

/** campaign.json의 값을 이번 측정에만 바꾼다. */
function withValues(content: Content, set: string): Content {
  if (set === "") return content;
  const next = structuredClone(content);
  for (const pair of set.split(",")) {
    const [path, value] = pair.split("=") as [string, string];
    const keys = path.split(".");
    const last = keys.pop()!;
    let at = next.campaign as unknown as Record<string, unknown>;
    for (const k of keys) at = at[k] as Record<string, unknown>;
    if (typeof at[last] !== "number") throw new Error(`no number at ${path}`);
    at[last] = Number(value);
  }
  return next;
}

/** 지도에 길을 더한다. 이번 측정에만 쓴다. */
function withRoads(content: Content, roads: string): Content {
  if (roads === "") return content;
  const next = structuredClone(content);
  for (const road of roads.split(",")) {
    const [a, b, weeks] = road.split("-") as [string, string, string];
    for (const id of [a, b]) {
      if (!next.map.nodes.some((n) => n.id === id)) throw new Error(`no node ${id}`);
    }
    next.map.edges.push({ a, b, weeks: Number(weeks) });
  }
  return next;
}

function sortie(state: GameState): UnitState[] {
  const f = state.player.formation;
  const ids = new Set([...Object.values(f.cells), ...f.reserves]);
  return state.player.units.filter((u) => ids.has(u.id));
}

function front(units: readonly UnitState[], f: FormationState): UnitState[] {
  const ids = new Set(Object.values(f.cells));
  return units.filter((u) => ids.has(u.id));
}

function body(units: readonly UnitState[], content: Content): Body {
  return {
    ability: mean(units.map((u) => unitAbility(u, content))),
    cohesion: mean(units.map((u) => u.cohesion)),
    power: mean(units.map((u) => effectiveAbility(u, content))),
  };
}

function thrift(state: GameState): GameState {
  if (state.tribute >= FAMILY_MIN) return state;
  let next = state;
  for (const m of state.family) {
    if (m.policy?.gift !== true && m.policy?.event !== true) continue;
    const r = setFamilyPolicy(next, m.id, { gift: false, event: false });
    if (r.ok) next = r.state;
  }
  return next;
}

/** 지금 편성으로 그 왕국과 야전을 치러 본 승률. state는 바꾸지 않는다. */
function chance(state: GameState, id: string, content: Content) {
  const pool = sortie(state);
  if (pool.length < SORTIE) return undefined;
  const k = state.kingdoms[id]!;
  const b = armyFrom(k.units, k.generals, k.formation, undefined, k.formation.reserves, content);
  const ids = new Set(pool.map((u) => u.id));
  const bonus = startMoraleBonus(state, currentRank(state, content).moraleBonus, content);
  const base = createRng(state.rngState);
  const wins = (f: FormationState, n: number, tag: string): number => {
    const army = armyFrom(pool, state.player.generals, f, ids, f.reserves, content);
    const a = withRankBonus(army, bonus);
    let w = 0;
    for (let i = 0; i < n; i += 1) {
      const rng = base.fork(`mid:${id}:${tag}:${i}`);
      if (simulateBattle({ a, b, recordEvents: false }, content, rng).winner === "a") w += 1;
    }
    return w / n;
  };
  const list = TACTIC_IDS.flatMap((t) => {
    const f = assignFormation(pool, t, content);
    return MIRROR_TACTIC[t] === undefined ? [f, mirrorFormation(f)] : [f];
  });
  const scored = list.map((f, i) => ({ f, w: wins(f, PICK_SIMS, `pick${i}`) }));
  return {
    fixed: wins(assignFormation(pool, "bulwark", content), DUEL_SIMS, "fixed"),
    best: wins(scored.reduce((p, q) => (q.w > p.w ? q : p)).f, DUEL_SIMS, "best"),
  };
}

function play(seed: number, years: number, content: Content): Game {
  const sizeOf = new Map(content.kingdoms.map((k) => [k.id, k.size as Size]));
  const careful = arg("pick", "careful") === "careful";
  const duel = arg("duel", "on") === "on";
  const truce = Number(arg("truce", "0"));
  const middleFirst = arg("prefer", "weak") === "middle";
  const followGoal = arg("prefer", "weak") === "goal";
  const lastWin = new Map<string, number>();
  const g: Game = { fights: [], yields: 0, chances: [], why: [], years: [] };
  const rest = new Map<string, number>();
  const beaten = new Map<string, number>();
  let now = 0;
  let sessions: { s: BattleSession; mine: number; theirs: number }[] = [];
  const power = (ids: ReadonlySet<string>, units: readonly UnitState[]) =>
    mean(units.filter((u) => ids.has(u.id)).map((u) => effectiveAbility(u, content)));
  const war: AutoWarOptions = {
    formation: arg("form", "advice") as AutoWarOptions["formation"],
    defend: true,
    train: "potential",
    orders: (session) => {
      if (session.round === 0) {
        sessions.push({
          s: session,
          mine: session.units.filter((u) => u.side === "a").length,
          theirs: session.units.filter((u) => u.side === "b").length,
        });
      }
      return {};
    },
    attack: (s, id) => {
      const ours = unitsGauge(front(s.player.units, s.player.formation), content);
      const can = (k: string): boolean => {
        const theirs = s.intel[k]?.snapshot.powerGauge;
        if (theirs === undefined || s.tribute < 0 || now < (rest.get(k) ?? 0)) return false;
        if (now <= (lastWin.get(k) ?? -Infinity) + truce) return false;
        return !careful || theirs <= ours;
      };
      if (!can(id)) return false;
      if (followGoal) {
        // 목표 줄이 권한 나라를 칠 수 있으면 그 나라만 친다(T164).
        const goal = currentGoal(s, content);
        const to = goal.key === "goal.demonMiddle" ? goal.kingdomId : undefined;
        const open =
          to !== undefined &&
          can(to) &&
          mapView(s, content).nodes.some((n) => n.id === to && !n.foughtThisSeason);
        return !open || id === to;
      }
      if (!middleFirst || sizeOf.get(id) !== "minor") return true;
      return !mapView(s, content).nodes.some(
        (n) =>
          sizeOf.get(n.id) === "middle" &&
          n.locked === undefined &&
          n.territory === undefined &&
          !n.foughtThisSeason &&
          can(n.id),
      );
    },
  };
  let state = autoPrologue(newGame(seed, content), content, PROLOGUE_TRIES);
  let fights = 0;
  let home = 0;
  for (now = 0; now < years * SEASONS - SEASONS; now += 1) {
    const year = Math.floor(now / SEASONS) + 1;
    state = thrift(state);
    if (now % SEASONS === 0) {
      const nodes = mapView(state, content).nodes;
      const own = state;
      g.why.push({
        year,
        us: body(front(state.player.units, state.player.formation), content),
        minors: nodes
          .filter((n) => sizeOf.get(n.id) === "minor" && n.territory === undefined)
          .map(({ id }) => {
            const k = own.kingdoms[id]!;
            return { ...body(front(k.units, k.formation), content), beaten: beaten.get(id) ?? 0 };
          }),
        middles: nodes
          .filter((n) => sizeOf.get(n.id) === "middle")
          .map((n) => (n.territory !== undefined ? "mine" : (n.locked ?? "open"))),
      });
    }
    if (duel && now % SEASONS === 0) {
      for (const node of mapView(state, content).nodes) {
        const size = sizeOf.get(node.id);
        if (size === undefined || node.locked !== undefined || node.territory !== undefined)
          continue;
        const c = chance(state, node.id, content);
        if (c !== undefined) g.chances.push({ year, size, ...c });
      }
    }
    const before = state;
    sessions = [];
    const r = autoSeason(
      state,
      arg("keep", "vassal") === "ruin" ? "conquestRuin" : "conquestVassal",
      content,
      state.tribute < FAMILY_MIN ? NO_FAMILY : { family: "courtship85", education: "focus" },
      { growth: "barracks", council: "follow", exiles: true, troops: "balanced" },
      war,
    );
    state = r.state;
    /** 그 왕국의 부대만 상대한 전투를 차례대로 하나 꺼낸다. side는 왕국의 진영이다. */
    const take = (id: string, side: "a" | "b", siege: boolean) => {
      const ids = new Set(before.kingdoms[id]!.units.map((u) => u.id));
      const at = sessions.findIndex(
        ({ s }) =>
          (s.input.siege !== undefined) === siege &&
          s.input[side].units.every((u) => ids.has(u.id)),
      );
      return at < 0 ? undefined : sessions.splice(at, 1)[0];
    };
    // 반란은 그 나라에 원정을 가기 전에 치른다. 먼저 빼 두지 않으면 야전으로 잘못 센다.
    for (const b of r.summary.rebellionBattles) take(b.kingdomId, "b", false);
    for (const b of r.summary.battles) {
      const size = sizeOf.get(b.targetId);
      if (size === undefined) continue;
      if (b.surrendered) {
        g.yields += 1;
        continue;
      }
      const enemy = before.kingdoms[b.targetId]!;
      const hit = take(b.targetId, b.siege === undefined ? "b" : "a", b.siege !== undefined);
      if (hit === undefined) throw new Error(`no session for ${b.targetId} in year ${year}`);
      const { s } = hit;
      // 공성에서는 왕국이 a, 우리가 b다.
      const us = b.siege === undefined ? "a" : "b";
      const them = us === "a" ? "b" : "a";
      const count = { a: hit.mine, b: hit.theirs };
      const result = s.result!;
      const own = new Set(s.input[us].units.map((u) => u.id));
      const foe = new Set(s.input[them].units.map((u) => u.id));
      fights += 1;
      if (!b.won) rest.set(b.targetId, now + REST_AFTER_LOSS);
      g.fights.push({
        year,
        size,
        siege: b.siege !== undefined,
        won: b.won,
        rounds: result.endRound,
        reason: result.reason,
        mine: count[us],
        theirs: count[them],
        minePower: power(own, before.player.units),
        theirPower: power(foe, enemy.units),
        beaten: beaten.get(b.targetId) ?? 0,
        left: result.survivors[us] / count[us],
      });
      if (b.won && b.siege === undefined) {
        beaten.set(b.targetId, (beaten.get(b.targetId) ?? 0) + 1);
        lastWin.set(b.targetId, now);
      }
    }
    home +=
      r.summary.coalitionBattles.length +
      r.summary.heroBattles.length +
      r.summary.rebellionBattles.length;
    if (now % SEASONS === SEASONS - 1) {
      g.years.push({
        year,
        level: state.lord.level,
        tribute: state.tribute,
        lands: Object.keys(state.territories).length,
        threat: state.lord.threat,
        power: mean(
          front(state.player.units, state.player.formation).map((u) =>
            effectiveAbility(u, content),
          ),
        ),
        fights,
        home,
      });
      fights = 0;
      home = 0;
    }
  }
  return g;
}

function report(games: readonly Game[], years: number): void {
  const fights = games.flatMap((g) => g.fights);
  const bands = BANDS.filter(([a]) => a < years);
  for (const siege of [false, true]) {
    table(
      siege ? "공성" : "야전",
      [
        "연차",
        "규모",
        "전투",
        "승률",
        "라운드(중앙값)",
        "1라운드에 끝남",
        "처음 부대 나/적",
        "유효 능력 나/적",
        "이겼을 때 남은 우리 부대",
        "끝난 까닭",
      ],
      bands.flatMap(([a, b], i) =>
        SIZES.flatMap((size) => {
          const f = fights.filter(
            (x) => x.siege === siege && x.size === size && bandOf(x.year) === i,
          );
          if (f.length === 0) return [];
          const why = new Map<string, number>();
          for (const x of f) why.set(x.reason, (why.get(x.reason) ?? 0) + 1);
          const rounds = f.map((x) => x.rounds).sort((p, q) => p - q);
          return [
            [
              `${a}~${b}`,
              SIZE_NAME[size],
              String(f.length),
              pct(f.map((x) => x.won)),
              String(rounds[Math.floor(rounds.length / 2)]),
              pct(f.map((x) => x.rounds <= 1)),
              `${num(mean(f.map((x) => x.mine)))}/${num(mean(f.map((x) => x.theirs)))}`,
              `${num(mean(f.map((x) => x.minePower)), 0)}/${num(mean(f.map((x) => x.theirPower)), 0)}`,
              `${num(mean(f.filter((x) => x.won).map((x) => x.left)) * 100, 0)}%`,
              [...why]
                .sort((p, q) => q[1] - p[1])
                .map(([k, v]) => `${k} ${Math.round((v / f.length) * 100)}%`)
                .join(", "),
            ],
          ];
        }),
      ),
    );
  }
  console.log(`\n항복을 받은 공성: 한 판에 ${num(mean(games.map((g) => g.yields)))}번`);
  const chances = games.flatMap((g) => g.chances);
  if (chances.length > 0) {
    const share = (xs: readonly number[]) => [
      pct(xs.map((x) => x >= 0.9)),
      pct(xs.map((x) => x >= 0.4 && x < 0.9)),
      pct(xs.map((x) => x < 0.4)),
    ];
    table(
      "고를 수 있는 상대(해마다 봄, 야전 승률)",
      [
        "연차",
        "규모",
        "왕국·해",
        "방벽 평균",
        "맞춤 평균",
        "맞춤 90% 이상(쉬움)",
        "40~90%(겨룰 만함)",
        "40% 아래(어려움)",
      ],
      bands.flatMap(([a, b], i) =>
        SIZES.flatMap((size) => {
          const c = chances.filter((x) => x.size === size && bandOf(x.year) === i);
          if (c.length === 0) return [];
          return [
            [
              `${a}~${b}`,
              SIZE_NAME[size],
              String(c.length),
              `${num(mean(c.map((x) => x.fixed)) * 100, 0)}%`,
              `${num(mean(c.map((x) => x.best)) * 100, 0)}%`,
              ...share(c.map((x) => x.best)),
            ],
          ];
        }),
      ),
    );
  }
  const why = games.flatMap((g) => g.why);
  const show = (b: readonly Body[]) =>
    b.length === 0
      ? "—"
      : `${num(mean(b.map((x) => x.ability)), 0)} / ${num(mean(b.map((x) => x.cohesion)), 0)} / ${num(mean(b.map((x) => x.power)), 0)}`;
  table(
    "누가 얼마나 자랐나(봄, 출전 부대의 표시 능력 / 연대 / 유효 능력)",
    [
      "연차",
      "우리",
      "약소국 전체",
      "진 적 없는 약소국",
      "1~2번 진",
      "3번 넘게 진",
      "0 / 1~2 / 3+ 나라 수",
    ],
    Array.from({ length: years - 1 }, (_, i) => {
      const y = why.filter((w) => w.year === i + 1);
      const m = y.flatMap((w) => w.minors);
      const by = [
        m.filter((x) => x.beaten === 0),
        m.filter((x) => x.beaten > 0 && x.beaten < 3),
        m.filter((x) => x.beaten >= 3),
      ];
      return [
        String(i + 1),
        show(y.map((w) => w.us)),
        show(m),
        ...by.map(show),
        by.map((x) => num(x.length / games.length)).join(" / "),
      ];
    }),
  );
  const locks = [...new Set(why.flatMap((w) => w.middles))].sort();
  table(
    "중견국 넷이 막힌 까닭(봄, 한 판의 나라 수)",
    ["연차", ...locks],
    Array.from({ length: years - 1 }, (_, i) => {
      const m = why.filter((w) => w.year === i + 1).flatMap((w) => w.middles);
      return [
        String(i + 1),
        ...locks.map((l) => num(m.filter((x) => x === l).length / games.length)),
      ];
    }),
  );
  const minorFields = fights.filter((x) => !x.siege && x.size === "minor");
  table(
    "약소국 야전: 몇 번째로 이기러 가나",
    ["연차", "그 전까지 이긴 횟수", "전투", "승률", "유효 능력 나/적"],
    bands.flatMap(([a, b], i) =>
      (
        [
          [0, 0],
          [1, 2],
          [3, Infinity],
        ] as const
      ).flatMap(([lo, hi]) => {
        const f = minorFields.filter(
          (x) => bandOf(x.year) === i && x.beaten >= lo && x.beaten <= hi,
        );
        if (f.length === 0) return [];
        return [
          [
            `${a}~${b}`,
            lo === hi ? "0" : hi === Infinity ? "3+" : `${lo}~${hi}`,
            String(f.length),
            pct(f.map((x) => x.won)),
            `${num(mean(f.map((x) => x.minePower)), 0)}/${num(mean(f.map((x) => x.theirPower)), 0)}`,
          ],
        ];
      }),
    ),
  );
  table(
    "판의 흐름(평균)",
    ["연차", "레벨", "공물", "영지", "위협도", "출전 유효 능력", "그해 왕국전", "그해 방어전"],
    Array.from({ length: years - 1 }, (_, i) => {
      const y = games.map((g) => g.years[i]!);
      return [
        String(i + 1),
        ...(["level", "tribute", "lands", "threat", "power", "fights", "home"] as const).map((k) =>
          num(mean(y.map((x) => x[k]))),
        ),
      ];
    }),
  );
}

const OPTIONS = "n seed years form keep pick duel set out merge truce road prefer".split(" ");

function main(): void {
  // 잘못 쓴 옵션을 조용히 넘기면 바꾸지 않은 판을 재게 된다.
  for (const a of process.argv.slice(2)) {
    if (a.startsWith("--") && a !== "--" && !OPTIONS.includes(a.slice(2)))
      throw new Error(`unknown option ${a}`);
  }
  const content = withRoads(withValues(loadContent(), arg("set", "")), arg("road", ""));
  const n = Number(arg("n", "24"));
  const seed = Number(arg("seed", "1"));
  const years = Number(arg("years", "15"));
  const merge = arg("merge", "");
  if (merge !== "") {
    const all = merge.split(",").flatMap((f) => JSON.parse(readFileSync(f, "utf8")) as Game[]);
    console.log(`${all.length}판, 1~${years - 1}년 차`);
    report(all, years);
    return;
  }
  const t0 = performance.now();
  const games: Game[] = [];
  for (let i = 0; i < n; i += 1) {
    games.push(play(seed + i, years, content));
    process.stderr.write(`${i + 1}/${n} ${((performance.now() - t0) / 1000).toFixed(0)}s\n`);
  }
  const out = arg("out", "");
  if (out !== "") {
    writeFileSync(out, JSON.stringify(games));
    return;
  }
  console.log(`${process.argv.slice(2).join(" ")} (${n}판, 1~${years - 1}년 차)`);
  report(games, years);
}

main();
