import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadAudio } from "@content/audio";
import type { BattleEvent, Phase } from "@engine/battle/types";
import {
  soundsBetween,
  soundsForEvent,
  thinSounds,
  type SoundCue,
} from "@render/battle/battleSounds";
import { buildRoundTimeline, type UnitSnapshot } from "@render/battle/timeline";

/** T86: 이벤트 → 효과음 표와 솎아 내기. */

const catalog = loadAudio();

function unit(id: string, cell: UnitSnapshot["cell"], troop: string): UnitSnapshot {
  const side = id.startsWith("a") ? "a" : "b";
  return { id, side, cell, troop, hp: 100, maxHp: 100, morale: 80, alive: true };
}

const hit = (
  src: string,
  dst: string,
  phase: Phase,
  more: Partial<Extract<BattleEvent, { t: "hit" }>> = {},
): BattleEvent => ({
  t: "hit",
  round: 1,
  phase,
  src,
  dst,
  amount: 5,
  crit: false,
  bypass: false,
  covered: 0,
  ...more,
});
const ids = (e: BattleEvent, src?: UnitSnapshot) => soundsForEvent(e, src).map((s) => s.id);
const duel = (result: "aWin" | "bWin" | "draw"): BattleEvent => ({
  t: "duel",
  round: 0,
  cell: "F1",
  a: "a1",
  b: "b1",
  exchanges: [
    { aHp: 9, bHp: 8 },
    { aHp: 8, bHp: 5 },
    { aHp: 7, bHp: 0 },
  ],
  result,
  rout: false,
});

const front = unit("a1", "F1", "shield");
const back = unit("a2", "B1", "archer");
const mid = unit("a3", "M1", "priest");
const horse = unit("a4", "F7", "cavalry");
const foe = unit("b1", "F1", "shield");
const all = [front, back, mid, horse, foe];

describe("이벤트 → 효과음 표 (소리 지침 2.2절)", () => {
  it("모든 이벤트가 표대로 소리를 낸다", () => {
    expect(ids(duel("aWin"))).toEqual(["sfx.duel.start", "sfx.duel.clash", "sfx.duel.win"]);
    expect(ids(duel("draw"))).toEqual(["sfx.duel.start", "sfx.duel.clash", "sfx.duel.draw"]);
    expect(ids({ t: "phase", round: 1, phase: "initiativeFire" })).toEqual(["sfx.round"]);
    expect(ids({ t: "phase", round: 1, phase: "morale" })).toEqual([]);
    expect(ids(hit("a1", "b1", "frontClash"), front)).toEqual(["sfx.hit.melee"]);
    expect(ids(hit("a2", "b1", "rangedFire"), back)).toEqual(["sfx.hit.arrow"]);
    expect(ids(hit("a3", "b1", "middle"), mid)).toEqual(["sfx.hit.spell"]);
    expect(ids(hit("a4", "b1", "frontClash"), horse)).toEqual(["sfx.hit.charge"]);
    expect(
      ids(hit("a2", "b1", "rangedFire", { bypass: true, crit: true, covered: 3 }), back),
    ).toEqual(["sfx.hit.arrow", "sfx.hit.bypass", "sfx.hit.crit", "sfx.cover"]);
    expect(ids({ t: "heal", round: 1, src: "a3", dst: "a1", amount: 3 })).toEqual(["sfx.heal"]);
    const morale = (cause: "damage" | "sameLaneOut" | "generalFall"): BattleEvent => ({
      t: "morale",
      round: 1,
      unit: "a1",
      delta: -5,
      cause,
    });
    expect(ids(morale("generalFall"))).toEqual(["sfx.morale.shock"]);
    expect(ids(morale("damage"))).toEqual([]);
    expect(ids({ t: "out", round: 1, unit: "a1", cause: "hp" })).toEqual(["sfx.unit.fall"]);
    expect(ids({ t: "out", round: 1, unit: "a1", cause: "morale" })).toEqual(["sfx.unit.rout"]);
    const sub = { t: "sub", round: 1, side: "a", inUnit: "r1", cell: "F1" } as const;
    expect(ids({ ...sub, hp: 1, maxHp: 1, morale: 1 })).toEqual(["sfx.sub"]);
    expect(ids({ t: "gate", round: 1, src: "a2", amount: 3, gateHp: 9 })).toEqual([]);
    const end = { t: "end", round: 9 } as unknown as Extract<BattleEvent, { t: "end" }>;
    expect(ids({ ...end, winner: "a" })).toEqual(["jingle.victory"]);
    expect(ids({ ...end, winner: "b" })).toEqual(["jingle.defeat"]);
  });

  it("목록에 ready인 소리는 파일이 있고, 채널은 이름과 맞는다", () => {
    for (const [id, def] of Object.entries(catalog.sounds)) {
      const music = id.startsWith("bgm.") || id.startsWith("jingle.");
      const channel = music ? "music" : id.startsWith("sfx.ui.") ? "ui" : "sfx";
      expect(def.channel, id).toBe(channel);
      if (def.ready) {
        expect(existsSync(path.join(process.cwd(), `public/audio/${id}.ogg`)), id).toBe(true);
      }
    }
  });
});

describe("시간표의 소리", () => {
  it("결투는 시작, 주고받은 수만큼의 부딪힘, 결과 순서로 놓인다", () => {
    const tl = buildRoundTimeline(0, [duel("aWin")], all);
    expect(tl.sounds.map((s) => s.id)).toEqual([
      "sfx.duel.start",
      "sfx.duel.clash",
      "sfx.duel.clash",
      "sfx.duel.clash",
      "sfx.duel.win",
    ]);
    expect(tl.sounds.at(-1)!.at).toBeLessThan(tl.durationMs);
  });

  it("맞는 소리는 피해 숫자와 같은 때에, 활시위는 화살이 떠날 때 울린다", () => {
    const tl = buildRoundTimeline(
      1,
      [hit("a1", "b1", "frontClash"), hit("a2", "b1", "rangedFire", { crit: true })],
      all,
    );
    const at = (id: string) => tl.sounds.find((s) => s.id === id)!.at;
    const damage = tl.cues.filter((c) => c.kind === "damageNum").map((c) => c.at);
    expect(damage).toContain(at("sfx.hit.melee"));
    expect(damage).toContain(at("sfx.hit.crit"));
    expect(at("sfx.hit.arrow")).toBe(tl.cues.find((c) => c.kind === "projectile")!.at);
  });

  it("흐른 시간만큼 나눠 읽어도 빠지거나 겹치지 않는다", () => {
    const cues: SoundCue[] = [0, 16, 32, 40].map((at) => ({ at, id: "sfx.round" }));
    const got = [0, 16, 32].flatMap((t) => soundsBetween(cues, t, t + 16));
    expect(got.map((c) => c.at)).toEqual([0, 16, 32, 40]);
  });
});

describe("솎아 내기 (소리 지침 7절)", () => {
  const cues: SoundCue[] = [
    { at: 10, id: "sfx.round" },
    { at: 100, id: "sfx.hit.arrow", group: "a:rangedFire" },
    { at: 150, id: "sfx.hit.arrow", group: "a:rangedFire" },
    { at: 160, id: "sfx.hit.arrow", group: "b:rangedFire" },
    { at: 500, id: "sfx.unit.fall" },
  ];
  const base = { speed: 1, groupSpeed: catalog.rules.groupSpeed, mode: "full", spans: [] } as const;

  it("1·2배속은 그대로, 4배속은 hit을 진영·단계마다 하나로 묶는다", () => {
    expect(thinSounds(cues, base)).toEqual(cues);
    expect(thinSounds(cues, { ...base, speed: 2 })).toEqual(cues);
    expect(thinSounds(cues, { ...base, speed: 4 }).map((c) => c.at)).toEqual([10, 100, 160, 500]);
  });

  it("하이라이트는 건너뛴 장면의 소리를 빼고, 결과만 보기는 전투음이 없다", () => {
    const spans = [{ start: 480, end: 900, reason: "generalOut" }] as const;
    expect(thinSounds(cues, { ...base, mode: "highlight", spans }).map((c) => c.at)).toEqual([500]);
    expect(thinSounds(cues, { ...base, mode: "result" })).toEqual([]);
  });
});
