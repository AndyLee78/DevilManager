import { z } from "zod";
import type { Content } from "@content/schema";
import {
  ANNUAL_TASKS,
  cellIdSchema,
  powerIdSchema,
  cultureIdSchema,
  rowSchema,
  statIdSchema,
  tacticIdSchema,
  traditionIdSchema,
  troopIdSchema,
} from "@content/schema";
import { CURRENT_SAVE_VERSION, migrate } from "./migrations";
import { assignPortraits } from "./portraits";
import { fail, ok, type Result } from "./result";
import type { Clock, GameState } from "./types";

/**
 * 세이브(2단계 T20). 기술 설계서 8절.
 * GameState는 순수 JSON이라 JSON.stringify가 그대로 세이브 파일이다. 난수 상태(rngState)도 들어 있다.
 * 저장소 접근은 platform/storage.ts가 한다. 여기는 순수 함수만 둔다.
 */

/** 슬롯은 자동 1개와 수동 3개다. */
export const AUTO_SLOT = "auto";
export const MANUAL_SLOTS = ["manual1", "manual2", "manual3"] as const;
export const SAVE_SLOTS = [AUTO_SLOT, ...MANUAL_SLOTS] as const;
export type SaveSlot = (typeof SAVE_SLOTS)[number];

const intelLevel = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const clock = z.object({
  year: z.number().int(),
  season: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  week: z.number().int().min(0),
});
const statBlock = z.record(statIdSchema, z.number());
const earnedTradition = traditionIdSchema.exclude(["firstBlood"]);
const drill = z.enum(["front", "middle", "back", "formation", "joint"]);

const unit = z.object({
  id: z.string(),
  name: z.string(),
  troop: troopIdSchema,
  stats: statBlock,
  foundStat: z.number(),
  cohesion: z.number(),
  aptitudeBonus: z.partialRecord(cellIdSchema, z.number()),
  drill: drill.nullable(),
  generalId: z.string().optional(),
  mercenary: z
    .object({
      fee: z.number(),
      seasons: z.number().int().min(1),
      seasonsLeft: z.number().int().min(0),
      kingdomId: z.string(),
    })
    .optional(),
  since: z.number().int().optional(),
  traditions: z
    .array(
      z.object({
        id: earnedTradition,
        at: clock,
        place: z.string().optional(),
        kingdomId: z.string().optional(),
      }),
    )
    .optional(),
  routs: z.record(z.string(), z.array(clock)).optional(),
  relic: z.string().optional(),
});
const staffRole = z.enum(["drill", "steward", "spy", "governor"]);

const councilBase = z.object({
  territories: z.number().int().optional(),
  vassals: z.array(z.string()).optional(),
  familyGenerals: z.array(z.string()).optional(),
});

const listing = z.object({
  id: z.string(),
  kingdomId: z.string(),
  culture: cultureIdSchema,
  source: z.enum(["generated", "disbanded", "sold"]),
  unit,
  contract: z.object({ seasons: z.number().int().min(1) }).optional(),
  rare: z.boolean().optional(),
});

// 교육 방침(T44).
const eduPolicy = z.enum(["front", "middle", "back", "lead", "neg"]);
const education = z.array(z.object({ age: z.number().int(), policy: eduPolicy }));
const childAptitude = z.enum(["F", "M", "B", "flank"]);

const traitId = z.enum(["spear", "fortress", "arcana", "riding"]);

const general = z.object({
  id: z.string(),
  name: z.string(),
  age: z.number(),
  stats: statBlock,
  lead: z.number(),
  neg: z.number(),
  naturalRow: rowSchema,
  loyalty: z.number().optional(),
  origin: z.enum(["retainer", "surrendered", "awakened", "family", "exile", "prince"]),
  sex: z.enum(["f", "m"]).optional(),
  // 왕자(T143, 세이브 26).
  homeland: z.string().optional(),
  traits: z.array(traitId).min(1).optional(),
  // 깨어난 혈통 특성(T146, 세이브 27).
  bloodTrait: traitId.optional(),
  hostage: z.literal(true).optional(),
  adaptWeeksLeft: z.number().int().min(0),
  retired: z.boolean(),
  portraitId: z.string().optional(),
  // 가문 출신이 자란 기록(T68).
  upbringing: z
    .object({
      bornAt: clock,
      education: education.optional(),
      aptitude: childAptitude.optional(),
      grownAt: clock,
    })
    .optional(),
});
const formation = z.object({
  cells: z.partialRecord(cellIdSchema, z.string()),
  reserves: z.array(z.string()),
});

// 왕족 명부(T38).
const royalProfile = z.object({
  name: z.string(),
  traits: z.array(traitId).min(1),
  aura: z.enum(["finance", "training", "scouting", "morale", "craft", "command"]),
  stats: statBlock,
  lead: z.number(),
  neg: z.number(),
  portraitId: z.string().optional(),
});
const royal = z.object({
  id: z.string(),
  sex: z.enum(["f", "m"]),
  age: z.number().int().min(0),
  profile: royalProfile.optional(),
  prince: royalProfile.omit({ aura: true }).optional(),
});

/** 리포트 스냅샷 안쪽은 등급마다 모양이 달라 겉(등급, 전력 눈금)만 본다. */
const reportBase = z.object({ level: intelLevel, powerGauge: z.number() }).loose();

const endReason = z.enum([
  "bossDown",
  "gateBroken",
  "siegeHeld",
  "rout",
  "frontLanes",
  "hpSum",
  "defenderTie",
]);

const intelReport = z.object({
  kingdomId: z.string(),
  level: intelLevel,
  takenAt: clock,
  takenLevel: intelLevel,
  detected: z.boolean(),
  snapshot: reportBase,
  sighting: z.literal(true).optional(),
});

const gameStateSchema = z.object({
  saveVersion: z.literal(CURRENT_SAVE_VERSION),
  seed: z.number(),
  rngState: z.array(z.number()).min(1),
  clock,
  decisionsLeft: z.number().int(),
  tribute: z.number(),
  player: z.object({
    units: z.array(unit),
    generals: z.array(general),
    formation,
    // 성벽은 3단계 T30에 더했다. 그 전의 세이브는 0이다.
    facilities: z.object({
      training: z.number().int(),
      barracks: z.number().int(),
      wall: z.number().int().default(0),
      // 저택과 가정교사(4단계 T45). 없던 세이브는 저택 1, 가정교사 0.
      manor: z.number().int().min(1).optional(),
      tutors: z.number().int().min(0).optional(),
    }),
    workshop: z
      .object({
        gear: z.partialRecord(troopIdSchema, z.number().int().min(0)),
        forging: z.object({ troop: troopIdSchema, doneAt: clock }).optional(),
      })
      .optional(),
    relics: z.array(z.string()).optional(),
  }),
  kingdoms: z.record(
    z.string(),
    z.object({
      id: z.string(),
      units: z.array(unit),
      generals: z.array(general),
      formation,
      lastTactic: tacticIdSchema,
      supplyCutUntil: clock.optional(),
      routed: z.array(z.string()).optional(),
      betrayed: z.boolean().optional(),
      royals: z.array(royal),
      royalSeq: z.number().int().min(0),
    }),
  ),
  dungeons: z.record(
    z.string(),
    z.object({ id: z.string(), lastRewardAt: clock.nullable(), enteredAt: clock.optional() }),
  ),
  intel: z.record(z.string(), intelReport),
  // T64: 왕국마다 바로 앞 리포트 한 장.
  prevIntel: z.record(z.string(), intelReport),
  pendingScouts: z.array(
    z.object({
      kingdomId: z.string(),
      kind: z.enum(["scout", "force"]),
      arriveWeek: z.number().int(),
      detected: z.boolean(),
    }),
  ),
  news: z.array(
    z.object({
      id: z.string(),
      when: clock,
      kind: z.enum(["transfer", "trend", "person", "war", "dungeon", "forge"]),
      textKey: z.string(),
      params: z.record(z.string(), z.union([z.string(), z.number()])),
      confirmed: z.boolean(),
      wrong: z.boolean(),
    }),
  ),
  // 5단계 T52: 원정 목록(2개 전선). 원정마다 편성을 갖는다.
  expeditions: z.array(
    z.object({
      targetKind: z.enum(["kingdom", "dungeon"]),
      targetId: z.string(),
      units: z.array(z.string()),
      reserves: z.array(z.string()),
      phase: z.enum([
        "gather",
        "march",
        "confirm",
        "battle",
        "siege",
        "conquest",
        "return",
        "done",
      ]),
      weeksLeftInPhase: z.number().int(),
      path: z.array(z.string()),
      result: z.object({ won: z.boolean(), reason: endReason }).optional(),
      crossedSeason: z.boolean(),
      weeksOut: z.number().int(),
      // 3단계 T31: 야전 승리 뒤의 공성 준비.
      siege: z
        .object({
          field: z.object({ won: z.literal(true), reason: endReason }),
          playerOut: z.array(z.string()),
          kingdomOut: z.array(z.string()),
        })
        .optional(),
      reparation: z.number().optional(),
      formation,
      home: z.boolean(),
    }),
  ),
  battleHistory: z.array(
    z.object({
      kingdomId: z.string(),
      tactic: tacticIdSchema,
      won: z.boolean(),
      when: clock,
      shape: z.partialRecord(cellIdSchema, troopIdSchema).optional(),
    }),
  ),
  log: z.array(z.object({ when: clock, kind: z.string(), amount: z.number() })),
  // 연대기(T70).
  chronicle: z.object({
    since: clock.optional(),
    events: z.array(
      z.object({
        id: z.string(),
        when: clock,
        kind: z.enum([
          "reclaimed",
          "fieldWon",
          "fieldLost",
          "siegeWon",
          "siegeLost",
          "ruined",
          "vassal",
          "puppet",
          "rebellionWon",
          "rebellionLost",
          "independence",
          "coalitionWon",
          "coalitionLost",
          "heroesWon",
          "heroesLost",
          "landLost",
          "landRegained",
          "married",
          "allied",
          "allianceBroken",
          "born",
          "grown",
          "retired",
          "tradition",
          "relic",
          "firstWin",
          "unitSold",
          "unitLeft",
          "finale",
        ]),
        tradition: earnedTradition.optional(),
        relic: z.string().optional(),
        place: z.string().optional(),
        units: z.array(z.number().int()).optional(),
        people: z.array(z.number().int()).optional(),
      }),
    ),
    names: z.array(
      z.object({
        no: z.number().int(),
        kind: z.enum(["unit", "person"]),
        id: z.string(),
        name: z.string(),
        gone: z.literal(true).optional(),
        firstWinDone: z.literal(true).optional(),
      }),
    ),
    tenures: z.array(
      z.object({
        unit: z.number().int(),
        general: z.number().int(),
        from: clock.optional(),
        to: clock.optional(),
        end: z.enum(["fell", "retired", "moved", "unitGone"]).optional(),
      }),
    ),
  }),
  awayWeeks: z.record(z.string(), z.number()),
  lord: z.object({
    level: z.number().int().min(1),
    xp: z.number(),
    rank: z.enum(["ember", "fiend", "demon", "archdemon", "greatDemon", "overlord"]),
    threat: z.number(),
    calmSeasons: z.number().int().min(0).optional(),
    lineage: z.enum(["ember", "ironhorn", "shadow", "windmane"]),
    freeScout: z.boolean(),
    portraitId: z.string(),
    powers: z.array(powerIdSchema).optional(),
    powersSealedUntil: clock.optional(),
  }),
  construction: z
    .object({
      kind: z.enum(["training", "barracks", "wall", "manor", "tutor", "workshop"]),
      doneAt: clock,
    })
    .nullable(),
  territories: z.record(
    z.string(),
    z.object({
      kingdomId: z.string(),
      status: z.enum(["ruined", "vassal"]),
      since: clock,
      unrest: z.number().optional(),
      tax: z.number().optional(),
      garrison: z.array(z.string()),
      betrayed: z.boolean().optional(),
      king: z
        .object({ id: z.string(), name: z.string(), portraitId: z.string().optional() })
        .optional(),
      remnantDungeonId: z.string().optional(),
    }),
  ),
  // 반란 주둔 전투 대기(T33). 그 전 세이브에는 없다.
  rebellions: z
    .array(z.object({ kingdomId: z.string(), formation: formation.nullable() }))
    .optional(),
  // 가문과 구애(4단계 T39).
  family: z.array(
    z.object({
      id: z.string(),
      kingdomId: z.string(),
      age: z.number().int(),
      profile: royalProfile,
      affinity: z.number(),
      joinedBy: z.enum(["courtship", "hostage"]),
      grudge: z.boolean().optional(),
      twistedPride: z.boolean().optional(),
      marriedAt: clock.optional(),
      policy: z.object({ gift: z.boolean(), event: z.boolean() }).optional(),
      joinedAt: clock,
    }),
  ),
  courtship: z
    .object({
      kingdomId: z.string(),
      royalId: z.string(),
      progress: z.number().int().min(0),
      need: z.number().int().min(1),
      gift: z.number(),
      missed: z.number().int().min(0),
      vassal: z.boolean(),
      target: z.literal("prince").optional(),
      startedAt: clock,
    })
    .nullable(),
  // 본거지 탈환전 대기(T49). 없던 세이브는 탈환이 끝난 판이다.
  prologue: z.object({ attempts: z.number().int().min(0) }).optional(),
  vanguard: z.object({ attempts: z.number().int().min(0) }).optional(),
  // 연합군과 빼앗긴 땅(T114, 세이브 20).
  coalition: z
    .object({
      members: z.array(z.string()).min(1),
      target: z.string(),
      phase: z.enum(["declared", "invading", "fought"]),
      declaredAt: clock,
      tactic: tacticIdSchema,
      beaten: z.literal(true).optional(),
      formation: formation.optional(),
      report: intelReport.optional(),
      prevReport: intelReport.optional(),
    })
    .optional(),
  occupied: z.record(z.string(), z.string()).optional(),
  // 외교 혼인과 동맹(T148, 세이브 28).
  alliance: z
    .object({
      kingdomId: z.string(),
      person: general,
      spouse: z.object({ id: z.string(), name: z.string() }),
      since: clock,
    })
    .optional(),
  allianceBroken: z.object({ kingdomId: z.string(), at: clock }).optional(),
  captives: z
    .array(z.object({ kingdomId: z.string(), person: general, claim: z.literal(true).optional() }))
    .optional(),
  // 용사 원정(T117, 세이브 21).
  heroRaid: z
    .object({
      party: z.string(),
      phase: z.enum(["hidden", "declared", "invading"]),
      cells: z.partialRecord(cellIdSchema, z.string()),
      formation: formation.optional(),
      report: intelReport.optional(),
    })
    .optional(),
  fallenHeroes: z.array(z.string()).optional(),
  // 덤(T153, 세이브 30).
  bonuses: z.array(z.object({ kind: z.enum(["spoils", "relief"]), at: clock })).optional(),
  // 엔딩(T108). 최종전에서 이기기 전에는 없다.
  ending: z
    .object({
      kind: z.enum(["ruins", "bloodline", "twoThrones"]),
      when: clock,
      kingdomId: z.string(),
      ruined: z.number().int().min(0),
      vassal: z.number().int().min(0),
    })
    .optional(),
  // 가문의 아이(T43). 없던 세이브는 아이가 없다.
  children: z
    .array(
      z.object({
        id: z.string(),
        motherId: z.string(),
        name: z.string(),
        sex: z.enum(["f", "m"]),
        age: z.number().int(),
        bornAt: clock,
        traits: z.array(traitId),
        bloodTrait: traitId.optional(),
        seed: z.object({ stats: statBlock, lead: z.number(), neg: z.number() }),
        personal: z.enum(["positive", "distrust"]).optional(),
        shownRange: z.number(),
        eduPolicy: eduPolicy.optional(),
        education: education.optional(),
        aptitude: childAptitude.optional(),
      }),
    )
    .optional(),
  // 가문 생활(T41). 없던 세이브는 축제 꺼짐, 연속 원정 0.
  festival: z.boolean().optional(),
  awaySeasons: z.number().int().min(0).optional(),
  // 부부의 시간(세이브 13). 없던 세이브는 이번 계절에 쓰지 않은 것이다.
  coupleTime: z
    .array(z.object({ memberId: z.string(), childId: z.string().optional() }))
    .optional(),
  // 이적 시장(T53).
  staff: z.object({
    seats: z.partialRecord(staffRole, z.string()),
    delegate: z.partialRecord(staffRole, z.boolean()),
    report: z.array(
      z.object({
        role: staffRole,
        kind: z.enum([
          "cohesionDrop",
          "affinityDrop",
          "marriageable",
          "birth",
          "comingOfAge",
          "detected",
          "bigTransfer",
          "unrest",
        ]),
        params: z.record(z.string(), z.union([z.string(), z.number()])),
      }),
    ),
  }),
  // 마계 평의회(T58).
  council: z.object({
    offer: z.array(z.enum(ANNUAL_TASKS)),
    annual: z.array(
      z.object({ id: z.enum(ANNUAL_TASKS), base: councilBase, failed: z.boolean().optional() }),
    ),
    perks: z.array(z.enum(["blueprint", "rareListing", "extraPower"])),
    marks: z.array(
      z.object({
        mark: z.enum(["middleWin"]),
        when: clock,
      }),
    ),
    last: z.array(
      z.object({
        id: z.enum(ANNUAL_TASKS),
        done: z.boolean(),
      }),
    ),
  }),
  market: z.object({
    listings: z.array(listing),
    disbanded: z.array(listing),
    exiles: z.array(
      z.object({ id: z.string(), kingdomId: z.string(), culture: cultureIdSchema, general }),
    ),
  }),
  // 진행 안내. 없던 세이브는 아무것도 보지 않은 것으로 본다.
  guide: z.object({ seen: z.array(z.string()), off: z.boolean() }).optional(),
});

export function serializeGame(state: GameState): string {
  return JSON.stringify(state);
}

/** 세이브 문자열을 읽는다: JSON 해석 → 마이그레이션 → 구조 검증. 콘텐츠는 마이그레이션이 읽는다. */
export function parseSave(text: string, content: Content): Result<GameState> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("saveCorrupt");
  }
  const migrated = migrate(raw, content);
  if (!migrated.ok) {
    return fail(migrated.error);
  }
  const checked = gameStateSchema.safeParse(migrated.state);
  if (!checked.success) {
    return fail("saveCorrupt");
  }
  // 스키마는 구조를 본다. 리포트 스냅샷처럼 겉만 본 부분은 원본 그대로 둔다.
  const state = migrated.state as unknown as GameState;
  // 성벽(3단계 T30)이 생기기 전의 세이브(1과 2 모두)는 성벽 0이다. 새 버전을 올릴 만한 변화가 아니다.
  state.player.facilities.wall ??= 0;
  // 반란(3단계 T33)이 생기기 전의 세이브는 기다리는 반란이 없다.
  state.rebellions ??= [];
  // 던전이 늘기 전의 세이브에는 새 던전(T147 시련)이 없다. 아직 가지 않은 곳으로 채운다.
  for (const { id } of content.dungeons) state.dungeons[id] ??= { id, lastRewardAt: null };
  // 초상이 생기기 전의 세이브는 지금 규칙으로 채운다. 같은 시드면 같은 초상이다.
  assignPortraits(state, content);
  return ok(state);
}

/** 세이브 목록에 보일 요약. 화면이 문자열로 옮긴다. */
export interface SaveSummary {
  clock: Clock;
  tribute: number;
  units: number;
}

export function saveSummary(state: GameState): SaveSummary {
  return { clock: { ...state.clock }, tribute: state.tribute, units: state.player.units.length };
}

function sameSeason(a: Clock, b: Clock): boolean {
  return a.year === b.year && a.season === b.season;
}

/**
 * 자동 저장할 때인가(작업 지시서 T20). prev → next로 상태가 바뀐 직후에 부른다.
 * - 계절이 끝났을 때.
 * - 원정이 끝났을 때(phase가 done이 됨).
 * - 원정이 도착해 전투를 기다릴 때(phase가 battle이 됨). 공성(siege)과 점령 선택(conquest)도 같다.
 *   전투 도중에는 저장하지 않으므로,
 *   전투 중 종료하면 이 세이브, 곧 그 주의 시작으로 돌아간다.
 */
export function shouldAutosave(prev: GameState, next: GameState): boolean {
  if (!sameSeason(prev.clock, next.clock)) {
    return true;
  }
  // 탈환전에 이긴 때(4단계 T49).
  if (prev.prologue !== undefined && next.prologue === undefined) {
    return true;
  }
  // 선발대를 물리친 때(T75).
  if (prev.vanguard !== undefined && next.vanguard === undefined) {
    return true;
  }
  // 연합군과의 방어전을 치른 때(T114).
  if (prev.coalition?.phase === "invading" && next.coalition?.phase !== "invading") {
    return true;
  }
  // 용사와의 방어전을 치른 때(T117).
  if (prev.heroRaid?.phase === "invading" && next.heroRaid === undefined) {
    return true;
  }
  // 엔딩이 정해진 때(T108). 엔딩 화면에서 새로 고쳐도 이어진다.
  if (prev.ending === undefined && next.ending !== undefined) {
    return true;
  }
  // 원정마다(5단계 T52 「2개 전선」) 대상으로 짝을 짓는다. 같은 대상의 원정은 동시에 하나다.
  return next.expeditions.some((after) => {
    const before = prev.expeditions.find((e) => e.targetId === after.targetId);
    if (after.phase === "done") {
      return before?.phase !== "done";
    }
    // 도착한 주, 또는 확인 정찰로 한 주가 지나 다시 전투를 기다리는 주.
    // 3단계 T31: 야전을 이겨 공성을 앞둔 때, 공성 주가 된 때, 공성을 이겨 점령을 고를 때도 같다.
    const waiting = (p: string | undefined) => p === "battle" || p === "siege" || p === "conquest";
    return (
      waiting(after.phase) && (before?.phase !== after.phase || before.weeksOut !== after.weeksOut)
    );
  });
}
