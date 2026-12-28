import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { BattleResult, Side } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { autoRun } from "@game/autoplay";
import { assignGeneral } from "@game/barracks";
import { rollBirth } from "@game/birth";
import {
  chronicle,
  chronicleName,
  chronicleUnitNo,
  goneUnits,
  syncChronicle,
  unitHistory,
} from "@game/chronicle";
import { conquer } from "@game/conquest";
import { yearlyEducation } from "@game/education";
import { advanceWeek, declareExpedition, resolveExpeditionBattle } from "@game/expedition";
import { nextUnitId } from "@game/facilities";
import { ageAllGenerals } from "@game/generals";
import { atRank } from "@game/levels";
import { sellUnit, settleMercenaries } from "@game/market";
import { marry } from "@game/marriage";
import { newGame } from "@game/newGame";
import { keepPrincess, resolvePrologue } from "@game/prologue";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import type { ChronicleKind, GameState } from "@game/types";
import { resolveRebellion, setRebellionFormation } from "@game/vassal";
import { BarracksScreen } from "@ui/campaign/BarracksScreen";
import { ChronicleScreen } from "@ui/campaign/ChronicleScreen";

/** T70(개선 기획서 I-10): 연대기. */

const content = loadContent();
const TARGET = "edel";

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function fake(winner: Side, extra: Partial<BattleResult> = {}): BattleResult {
  return {
    winner,
    reason: "hpSum",
    endRound: 8,
    duels: [],
    survivors: { a: 11, b: 11 },
    outUnits: { a: [], b: [] },
    fielded: { a: [], b: [] },
    stood: { a: [], b: [] },
    fallenGenerals: [],
    events: [],
    ...extra,
  } as BattleResult;
}

function start(seed = 3): GameState {
  const s = atRank(newGame(seed, content), "demon", content);
  delete s.prologue;
  return s;
}

function marchTo(s0: GameState, kind: "kingdom" | "dungeon", id: string): GameState {
  let s = must(
    declareExpedition(
      s0,
      { kind, id },
      Object.values(s0.player.formation.cells),
      s0.player.formation.reserves,
      content,
    ),
  );
  while (s.expeditions.at(-1)!.phase !== "battle") s = must(advanceWeek(s, "continue", content));
  return s;
}

const kinds = (s: GameState): ChronicleKind[] => s.chronicle.events.map((e) => e.kind);

/** 지휘관이 있는 채로 야전과 공성을 이겨 점령 선택에 선다. */
function conquered(): { s: GameState; led: string; general: string } {
  const s0 = start();
  const led = Object.values(s0.player.formation.cells)[0]!;
  const general = s0.player.generals[0]!.id;
  let s = marchTo(must(assignGeneral(s0, led, general, content)), "kingdom", TARGET);
  s = must(resolveExpeditionBattle(s, fake("a"), content));
  s = must(advanceWeek(s, "continue", content));
  s = must(resolveExpeditionBattle(s, fake("b"), content));
  return { s, led, general };
}

describe("전쟁의 기록", () => {
  it("야전 → 공성 → 점령이 차례로 한 번씩, 출전 부대와 지휘관과 함께 남는다", () => {
    const { s: s0, led, general } = conquered();
    const s = must(conquer(s0, "vassal", content));
    expect(kinds(s)).toEqual(["fieldWon", "firstWin", "siegeWon", "vassal"]);
    const field = s.chronicle.events[0]!;
    expect(field.place).toBe(TARGET);
    expect(field.units).toHaveLength(11);
    const unit = s.player.units.find((u) => u.id === led)!;
    expect(field.units).toContain(chronicleUnitNo(s.chronicle, unit));
    expect(field.people!.map((no) => chronicleName(s.chronicle, no))).toEqual([
      s.player.generals.find((g) => g.id === general)!.name,
    ]);
    expect(new Set(s.chronicle.events.map((e) => e.id)).size).toBe(s.chronicle.events.length);
  });

  it("같은 때 같은 사건은 다시 적지 않는다", () => {
    const s = start();
    const person = { id: "x", name: "사람" };
    chronicle(s, "retired", { people: [person] });
    chronicle(s, "retired", { people: [person] });
    chronicle(s, "retired", { people: [{ id: "y", name: "다른 사람" }] });
    expect(s.chronicle.events).toHaveLength(2);
  });

  it("던전 전투는 남기지 않고, 그 부대의 첫 승리만 한 번 남긴다", () => {
    const dungeon = content.dungeons.find((d) => d.kind === "frontier")!.id;
    const s0 = newGame(3, content);
    delete s0.prologue;
    let s = marchTo(s0, "dungeon", dungeon);
    s = must(resolveExpeditionBattle(s, fake("a"), content));
    expect(kinds(s)).toEqual(["firstWin"]);
    expect(s.chronicle.events[0]!.place).toBe(dungeon);
    while (s.expeditions.some((e) => e.phase !== "done")) {
      s = must(advanceWeek(s, "continue", content));
    }
    s = marchTo(s, "dungeon", dungeon);
    const before = new Set(s.chronicle.events[0]!.units);
    s = must(resolveExpeditionBattle(s, fake("a"), content));
    for (const e of s.chronicle.events.slice(1)) {
      expect(e.kind).toBe("firstWin");
      for (const no of e.units!) expect(before.has(no)).toBe(false);
    }
  });

  it("본거지를 되찾은 일과, 반란 패배 뒤의 독립이 남는다", () => {
    const won = must(resolvePrologue(newGame(1, content), fake("a"), content));
    expect(kinds(won)).toEqual(["reclaimed", "firstWin"]);
    const lost = must(resolvePrologue(newGame(1, content), fake("b"), content));
    expect(kinds(lost)).toEqual([]);

    const s0 = start();
    const id = s0.player.units[0]!.id;
    s0.territories[TARGET] = {
      kingdomId: TARGET,
      status: "vassal",
      since: s0.clock,
      garrison: [id],
      unrest: 80,
    };
    s0.rebellions = [{ kingdomId: TARGET, formation: null }];
    const ready = must(setRebellionFormation(s0, { F4: id }));
    expect(kinds(must(resolveRebellion(ready, fake("b"), content)))).toEqual([
      "rebellionLost",
      "independence",
    ]);
    expect(kinds(must(resolveRebellion(ready, fake("a"), content)))).toEqual([
      "rebellionWon",
      "firstWin",
    ]);
  });
});

describe("가문과 장군의 기록", () => {
  it("혼인, 출생, 성년, 은퇴", () => {
    const s = start();
    const wife = { ...keepPrincess(s, content, createRng(1)), affinity: 100 };
    s.family.push(wife);
    expect(marry(s, wife.id, content)).toBeUndefined();
    const child = rollBirth(s, s.family[0]!, 1, content, createRng(2))!.child;
    child.age = content.campaign.education.adultAge - 1;
    s.clock = { year: s.clock.year + 1, season: 0, week: 0 };
    yearlyEducation(s, content, createRng(3));
    for (const g of s.player.generals) {
      if (g.id !== child.id) g.age = content.campaign.aging.forcedRetire;
    }
    const old = s.player.generals.filter((g) => g.id !== child.id).length;
    ageAllGenerals(s, content, createRng(4));
    expect(kinds(s)).toEqual([
      "married",
      "born",
      "grown",
      ...Array.from({ length: old }, () => "retired"),
    ]);
    const [, born, grown] = s.chronicle.events;
    // 아이와 장군이 된 뒤의 그 사람은 같은 사람이다.
    expect(grown!.people).toEqual([born!.people![0]]);
    expect(born!.people!.map((no) => chronicleName(s.chronicle, no))).toEqual([
      child.name,
      wife.profile.name,
    ]);
  });
});

describe("부대 역사", () => {
  it("지휘관이 바뀌면 재임이 닫히고 열린다. 같은 주에 무른 배속은 남지 않는다", () => {
    const s0 = start();
    const u = s0.player.units[0]!;
    const [a, b] = s0.player.generals;
    let s = must(assignGeneral(s0, u.id, b!.id, content));
    s = must(assignGeneral(s, u.id, a!.id, content));
    const no = chronicleUnitNo(s.chronicle, u)!;
    expect(unitHistory(s.chronicle, no).commanders).toHaveLength(1);
    const from = s.clock;
    s = endSeason(s, content);
    s = must(assignGeneral(s, u.id, b!.id, content));
    const h = unitHistory(s.chronicle, no).commanders;
    expect(h.map((x) => chronicleName(s.chronicle, x.general))).toEqual([a!.name, b!.name]);
    expect(h[0]).toMatchObject({ from, to: s.clock, end: "moved" });
    expect(h[1]!.to).toBeUndefined();
    const again = structuredClone(s);
    syncChronicle(again);
    expect(again.chronicle).toEqual(s.chronicle);
  });

  it("전사와 은퇴가 재임의 끝에 적힌다. 전사한 장군도 그 전투의 지휘관이다", () => {
    const s0 = start();
    const led = Object.values(s0.player.formation.cells)[0]!;
    const g = s0.player.generals[0]!;
    const s1 = marchTo(must(assignGeneral(s0, led, g.id, content)), "kingdom", TARGET);
    const fallen = [{ side: "a", generalId: g.id, diedRoll: true }] as never;
    const s2 = must(resolveExpeditionBattle(s1, fake("b", { fallenGenerals: fallen }), content));
    expect(s2.chronicle.tenures[0]!.end).toBe("fell");
    expect(chronicleName(s2.chronicle, s2.chronicle.events[0]!.people![0]!)).toBe(g.name);

    const r0 = must(assignGeneral(start(), led, g.id, content));
    r0.clock = { year: r0.clock.year, season: 3, week: 0 };
    r0.player.generals.find((x) => x.id === g.id)!.age = content.campaign.aging.forcedRetire;
    const r1 = endSeason(r0, content);
    expect(r1.chronicle.tenures[0]!.end).toBe("retired");
    expect(kinds(r1)).toContain("retired");
  });

  it("판 부대의 id를 새 부대가 다시 써도 역사가 섞이지 않는다", () => {
    const { s: s0 } = conquered();
    let s = must(conquer(s0, "ruin", content));
    while (s.expeditions.some((e) => e.phase !== "done")) {
      s = must(advanceWeek(s, "continue", content));
    }
    const last = s.player.units.reduce((x, y) =>
      Number(x.id.slice(3)) > Number(y.id.slice(3)) ? x : y,
    );
    const oldNo = chronicleUnitNo(s.chronicle, last);
    s = must(sellUnit(s, last.id, content));
    expect(kinds(s).at(-1)).toBe("unitSold");
    const gone = goneUnits(s.chronicle);
    expect(gone.map((n) => n.name)).toEqual([last.name]);
    if (oldNo !== undefined) expect(gone[0]!.no).toBe(oldNo);

    // 이름까지 같은 새 부대라도 다른 부대다.
    const fresh = { ...structuredClone(last), id: nextUnitId(s.player.units) };
    expect(fresh.id).toBe(last.id);
    delete fresh.generalId;
    s.player.units.push(fresh);
    expect(chronicleUnitNo(s.chronicle, fresh)).toBeUndefined();
    s = must(assignGeneral(s, fresh.id, s.player.generals.at(-1)!.id, content));
    expect(chronicleUnitNo(s.chronicle, fresh)).not.toBe(gone[0]!.no);
  });

  it("계약이 끝난 용병이 떠난 부대에 남는다", () => {
    const s = start();
    const u = s.player.units.at(-1)!;
    u.mercenary = { fee: 1, seasons: 1, seasonsLeft: 1, kingdomId: TARGET };
    settleMercenaries(s, content, s.clock);
    expect(kinds(s)).toEqual(["unitLeft"]);
    expect(goneUnits(s.chronicle).map((n) => n.name)).toEqual([u.name]);
  });
});

describe("저장", () => {
  it("저장하고 불러와도 같다", () => {
    const { s } = conquered();
    expect(must(parseSave(serializeGame(s), content)).chronicle).toEqual(s.chronicle);
  });

  it("15의 세이브: 빈 연대기에서 시작하고, 거짓 첫 승리를 적지 않는다", () => {
    const s0 = start();
    const led = Object.values(s0.player.formation.cells)[0]!;
    const raw = JSON.parse(
      serializeGame(must(assignGeneral(s0, led, s0.player.generals[0]!.id, content))),
    ) as Record<string, unknown>;
    raw.saveVersion = 15;
    delete raw.chronicle;
    let s = must(parseSave(JSON.stringify(raw), content));
    expect(s.chronicle.since).toEqual(s.clock);
    expect(s.chronicle.events).toEqual([]);
    expect(s.chronicle.tenures).toHaveLength(1);
    expect(s.chronicle.tenures[0]!.from).toBeUndefined();
    const same = structuredClone(s);
    syncChronicle(same);
    expect(same.chronicle).toEqual(s.chronicle);
    s = must(resolveExpeditionBattle(marchTo(s, "kingdom", TARGET), fake("a"), content));
    expect(kinds(s)).toEqual(["fieldWon"]);
  });

  it("20년을 자동으로 이어도 사건과 이름이 겹치지 않고, 가리키는 번호가 모두 있다", () => {
    const s = autoRun(start(1), 80, "conquestVassal", content).state;
    const c = s.chronicle;
    expect(c.events.length).toBeGreaterThan(10);
    expect(new Set(c.events.map((e) => e.id)).size).toBe(c.events.length);
    const nos = new Set(c.names.map((n) => n.no));
    expect(nos.size).toBe(c.names.length);
    for (const e of c.events) {
      for (const no of [...(e.units ?? []), ...(e.people ?? [])]) expect(nos.has(no)).toBe(true);
    }
    // 한 부대에 열린 재임은 많아야 하나, 지금 배속과 같다.
    const open = c.tenures.filter((x) => x.to === undefined);
    expect(new Set(open.map((x) => x.unit)).size).toBe(open.length);
    expect(open).toHaveLength(s.player.units.filter((u) => u.generalId !== undefined).length);
    const back = parseSave(serializeGame(s), content);
    expect(back.ok).toBe(true);
  }, 120_000);
});

describe("화면", () => {
  it("연대기와 병영에 사건과 부대 역사가 보인다", () => {
    const { s: s0 } = conquered();
    const s = must(conquer(s0, "vassal", content));
    const html = renderToStaticMarkup(createElement(ChronicleScreen, { game: s }));
    const place = t(`kingdom.${TARGET}`);
    for (const k of ["fieldWon", "siegeWon", "vassal"]) {
      expect(html).toContain(t(`chronicle.${k}`, { place }));
    }
    expect(html).toContain(t("ui.chronicle.noGone"));
    const barracks = renderToStaticMarkup(createElement(BarracksScreen, { game: s }));
    expect(barracks).toContain(t("ui.history.title"));
    const empty = renderToStaticMarkup(createElement(ChronicleScreen, { game: start() }));
    expect(empty).toContain(t("ui.chronicle.none"));
  });
});
