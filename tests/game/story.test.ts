import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import { autoRun } from "@game/autoplay";
import { assignGeneral } from "@game/barracks";
import { chronicle, chronicleBattle, syncChronicle } from "@game/chronicle";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import type { Result } from "@game/result";
import { parseSave, serializeGame } from "@game/save";
import { endSeason } from "@game/season";
import { historyStories } from "@game/story";
import { troopRow } from "@game/generals";
import { successors } from "@game/succession";
import type { GameState, GeneralState, NewsItem } from "@game/types";

/** T71(개선 기획서 I-13): 이력에서 나오는 사건. */

const content = loadContent();
const aging = content.campaign.aging;
const adult = content.campaign.education.adultAge;

function must(r: Result<GameState>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function start(seed = 3): GameState {
  const s = atRank(newGame(seed, content), "demon", content);
  delete s.prologue;
  return s;
}

const KEYS = ["advice", "adviceComrade", "reunion", "reunionBattle", "rivalCommand", "rivalFirst"];

/** 이번 계절에 들어온 이력 사건. */
function stories(s: GameState): NewsItem[] {
  return s.news.filter(
    (n) =>
      n.when.year === s.clock.year &&
      n.when.season === s.clock.season &&
      KEYS.includes(n.textKey.replace("news.person.", "")),
  );
}

function nextSpring(s0: GameState): GameState {
  let s = s0;
  const { year } = s.clock;
  while (s.clock.year === year) s = endSeason(s, content);
  return s;
}

function addGeneral(s: GameState, id: string, over: Partial<GeneralState> = {}): GeneralState {
  const g: GeneralState = {
    ...structuredClone(s.player.generals[0]!),
    id,
    name: `장군-${id}`,
    age: 25,
    retired: false,
    ...over,
  };
  s.player.generals.push(g);
  return g;
}

/** 첫 부대를 이끄는 장군이 다음 봄에 반드시 은퇴한다. 나머지 장군은 젊다. */
function leaving(): GameState {
  const s0 = start();
  const s = must(assignGeneral(s0, s0.player.units[0]!.id, s0.player.generals[0]!.id, content));
  // 후임 후보가 첫 부대와 열이 맞게 둔다(T186).
  const row = troopRow(s.player.units[0]!, content);
  for (const g of s.player.generals) Object.assign(g, { age: 25, naturalRow: row });
  s.player.generals[0]!.age = aging.forcedRetire - 1;
  return s;
}

describe("후임 추천", () => {
  it("함께 싸운 장군이 없으면 그 부대에 가장 알맞은 장군의 이름을 댄다", () => {
    const s = nextSpring(leaving());
    const unit = s.player.units[0]!;
    const [item, ...rest] = stories(s);
    expect(rest).toEqual([]);
    expect(item).toMatchObject({
      textKey: "news.person.advice",
      confirmed: true,
      params: {
        name: s.player.generals[0]!.name,
        unit: unit.name,
        heir: successors(s, unit, content)[0]!.general.name,
      },
    });
  });

  it("같은 전투를 지휘한 장군이 있으면 능력이 낮아도 그 장군이 먼저다", () => {
    let s = leaving();
    const [u1, u2] = s.player.units;
    const friend = addGeneral(s, "friend");
    for (const k of Object.keys(friend.stats) as (keyof typeof friend.stats)[]) friend.stats[k] = 1;
    s = must(assignGeneral(s, u2!.id, friend.id, content));
    chronicleBattle(s, s, "fieldWon", "edel", new Set([u1!.id, u2!.id]));
    const year = s.clock.year;
    s = endSeason(s, content);
    s = nextSpring(must(assignGeneral(s, u2!.id, null, content)));
    expect(stories(s).map((n) => [n.textKey, n.params])).toEqual([
      [
        "news.person.adviceComrade",
        {
          name: s.player.generals[0]!.name,
          unit: u1!.name,
          heir: friend.name,
          kingdom: "edel",
          year,
        },
      ],
    ]);
  });

  it("열이 맞는 장군이 없으면 후임의 이름을 대지 않는다(T186)", () => {
    const s = leaving();
    const row = troopRow(s.player.units[0]!, content);
    for (const g of s.player.generals.slice(1)) g.naturalRow = row === "B" ? "F" : "B";
    expect(stories(nextSpring(s))).toEqual([]);
  });

  it("맡길 장군이 없거나, 부대 없이 은퇴했으면 나오지 않는다", () => {
    const alone = leaving();
    alone.player.generals = alone.player.generals.slice(0, 1);
    expect(stories(nextSpring(alone))).toEqual([]);

    const idle = start();
    for (const g of idle.player.generals) g.age = 25;
    idle.player.generals[0]!.age = aging.forcedRetire - 1;
    const s = nextSpring(idle);
    expect(s.player.generals[0]!.retired).toBe(true);
    expect(stories(s)).toEqual([]);
  });
});

describe("옛 부대와 재회", () => {
  function parted(battle: boolean): { s: GameState; unit: string; general: string } {
    const s0 = start();
    for (const g of s0.player.generals) g.age = 25;
    const unit = s0.player.units[0]!.id;
    const general = s0.player.generals[0]!.id;
    let s = must(assignGeneral(s0, unit, general, content));
    if (battle) chronicleBattle(s, s, "siegeLost", "edel", new Set([unit]));
    s = endSeason(s, content);
    s = must(assignGeneral(s, unit, null, content));
    return { s, unit, general };
  }

  it("계절이 지난 뒤 돌아오면 한 번 나오고, 함께 치른 전투가 있으면 그 전투를 말한다", () => {
    for (const battle of [false, true]) {
      const { s: s0, unit, general } = parted(battle);
      expect(stories(endSeason(s0, content))).toEqual([]);
      let s = endSeason(s0, content);
      s = endSeason(must(assignGeneral(s, unit, general, content)), content);
      expect(stories(s).map((n) => n.textKey)).toEqual([
        battle ? "news.person.reunionBattle" : "news.person.reunion",
      ]);
      expect(stories(s)[0]!.params["year"]).toBe(1);
      expect(stories(endSeason(s, content))).toEqual([]);
    }
  });

  it("같은 계절에 뗐다 다시 붙이거나 다른 장군이 맡으면 재회가 아니다", () => {
    const { s, unit, general } = parted(true);
    s.clock.week += 1;
    expect(stories(endSeason(must(assignGeneral(s, unit, general, content)), content))).toEqual([]);
    const other = s.player.generals.find((g) => g.id !== general)!;
    const later = endSeason(s, content);
    expect(
      stories(endSeason(must(assignGeneral(later, unit, other.id, content)), content)),
    ).toEqual([]);
  });
});

describe("성년 형제의 지휘권 경쟁", () => {
  /** 이번 계절에 막내가 성년이 된 상태. */
  function grownNow(): { s: GameState; young: GeneralState } {
    const s = start();
    const young = addGeneral(s, "young", { age: adult, origin: "family" });
    chronicle(s, "grown", { people: [young] });
    return { s, young };
  }

  it("손위가 부대를 이끌면 그 부대를, 아니면 빈 부대를 두고 겨룬다", () => {
    const { s, young } = grownNow();
    const elder = addGeneral(s, "elder", { age: adult + 4, origin: "family" });
    expect(historyStories(s, content).map((n) => [n.textKey, n.params])).toEqual([
      ["news.person.rivalFirst", { name: young.name, elder: elder.name }],
    ]);
    const unit = s.player.units[0]!;
    unit.generalId = elder.id;
    syncChronicle(s);
    expect(historyStories(s, content).map((n) => [n.textKey, n.params])).toEqual([
      ["news.person.rivalCommand", { name: young.name, elder: elder.name, unit: unit.name }],
    ]);
  });

  it("형제가 없거나, 가문 출신이 아니거나, 은퇴했거나, 같은 봄에 성년이 됐으면 나오지 않는다", () => {
    expect(historyStories(grownNow().s, content)).toEqual([]);
    const old = grownNow();
    addGeneral(old.s, "elder", { age: 55, origin: "family", retired: true });
    expect(historyStories(old.s, content)).toEqual([]);
    const twin = grownNow();
    const other = addGeneral(twin.s, "twin", { age: adult, origin: "family" });
    chronicle(twin.s, "grown", { people: [other] });
    expect(historyStories(twin.s, content)).toEqual([]);
  });

  it("실제 성년 처리에서 나오고 다음 계절에는 나오지 않는다", () => {
    const s = start();
    for (const g of s.player.generals) g.age = 25;
    addGeneral(s, "elder", { age: adult + 4, origin: "family" });
    const { stats, lead, neg } = s.player.generals[0]!;
    s.children = [
      {
        id: "kid",
        name: "막내",
        sex: "F",
        age: adult - 1,
        motherId: "none",
        bornAt: { year: 1, season: 0, week: 0 },
        seed: { stats, lead, neg },
        shownRange: 0,
        traits: [],
        aptitude: "F",
      } as never,
    ];
    const grown = nextSpring(s);
    expect(stories(grown).map((n) => [n.textKey, n.params["name"]])).toEqual([
      ["news.person.rivalFirst", "막내"],
    ]);
    expect(stories(endSeason(grown, content))).toEqual([]);
  });
});

describe("이야기만 있다", () => {
  it("상태와 난수를 건드리지 않고, 저장했다 불러와도 남는다", () => {
    const s = nextSpring(leaving());
    const before = structuredClone(s);
    historyStories(s, content);
    expect(s).toEqual(before);
    expect(stories(must(parseSave(serializeGame(s), content)))).toEqual(stories(s));
  });

  it("문장이 두 언어에 모두 있고, 30년을 자동으로 이어도 소식 id가 겹치지 않는다", () => {
    for (const key of KEYS) expect(t(`news.person.${key}`)).not.toBe(`news.person.${key}`);
    // 이 시드는 연합군(T114) 없이 은퇴와 후임 추천이 나온다.
    let s = start(11);
    const seen: string[] = [];
    for (let i = 0; i < 120; i += 1) {
      s = autoRun(s, 1, "conquestVassal", content).state;
      seen.push(...stories(s).map((n) => n.id));
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen).size).toBe(seen.length);
  }, 60_000);
});
