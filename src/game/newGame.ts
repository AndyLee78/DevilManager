import type { Content } from "@content/schema";
import type { TroopId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { assignFormation } from "./formation";
import { generateKingdom } from "./kingdomGen";
import { createNameBook, demonName, unitName } from "./names";
import { assignPortraits } from "./portraits";
import type {
  DungeonState,
  GameState,
  GeneralState,
  KingdomState,
  LordState,
  UnitState,
} from "./types";
import { generalFromAbility, statsFromAbility } from "./units";

/** 3단계 T27: 군주 시작 상태. 레벨 1, 경험 0, 잔불, 위협도 0. */
export const INITIAL_LORD: Readonly<LordState> = { level: 1, xp: 0, rank: "ember", threat: 0 };

/**
 * 새 게임(2단계 T14). 시작 로스터와 가신은 기획서 9장, 왕국은 kingdoms.json의 seed로 만든다.
 * 같은 seed면 JSON까지 같은 상태가 나온다.
 */
export function newGame(seed: number, content: Content): GameState {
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

  const dungeons: Record<string, DungeonState> = {};
  for (const def of content.dungeons) {
    dungeons[def.id] = { id: def.id, lastRewardAt: null };
  }

  const state: GameState = {
    saveVersion: 2,
    seed,
    rngState: rng.getState(),
    clock: { year: start.year, season: 0, week: 0 },
    decisionsLeft: content.campaign.season.decisions,
    tribute: start.tribute,
    player: {
      units,
      generals,
      formation: assignFormation(units, start.formationTactic, content),
      facilities: { ...start.facilities },
    },
    kingdoms,
    dungeons,
    intel: {},
    pendingScouts: [],
    news: [],
    expedition: null,
    battleHistory: [],
    log: [],
    awayWeeks: {},
    lord: { ...INITIAL_LORD },
    construction: null,
    territories: {},
    rebellions: [],
  };
  assignPortraits(state, content);
  return state;
}
