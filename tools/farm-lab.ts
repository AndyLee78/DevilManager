import { spawn } from "node:child_process";
import { loadContent } from "@content/load";
import { createRng } from "@engine/rng";
import { trainArmy } from "@game/autoplay";
import {
  advanceWeek,
  declareExpedition,
  resolveExpeditionBattle,
  setExpeditionFormation,
  startExpeditionBattle,
} from "@game/expedition";
import { mapView } from "@game/forecast";
import { tacticFormation } from "@game/intelPolicy";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import { endSeason } from "@game/season";
import type { GameState, TacticId, UnitState } from "@game/types";
import { unitPower } from "@game/units";
import { resolveVanguard, vanguardError } from "@game/vanguard";
import { assignGenerals, must, run, toBattle, vanguardWith } from "./opening-play";

/**
 * 같은 약소국을 되풀이해 치는 사람의 첫 3년(T181). 재미 점검의 고수를 흉내 낸다: 정찰하지 않고, 전술 하나를
 * 고른 채, 남은 큰 결정을 모두 원정에 쓴다. 상대는 지금 가장 약한 약소국이다. 우리가 눈에 띄게 약하면 변방 던전을 돈다.
 *
 *   pnpm exec vite-node tools/farm-lab.ts -- [--seeds 40] [--jobs 10] [--tactic obliqueLeft|wings|mixed]
 *     [--win 2] [--scaled] [--taper 50,70] [--lead 10,20] [--growth 8] [--pull 0.1] [--eval 1] [--years 3]
 *
 * --win: 이긴 부대의 연대 +4를 이 값으로. --scaled: 상대보다 셀수록 덜 오른다(눈금 차이 0.5 미만 4, 1.5 미만 2, 그 이상 1).
 * --taper: 우리 연대가 높을수록 덜 오른다. --eval: 왕국이 우리 배치를 듣고 맞설 확률.
 * --growth: 왕국의 계절 연대 성장. --pull: 왕국이 진 뒤 신병으로 연대가 깎이는 비율.
 * 게임 데이터는 바꾸지 않는다.
 */

const args = process.argv.slice(2);
const arg = (k: string, d: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1]! : d;
};
const content = loadContent();
/** --years 6: 몇 년을 볼지(기본 3). */
const YEARS = Number(arg("--years", "3"));
const SEASONS = YEARS * 4;
const SHY = -0.8;
const after = content.campaign.battleAftermath;
after.winCoh = Number(arg("--win", String(after.winCoh)));
after.reserveWinCoh = Math.min(after.reserveWinCoh, after.winCoh / 2);
const BASE = { win: after.winCoh, reserve: after.reserveWinCoh };
const SCALED = args.includes("--scaled");
const ai = content.campaign.kingdomAi;
ai.growthCoh = Number(arg("--growth", String(ai.growthCoh)));
ai.recruitPull = Number(arg("--pull", String(ai.recruitPull)));
ai.evalChance = Number(arg("--eval", String(ai.evalChance)));
/** --taper 50,70: 연대가 첫 값 이상이면 승리로 오르는 연대가 절반, 둘째 값 이상이면 4분의 1. */
const TAPER = arg("--taper", "") === "" ? undefined : arg("--taper", "").split(",").map(Number);
/** --lead 10,20: 왕국을 이겼을 때, 상대의 평균 연대보다 첫 값 이상 높은 부대는 절반, 둘째 값 이상은 4분의 1만 오른다. */
const LEAD = arg("--lead", "") === "" ? undefined : arg("--lead", "").split(",").map(Number);
const TACTIC = arg("--tactic", "obliqueLeft");

interface Year {
  wars: number;
  won: number;
  /** 눈금 차이의 합(우리 − 상대). */
  gap: number;
  ours: number;
  theirs: number;
  close: number;
}
interface Out {
  years: Year[];
  fiend: number[];
  demon: number[];
  coh: number[][];
  /** 판마다 마지막 해 왕국전의 승률. */
  last: number[];
}

const mean = (l: readonly number[]) => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
const powerOfUnits = (u: readonly UnitState[]) => mean(u.map((x) => unitPower(x, content))) / 10;
const coh = (u: readonly UnitState[]) => mean(u.map((x) => x.cohesion));
const fielded = (s: GameState) => {
  const ids = new Set(Object.values(s.player.formation.cells));
  return s.player.units.filter((u) => ids.has(u.id));
};

function attack(
  state: GameState,
  target: { kind: "kingdom" | "dungeon"; id: string },
  tactic: TacticId,
): { state: GameState; won: boolean; left: number } | undefined {
  const f = state.player.formation;
  const declared = declareExpedition(
    state,
    target,
    Object.values(f.cells) as string[],
    f.reserves,
    content,
  );
  if (!declared.ok) return undefined;
  let s = toBattle(declared.state, content);
  const t = tacticFormation(s, tactic, content);
  s = must(setExpeditionFormation(s, t.cells, t.reserves, content));
  const result = run(startExpeditionBattle(s, content, { recordEvents: false }));
  if (SCALED && target.kind === "kingdom") {
    const d = powerOfUnits(fielded(s)) - powerOfUnits(s.kingdoms[target.id]!.units);
    after.winCoh = d < 0.5 ? BASE.win : d < 1.5 ? BASE.win / 2 : BASE.win / 4;
    after.reserveWinCoh = after.winCoh / 2;
  }
  const foes = target.kind === "kingdom" ? coh(s.kingdoms[target.id]!.units) : undefined;
  const before = new Map(s.player.units.map((u) => [u.id, u.cohesion]));
  s = must(resolveExpeditionBattle(s, result, content));
  if (result.winner === "a" && (TAPER !== undefined || LEAD !== undefined)) {
    s = structuredClone(s);
    for (const u of s.player.units) {
      const was = before.get(u.id) ?? u.cohesion;
      const cut = (x: number, [half, quarter]: readonly number[]) =>
        x >= quarter! ? 0.25 : x >= half! ? 0.5 : 1;
      const keep =
        (TAPER === undefined ? 1 : cut(was, TAPER)) *
        (LEAD === undefined || foes === undefined ? 1 : cut(was - foes, LEAD));
      if (u.cohesion > was) u.cohesion = was + (u.cohesion - was) * keep;
    }
  }
  after.winCoh = BASE.win;
  after.reserveWinCoh = BASE.reserve;
  for (let i = 0; i < 30 && s.expeditions.some((e) => e.phase !== "done"); i += 1) {
    const phase = s.expeditions.find((e) => e.phase !== "done")!.phase;
    s = must(advanceWeek(s, phase === "siege" ? "retreat" : "continue", content));
  }
  return { state: s, won: result.winner === "a", left: result.survivors.a };
}

function play(seed: number, out: Out): void {
  const rng = createRng(seed * 77);
  const pick = (): TacticId =>
    TACTIC === "mixed"
      ? (["bulwark", "wedge", "wings"] as const)[rng.int(0, 2)]!
      : (TACTIC as TacticId);
  let s = assignGenerals(autoPrologue(newGame(seed, content), content, 20), content);
  let fiend = SEASONS;
  let demon = SEASONS;
  let lastWars = 0;
  let lastWon = 0;
  for (let k = 0; k < SEASONS; k += 1) {
    const now = s.clock.season;
    const year = (out.years[Math.floor(k / 4)] ??= {
      wars: 0,
      won: 0,
      gap: 0,
      ours: 0,
      theirs: 0,
      close: 0,
    });
    s = trainArmy(assignGenerals(s, content), content);
    for (let i = 0; i < 2 && vanguardError(s) === undefined; i += 1) {
      s = must(resolveVanguard(s, run(vanguardWith(s, pick(), content)), content));
    }
    for (let tries = 0; tries < 6 && s.clock.season === now && s.decisionsLeft > 0; tries += 1) {
      const ours = powerOfUnits(fielded(s));
      const minors =
        s.lord.rank === "ember"
          ? []
          : mapView(s, content)
              .nodes.filter(
                (n) =>
                  n.kind === "kingdom" &&
                  n.locked === undefined &&
                  !n.foughtThisSeason &&
                  n.territory === undefined &&
                  content.kingdoms.find((d) => d.id === n.id)!.size === "minor",
              )
              .map((n) => ({ id: n.id, p: powerOfUnits(s.kingdoms[n.id]!.units) }))
              .sort((a, b) => a.p - b.p);
      const foe = minors[0];
      const den = content.dungeons
        .filter((d) => d.kind === "frontier")
        .find((d) => {
          const at = s.dungeons[d.id]?.lastRewardAt;
          return at == null || at.year !== s.clock.year || at.season !== s.clock.season;
        });
      const shy = foe === undefined || ours - foe.p < SHY;
      let r =
        shy && den !== undefined ? attack(s, { kind: "dungeon", id: den.id }, pick()) : undefined;
      if (r === undefined && foe !== undefined) {
        const theirs = coh(s.kingdoms[foe.id]!.units);
        const mine = coh(fielded(s));
        r = attack(s, { kind: "kingdom", id: foe.id }, pick());
        if (r !== undefined) {
          year.wars += 1;
          year.gap += ours - foe.p;
          year.ours += mine;
          year.theirs += theirs;
          if (r.won) year.won += 1;
          if (k >= SEASONS - 4) {
            lastWars += 1;
            if (r.won) lastWon += 1;
          }
          if (!r.won || r.left <= 7) year.close += 1;
        }
      }
      if (r === undefined) break;
      s = r.state;
      if (fiend === SEASONS && s.lord.rank !== "ember") fiend = k;
      if (demon === SEASONS && s.lord.rank === "demon") demon = k;
    }
    if (s.clock.season === now) s = endSeason(s, content);
    (out.coh[k] ??= []).push(coh(fielded(s)));
  }
  out.last.push(lastWars === 0 ? 0 : lastWon / lastWars);
  out.fiend.push(fiend);
  out.demon.push(demon);
}

const fresh = (): Out => ({ years: [], fiend: [], demon: [], coh: [], last: [] });
const WORKER = arg("--worker", "");
if (WORKER !== "") {
  const out = fresh();
  for (const seed of WORKER.split(",").map(Number)) play(seed, out);
  process.stdout.write(`\n@@${JSON.stringify(out)}\n`);
} else {
  const seeds = Array.from({ length: Number(arg("--seeds", "40")) }, (_, i) => i + 1);
  const jobs = Math.min(Number(arg("--jobs", "10")), seeds.length);
  const parts = await Promise.all(
    Array.from(
      { length: jobs },
      (_, j) =>
        new Promise<Out>((resolve, reject) => {
          const mine = seeds.filter((_s, i) => i % jobs === j).join(",");
          const child = spawn(
            "pnpm",
            ["exec", "vite-node", "tools/farm-lab.ts", "--", "--worker", mine, ...args],
            { shell: true, stdio: ["ignore", "pipe", "inherit"] },
          );
          let text = "";
          child.stdout.on("data", (d: Buffer) => (text += d.toString()));
          child.on("close", (code) => {
            if (code !== 0) reject(new Error(`worker exited ${code}`));
            else resolve(JSON.parse(text.slice(text.indexOf("@@") + 2)) as Out);
          });
        }),
    ),
  );
  const mid = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1]! + 1;
  const pct = (a: number, b: number) => `${Math.round((100 * a) / Math.max(1, b))}%`;
  const out = args.join(" ");
  const fiend = parts.flatMap((p) => p.fiend);
  const demon = parts.flatMap((p) => p.demon);
  console.log(
    `RESULT [${out}] 흉마귀 ${mid(fiend)}계절째 · 악마 중앙값 ${mid(demon)}계절째, ${YEARS}년 안 ${pct(demon.filter((d) => d < SEASONS).length, demon.length)}`,
  );
  const last = parts.flatMap((p) => p.last);
  const many = (f: (x: number) => boolean) => last.filter(f).length;
  console.log(
    `RESULT   마지막 해에 모두 이긴 판 ${many((x) => x === 1)}, 섞인 판 ${many((x) => x > 0 && x < 1)}, 한 번도 못 이긴 판 ${many((x) => x === 0)}`,
  );
  for (let y = 0; y < YEARS; y += 1) {
    const sum = (k: keyof Year) => parts.reduce((a, p) => a + (p.years[y]?.[k] ?? 0), 0);
    const n = sum("wars");
    const avg = (k: keyof Year, d = 0) => (sum(k) / Math.max(1, n)).toFixed(d);
    const end = mean(parts.flatMap((p) => p.coh[y * 4 + 3] ?? [])).toFixed(0);
    console.log(
      `RESULT   ${y + 1}년 차: 왕국전 한 판에 ${(n / seeds.length).toFixed(1)}번, 승률 ${pct(sum("won"), n)}, 접전(지거나 7부대 이하로 이김) ${pct(sum("close"), n)}, 눈금 차 ${avg("gap", 1)}, 연대 ${avg("ours")} 대 ${avg("theirs")}, 연말 우리 연대 ${end}`,
    );
  }
}
