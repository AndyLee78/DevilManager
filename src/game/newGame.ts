import { emptyChronicle } from "./chronicle";
import type { Content } from "@content/schema";
import type { TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { assignFormation } from "./formation";
import { lineageDef } from "./lineage";
import { generateKingdom } from "./kingdomGen";
import { createNameBook, demonName, unitName } from "./names";
import { rollMarket } from "./market";
import { initialCouncil, openCouncilYear } from "./council";
import { assignPortraits, defaultLordPortrait, lordPortraits } from "./portraits";
import { seedRoyals } from "./royals";
import type {
  DungeonState,
  GameState,
  GeneralState,
  KingdomState,
  LineageId,
  LordState,
  UnitState,
} from "./types";
import { generalFromAbility, statsFromAbility } from "./units";

/** 3단계 T27: 군주 시작 상태. 레벨 1, 경험 0, 잔불, 위협도 0. 출신(T37)은 newGame이 붙인다. */
export const INITIAL_LORD: Readonly<Omit<LordState, "lineage" | "freeScout" | "portraitId">> = {
  level: 1,
  xp: 0,
  rank: "ember",
  threat: 0,
};

/**
 * 새 게임(2단계 T14). 시작 로스터와 가신은 기획서 9장, 왕국은 kingdoms.json의 seed로 만든다.
 * 출신(4단계 T37, 기획서 5.1절)의 시작 보정을 더한다. 같은 seed와 출신이면 JSON까지 같은 상태가 나온다.
 * portraitId는 고른 군주 얼굴(T84). 없거나 그 혈족의 것이 아니면 시드로 정한다.
 */
export function newGame(
  seed: number,
  content: Content,
  lineage: LineageId = content.campaign.lineageDefault,
  portraitId?: string,
): GameState {
  const bonus = lineageDef(lineage, content).start;
  const start = content.campaign.start;
  const book = createNameBook();

  // 왕국을 먼저 만든다. 왕국 이름이 플레이어 이름에 밀려 바뀌지 않게, 왕국은 게임 seed와 무관하다.
  const kingdoms: Record<string, KingdomState> = {};
  for (const def of content.kingdoms) {
    kingdoms[def.id] = generateKingdom(def, content, book);
  }

  const rng = createRng(seed);
  const playerRng = rng.fork("player");

  const units: UnitState[] = [];
  for (const [troop, count] of Object.entries(start.roster) as [TroopId, number][]) {
    for (let i = 0; i < count; i += 1) {
      const ability = playerRng.int(start.ability[0], start.ability[1]);
      units.push({
        id: `p-u${units.length + 1}`,
        name: unitName(content, book, playerRng, "legion", troop),
        troop,
        stats: statsFromAbility(troop, ability, content),
        foundStat: ability,
        cohesion: playerRng.int(start.cohesion[0], start.cohesion[1]),
        aptitudeBonus: {},
        drill: null,
        since: start.year,
      });
    }
  }

  const generals: GeneralState[] = start.retainers.rows.map((row, i) =>
    generalFromAbility(
      {
        id: `p-g${i + 1}`,
        name: demonName(content, book, playerRng),
        ability: playerRng.int(start.retainers.ability[0], start.retainers.ability[1]),
        naturalRow: row,
      },
      content,
    ),
  );

  // 출신이 더하는 부대. 다른 출신과 로스터·가신이 같게 남도록 따로 가른 난수를 쓴다.
  if (bonus.extraUnit !== undefined) {
    const lineageRng = rng.fork("lineage");
    const { troop } = bonus.extraUnit;
    const ability = lineageRng.int(start.ability[0], start.ability[1]);
    units.push({
      id: `p-u${units.length + 1}`,
      name: unitName(content, book, lineageRng, "legion", troop),
      troop,
      stats: statsFromAbility(troop, ability, content),
      foundStat: ability,
      cohesion: bonus.extraUnit.cohesion ?? lineageRng.int(start.cohesion[0], start.cohesion[1]),
      aptitudeBonus: {},
      drill: null,
      since: start.year,
    });
  }
  const facilities = { ...start.facilities };
  if (bonus.barracks !== undefined) facilities.barracks += bonus.barracks;

  const dungeons: Record<string, DungeonState> = {};
  for (const def of content.dungeons) {
    dungeons[def.id] = { id: def.id, lastRewardAt: null };
  }

  const state: GameState = {
    saveVersion: 26,
    seed,
    rngState: rng.getState(),
    clock: { year: start.year, season: 0, week: 0 },
    decisionsLeft: content.campaign.season.decisions,
    tribute: start.tribute,
    player: {
      units,
      generals,
      formation: assignFormation(units, start.formationTactic, content),
      facilities,
    },
    kingdoms,
    dungeons,
    intel: {},
    prevIntel: {},
    pendingScouts: [],
    news: [],
    expeditions: [],
    battleHistory: [],
    log: [],
    chronicle: emptyChronicle(),
    awayWeeks: {},
    lord: {
      ...INITIAL_LORD,
      lineage,
      freeScout: bonus.freeFirstScout === true,
      portraitId:
        portraitId !== undefined && lordPortraits(lineage, content).includes(portraitId)
          ? portraitId
          : defaultLordPortrait(seed, lineage, content),
    },
    construction: null,
    territories: {},
    rebellions: [],
    family: [],
    courtship: null,
    // 본거지 탈환전(T49)으로 시작한다.
    prologue: { attempts: 0 },
    market: { listings: [], disbanded: [], exiles: [] },
    staff: { seats: {}, delegate: {}, report: [] },
    council: initialCouncil(),
  };
  // 왕족 명부(T38). 다른 내용이 바뀌지 않게 따로 가른 난수를 쓴다.
  seedRoyals(state, content, rng.fork("royals"), book);
  assignPortraits(state, content);
  rollMarket(state, content);
  openCouncilYear(state, content);
  return state;
}
