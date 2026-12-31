import { writeFileSync } from "node:fs";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { autoSeason } from "@game/autoplay";
import { mapView } from "@game/forecast";
import { newGame } from "@game/newGame";
import { autoPrologue } from "@game/prologue";
import { serializeGame } from "@game/save";
import { dungeonDef } from "@game/territory";
import type { GameState } from "@game/types";

/**
 * 반복 측정(T152). 자동 진행이 중반(기본 5~15년 차)의 계절마다 무엇을 몇 번 바꾸는지 센다.
 * 계절 앞뒤의 상태를 견주므로 한 계절 안에서 되돌린 것은 세지 않는다. 누르는 횟수는 화면에서 따로 잰다.
 *
 *   pnpm exec vite-node tools/repeat-lab.ts -- [--n 30] [--seed 1] [--from 5] [--to 15] [--save 파일]
 *
 * --save는 첫 시드의 from년 차 첫 계절을 세이브로 적고 끝낸다(손으로 해 볼 판).
 */

const SEASONS = 4;
const PROLOGUE_TRIES = 20;

function arg(name: string, or: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : (process.argv[i + 1] ?? or);
}

function season(state: GameState, content: Content) {
  return autoSeason(
    state,
    "conquestVassal",
    content,
    { family: "courtship85", education: "focus" },
    { growth: "barracks", council: "follow", exiles: true, garrison: 2, house: "ally" },
    { formation: "advice", defend: true },
  );
}

function changes(a: GameState, b: GameState): Record<string, number> {
  const was = new Map(a.player.units.map((u) => [u.id, u]));
  const same = b.player.units.filter((u) => was.has(u.id));
  const posts = (s: GameState, id: string) =>
    [...(s.territories[id]?.garrison ?? [])].sort().join();
  const lands = new Set([...Object.keys(a.territories), ...Object.keys(b.territories)]);
  const kids = new Map((a.children ?? []).map((c) => [c.id, c.eduPolicy]));
  const policy = new Map(a.family.map((m) => [m.id, JSON.stringify(m.policy)]));
  return {
    "훈련 방침을 바꾼 부대": same.filter((u) => was.get(u.id)!.drill !== u.drill).length,
    "장군을 바꾼 부대": same.filter((u) => was.get(u.id)!.generalId !== u.generalId).length,
    "주둔을 바꾼 속국": [...lands].filter((id) => posts(a, id) !== posts(b, id)).length,
    "교육 방침": (b.children ?? []).filter((c) => kids.get(c.id) !== c.eduPolicy).length,
    "가문 방침": b.family.filter((m) => policy.get(m.id) !== JSON.stringify(m.policy)).length,
    "정찰 리포트": Object.values(b.intel).filter(
      (r) => JSON.stringify(a.intel[r.kingdomId]?.takenAt) !== JSON.stringify(r.takenAt),
    ).length,
    "늘어난 부대": b.player.units.length - same.length,
  };
}

function main(): void {
  const content = loadContent();
  const n = Number(arg("n", "30"));
  const seed = Number(arg("seed", "1"));
  const from = Number(arg("from", "5"));
  const to = Number(arg("to", "15"));
  const save = arg("save", "");
  const sum = new Map<string, number>();
  const seasons = new Map<string, number>();
  const add = (key: string, count: number) => {
    sum.set(key, (sum.get(key) ?? 0) + count);
    if (count > 0) seasons.set(key, (seasons.get(key) ?? 0) + 1);
  };
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    let state = autoPrologue(newGame(seed + i, content), content, PROLOGUE_TRIES);
    const visits = new Map<string, number>();
    for (let k = 0; k < (to - 1) * SEASONS; k += 1) {
      if (save !== "" && k === (from - 1) * SEASONS) {
        writeFileSync(save, serializeGame(state));
        console.log(save, state.clock, `레벨 ${state.lord.level}`, `공물 ${state.tribute}`);
        return;
      }
      const before = state;
      const open = mapView(before, content).nodes.filter(
        (x) => x.locked === undefined && x.kind !== "home" && x.territory === undefined,
      );
      const r = season(before, content);
      state = r.state;
      const { battles } = r.summary;
      const counted = k >= (from - 1) * SEASONS;
      let again = 0;
      let dungeons = 0;
      for (const b of battles) {
        if (dungeonDef(b.targetId, content) === undefined) continue;
        dungeons += 1;
        const seen = visits.get(b.targetId) ?? 0;
        if (seen > 0) again += 1;
        visits.set(b.targetId, seen + 1);
      }
      if (!counted) continue;
      total += 1;
      add("왕국 전투", battles.length - dungeons);
      add("던전 전투", dungeons);
      add("  갔던 던전에 또 간 전투", again);
      add(
        "  던전에서 이긴 전투",
        battles.filter((b) => b.won && dungeonDef(b.targetId, content)).length,
      );
      add(
        "반란·방어전",
        r.summary.rebellionBattles.length +
          r.summary.coalitionBattles.length +
          r.summary.heroBattles.length,
      );
      add("싸움이 없는 계절", battles.length === 0 ? 1 : 0);
      add("갈 곳이 없는 계절", open.length === 0 ? 1 : 0);
      add("부대 수", before.player.units.length);
      for (const [key, v] of Object.entries(changes(before, state))) add(key, v);
    }
  }
  console.log(`${n}판, ${from}~${to - 1}년 차, ${total}계절`);
  for (const [key, v] of sum) {
    const share = Math.round(((seasons.get(key) ?? 0) / total) * 100);
    console.log(`${key} | 계절마다 ${(v / total).toFixed(2)} | 있는 계절 ${share}%`);
  }
}

main();
