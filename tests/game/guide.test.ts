import { describe, expect, it } from "vitest";
import { loadContent } from "@content/load";
import { chronicle } from "@game/chronicle";
import { createRng } from "@engine/rng";
import { autoSeason } from "@game/autoplay";
import {
  GUIDE_IDS,
  currentGoal,
  guideSpeakerGeneral,
  markGuideSeen,
  nextGuide,
  resetGuide,
  setGuideOff,
} from "@game/guide";
import { seasonSettleTotal } from "@game/forecast";
import { openReport } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import { parseSave, serializeGame } from "@game/save";
import { t } from "@content/text";
import type { GameState } from "@game/types";

/** 진행 안내(캠페인 도입 4절). */

const content = loadContent();

function seenAll(state: GameState, except: string[] = []): GameState {
  let s = state;
  for (const id of GUIDE_IDS) if (!except.includes(id)) s = markGuideSeen(s, id);
  return s;
}

describe("진행 안내", () => {
  it("새 게임 본부에서는 「결정 세 번」 안내부터, 본 뒤에는 다음으로 넘어간다", () => {
    const s = newGame(1, content);
    expect(nextGuide(s, "hq", content)).toBe("hqFirst");
    const after = markGuideSeen(s, "hqFirst");
    expect(nextGuide(after, "hq", content)).not.toBe("hqFirst");
    // 병영에서는 훈련 안내.
    expect(nextGuide(after, "barracks", content)).toBe("trainingPolicy");
  });

  it("배치 화면 안내는 배치 화면에서만, 던전이면 우두머리 안내가 붙는다", () => {
    let s = markGuideSeen(newGame(1, content), "hqFirst");
    delete s.prologue; // 탈환전을 마친 판(T49)
    // 첫해 봄의 본부에는 평의회 과제 안내 하나뿐이다(T176).
    expect(nextGuide(s, "hq", content)).toBe("councilFirst");
    expect(nextGuide(markGuideSeen(s, "councilFirst"), "hq", content)).toBeUndefined();
    s = autoSeason(s, "idle", content).state; // 계절이 지나 훈련 안내가 열린다
    s = markGuideSeen(s, "trainingPolicy");
    expect(nextGuide(s, "deploy", content)).toBe("deployColumns");
    s = markGuideSeen(s, "deployColumns");
    // 원정이 없으면 우두머리 안내는 건너뛴다.
    expect(nextGuide(s, "deploy", content)).toBe("deployOverlap");
  });

  it("끄면 아무것도 뜨지 않고, 다시 보기는 본 기록을 지우고 켠다", () => {
    const s = setGuideOff(newGame(1, content), true);
    expect(nextGuide(s, "hq", content)).toBeUndefined();
    const again = resetGuide(markGuideSeen(s, "hqFirst"));
    expect(again.guide).toEqual({ seen: [], off: false });
    expect(nextGuide(again, "hq", content)).toBe("hqFirst");
  });

  it("계절 끝 공물이 0 아래로 예상되면 빚 안내가 한 번 뜬다(Q-052)", () => {
    const s = seenAll(newGame(1, content), ["debtFirst"]);
    const settle = seasonSettleTotal(s, content);
    s.tribute = -settle;
    expect(nextGuide(s, "hq", content)).toBeUndefined();
    s.tribute = -settle - 1;
    expect(nextGuide(s, "hq", content)).toBe("debtFirst");
    expect(nextGuide(markGuideSeen(s, "debtFirst"), "hq", content)).toBeUndefined();
  });

  it("흉마귀가 되면 등급 안내, 그 뒤 본부에서 왕국 야전 안내", () => {
    let s = seenAll(atRank(newGame(1, content), "fiend", content), ["rankUp", "kingdomWar"]);
    expect(nextGuide(s, "hq", content)).toBe("rankUp");
    s = markGuideSeen(s, "rankUp");
    expect(nextGuide(s, "hq", content)).toBe("kingdomWar");
    expect(nextGuide(s, "barracks", content)).toBeUndefined();
  });

  it("3단계 흐름의 첫 공성·첫 속국·첫 반란 안내가 각각 뜬다", () => {
    const start = atRank(newGame(5, content), "demon", content);
    const base = seenAll(start, ["siegeFirst", "conquestChoice", "vassalFirst", "rebellionFirst"]);
    const siege = structuredClone(base);
    siege.expeditions = [
      {
        targetKind: "kingdom",
        targetId: "edel",
        units: [],
        reserves: [],
        phase: "siege",
        weeksLeftInPhase: 1,
        path: [],
        crossedSeason: false,
        weeksOut: 0,
        formation: { cells: {}, reserves: [] },
        home: true,
      },
    ];
    expect(nextGuide(siege, "expedition", content)).toBe("siegeFirst");
    const choose = structuredClone(siege);
    choose.expeditions[0]!.phase = "conquest";
    expect(nextGuide(choose, "expedition", content)).toBe("conquestChoice");
    const rebel = structuredClone(base);
    rebel.rebellions = [{ kingdomId: "edel", formation: null }];
    expect(nextGuide(rebel, "hq", content)).toBe("rebellionFirst");
    const vassal = structuredClone(base);
    vassal.territories.edel = {
      kingdomId: "edel",
      status: "vassal",
      since: { ...vassal.clock },
      garrison: [],
      unrest: content.campaign.conquest.vassalStartUnrest,
      tax: content.campaign.conquest.vassalTax,
    };
    expect(nextGuide(vassal, "other", content)).toBe("vassalFirst");
  });

  it("모든 안내에 문자열이 있고, 화자는 시작 가신이다", () => {
    for (const id of GUIDE_IDS) expect(t(`tutorial.${id}`)).not.toBe(`tutorial.${id}`);
    const s = newGame(1, content);
    expect(guideSpeakerGeneral(s, "front")?.naturalRow).toBe("F");
    expect(guideSpeakerGeneral(s, "back")?.naturalRow).toBe("B");
  });

  it("본 안내는 세이브로 이어지고, guide가 없던 세이브도 불러온다", () => {
    const s = markGuideSeen(newGame(1, content), "hqFirst");
    const back = parseSave(serializeGame(s), content);
    expect(back.ok && back.state.guide).toEqual({ seen: ["hqFirst"], off: false });
    const old = newGame(1, content);
    delete old.guide;
    const r = parseSave(serializeGame(old), content);
    expect(r.ok).toBe(true);
    if (r.ok) expect(nextGuide(r.state, "hq", content)).toBe("hqFirst");
  });
});

/** 전력 눈금이 gauge인 리포트가 있다. */
function seen(s: GameState, id: string, gauge: number): void {
  openReport(s, id, 2, content, createRng(1));
  s.intel[id]!.snapshot.powerGauge = gauge;
}

describe("지금 목표", () => {
  it("악마가 되면 길이 닿는 중견국을 권하고, 차지하면 다음 중견국을 권한다 (T164, Q-111)", () => {
    const f = atRank(newGame(1, content), "fiend", content);
    expect(currentGoal(f, content).key).toBe("goal.fiendFirst");
    chronicle(f, "fieldWon", { place: "edel" });
    expect(currentGoal(f, content).key).toBe("goal.fiend");
    const d = atRank(newGame(1, content), "demon", content);
    const middle = { key: "goal.demonMiddle", params: {}, kingdomId: "meridan" };
    // 정찰하기 전에도, 우리보다 약하다고 알아도 권한다.
    expect(currentGoal(d, content)).toEqual(middle);
    seen(d, "meridan", 1);
    expect(currentGoal(d, content)).toEqual(middle);
    // 동맹은 칠 수 없다.
    const allied = { ...d, alliance: { kingdomId: "meridan" } } as GameState;
    expect(currentGoal(allied, content).key).toBe("goal.demonFirst");
    d.territories.meridan = {
      kingdomId: "meridan",
      status: "ruined",
      since: { ...d.clock },
      garrison: [],
      tax: 0,
    };
    // 메리단에서 오스테라(1주)와 바이엔(2주)으로 길이 닿는다. 본거지에서 가까운 쪽을 권한다.
    expect(currentGoal(d, content)).toEqual({ ...middle, kingdomId: "ostera" });
    for (const id of ["ostera", "baien"]) seen(d, id, 10);
    expect(currentGoal(d, content).key).toBe("goal.demonMore");
  });

  it("등급마다 다음 등급의 레벨을 데이터에서 읽는다", () => {
    const s = newGame(1, content);
    const fiend = content.campaign.levels.ranks.find((r) => r.id === "fiend")!.level;
    const demon = content.campaign.levels.ranks.find((r) => r.id === "demon")!.level;
    expect(currentGoal(s, content)).toEqual({
      key: "goal.ember",
      params: { level: s.lord.level, need: fiend },
    });
    const f = atRank(s, "fiend", content);
    f.chronicle = { ...f.chronicle, events: [] };
    chronicle(f, "fieldWon", { place: "edel" });
    expect(currentGoal(f, content)).toEqual({
      key: "goal.fiend",
      params: { level: f.lord.level, need: demon },
    });
    const d = atRank(s, "demon", content);
    // 메리단이 우리보다 세면 중견국을 권하지 않는다(T164).
    seen(d, "meridan", 10);
    expect(currentGoal(d, content).key).toBe("goal.demonFirst");
    d.territories.edel = {
      kingdomId: "edel",
      status: "ruined",
      since: { ...d.clock },
      garrison: [],
      tax: 0,
    };
    expect(currentGoal(d, content)).toEqual({
      key: "goal.demonMore",
      params: { n: content.kingdoms.length - 1 },
    });
    d.rebellions = [{ kingdomId: "edel", formation: null }];
    expect(currentGoal(d, content).key).toBe("goal.rebellion");
  });
});
