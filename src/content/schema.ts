import { z } from "zod";

export const statIdSchema = z.enum(["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"]);
export const troopIdSchema = z.enum([
  "shield",
  "priest",
  "archer",
  "cavalry",
  "scout",
  "band",
  "mage",
]);

export const balanceSchema = z.strictObject({
  version: z.literal(1),
  grid: z.strictObject({
    lanes: z.literal(7),
    rows: z.tuple([z.literal("F"), z.literal("M"), z.literal("B")]),
    hybridLanes: z.tuple([z.literal(1), z.literal(2), z.literal(6), z.literal(7)]),
    fieldSize: z.literal(11),
  }),
  aptitude: z.strictObject({
    unnatural: z.number(),
    awkward: z.number(),
    proficient: z.number(),
    natural: z.number(),
  }),
  cohesion: z.strictObject({
    base: z.number(),
    divisor: z.number(),
    coverDivisor: z.number(),
    coverCap: z.number(),
    veteranThreshold: z.number(),
    veteranMoraleMult: z.number(),
  }),
  unit: z.strictObject({
    offStatMult: z.number(),
    hpPerVit: z.number(),
    moraleBase: z.number(),
    moralePerCohesion: z.number(),
  }),
  damage: z.strictObject({
    k: z.number(),
    hitSpread: z.number(),
    critDivisor: z.number(),
    critMult: z.number(),
  }),
  ranged: z.strictObject({
    bypassEff: z.number(),
    mobileBypassEff: z.number(),
    harassEff: z.number(),
  }),
  melee: z.strictObject({
    backRowDefMult: z.number(),
  }),
  middle: z.strictObject({
    attackMult: z.number(),
    healK: z.number(),
    hybridHealBelowHpRatio: z.number(),
  }),
  duel: z.strictObject({
    exchanges: z.number(),
    k: z.number(),
    exp: z.number(),
    spread: z.number(),
    drawGap: z.number(),
    routRemain: z.number(),
    lossHpRatio: z.number(),
    drawHpRatio: z.number(),
    initiativeBonus: z.number(),
  }),
  /** 권능(기획서 5.2, 데이터 명세 5.5). 기준 시뮬레이터에는 없다. */
  powers: z.strictObject({
    dreadCry: z.strictObject({ morale: z.number().positive() }),
    bloodPact: z.strictObject({ hpRatio: z.number().positive().max(1) }),
    shadowVeil: z.strictObject({ rangedMult: z.number().min(0).max(1) }),
    dominion: z.strictObject({ morale: z.number().positive() }),
    /** 출신 권능(T126, 기획서 5.1). 「기만」은 세기가 없다. */
    fireRain: z.strictObject({ rangedMult: z.number().min(1) }),
    ironWall: z.strictObject({ takenMult: z.number().min(0).max(1) }),
    gale: z.strictObject({ chargeMult: z.number().min(1) }),
  }),
  /** 깨어난 혈통 특성(기획서 16.1, 데이터 명세 5.6). 기준 시뮬레이터에는 없다. */
  bloodTraits: z.strictObject({
    spear: z.strictObject({ critChance: z.number().min(0).max(1) }),
    fortress: z.strictObject({ duelTakenMult: z.number().min(0).max(1) }),
    arcana: z.strictObject({ powerMult: z.number().min(1) }),
    riding: z.strictObject({ chargeMult: z.number().min(1) }),
  }),
  morale: z.strictObject({
    k: z.number(),
    mindDivisor: z.number(),
    mindFloor: z.number(),
    sameLaneOut: z.number(),
    generalFallAdjacent: z.number(),
  }),
  outcome: z.strictObject({
    maxRounds: z.number(),
    routAtOrBelow: z.number(),
  }),
  general: z.strictObject({
    unitWeight: z.number(),
    generalWeight: z.number(),
    leadK: z.number(),
    attachCohesion: z.number(),
    deathChance: z.number(),
  }),
  condition: z.strictObject({
    sd: z.number(),
    min: z.number(),
    max: z.number(),
  }),
  substitution: z.strictObject({
    maxReserves: z.number(),
    maxSubs: z.number(),
  }),
});

export const troopsSchema = z.array(
  z.strictObject({
    id: troopIdSchema,
    natural: z.enum(["F", "M", "B", "flank"]),
    mainStats: z.array(statIdSchema).min(1),
  }),
);

export const cellIdSchema = z.string().regex(/^[FMB][1-7]$/);

export const tacticSchema = z
  .array(
    z.strictObject({
      cell: cellIdSchema,
      troop: troopIdSchema,
    }),
  )
  .length(11)
  .superRefine((slots, ctx) => {
    const seen = new Map<string, number>();
    slots.forEach((slot, index) => {
      const previous = seen.get(slot.cell);
      if (previous !== undefined) {
        ctx.addIssue({
          code: "custom",
          message: "duplicate cell",
          path: [index, "cell"],
        });
        return;
      }
      seen.set(slot.cell, index);
    });
  });

export const tacticsSchema = z.strictObject({
  bulwark: tacticSchema,
  wedge: tacticSchema,
  wings: tacticSchema,
});

/**
 * 몰아 서는 전술(Q-037 답 C). tactics.json은 시뮬레이터 fixture와 같아야 하므로 따로 둔다.
 * 불러올 때 tactics.json과 합친다.
 */
export const extraTacticsSchema = z.strictObject({
  obliqueLeft: tacticSchema,
  obliqueRight: tacticSchema,
});

export const stringsSchema = z.record(z.string(), z.string());

export const devPresetsSchema = z.strictObject({
  unitAbility: z.number(),
  unitCohesion: z.number(),
  generalAbility: z.number(),
  battleSeed: z.number().int(),
  generals: z.array(z.strictObject({ id: z.string().min(1) })).min(1),
  reserves: z.strictObject({
    a: z.array(troopIdSchema).length(5),
    b: z.array(troopIdSchema).length(5),
  }),
});

// ---- 2단계 캠페인 콘텐츠 (데이터 명세 8.3) ----

/** 용사의 직업(T117). */
/** 군주의 권능(기획서 5.2). */
/** 부대 전통(기획서 7.3절). 「첫 피」(firstBlood)는 연대기의 첫 승리 기록으로만 있다. */
export const traditionIdSchema = z.enum([
  "firstBlood",
  "underWalls",
  "unbroken",
  "heroHunter",
  "threeGuards",
  "oldFlag",
  "grudge",
  "vengeance",
]);
export type TraditionId = z.infer<typeof traditionIdSchema>;

export const powerIdSchema = z.enum([
  "dreadCry",
  "bloodPact",
  "shadowVeil",
  "dominion",
  "fireRain",
  "ironWall",
  "deception",
  "gale",
]);
const lineageIdSchema = z.enum(["ember", "ironhorn", "shadow", "windmane"]);
const heroJobSchema = z.enum(["knight", "swordsman", "priest", "mage", "archer", "ranger"]);
export type HeroJob = z.infer<typeof heroJobSchema>;

const intRange = z
  .tuple([z.number().int(), z.number().int()])
  .refine(([lo, hi]) => lo <= hi, "lo > hi");
export const rowSchema = z.enum(["F", "M", "B"]);
export const tacticIdSchema = z.enum(["bulwark", "wedge", "wings", "obliqueLeft", "obliqueRight"]);
export const cultureIdSchema = z.enum([
  "knight",
  "arcane",
  "horse",
  "sea",
  "theocracy",
  "merchant",
  "mountain",
]);
/** 소속색 한 쌍 [밝음, 그림자](T83, 기획서 24.1.2절). */
const hexSchema = z.string().regex(/^#[0-9a-f]{6}$/);
const colorPairSchema = z.tuple([hexSchema, hexSchema]).readonly();

const kingdomSizeIdSchema = z.enum(["minor", "middle", "major"]);
/** 평의회 과제 id(T58, 작업 지시서 5단계 부록 A). */
export const ANNUAL_TASKS = [
  "vassalSea",
  "twoVeterans",
  "adultGeneral",
  "lowThreat",
  "newTerritory",
  "fullSlots",
  "marriage",
  "middleWin",
  "treasury",
] as const;
export type AnnualTaskId = (typeof ANNUAL_TASKS)[number];
/** 등급 id(데이터 명세 9.4). 5단계 T52에 상급 악마. */
const rankIdSchema = z.enum(["ember", "fiend", "demon", "archdemon", "greatDemon", "overlord"]);

/** 던전 편성(dungeons.json의 army, campaign.remnant의 army). */
const dungeonArmySchema = z.strictObject({
  bossCell: cellIdSchema,
  units: z
    .array(
      z.strictObject({
        cell: cellIdSchema,
        troop: troopIdSchema,
        ability: z.number(),
        cohesion: z.number(),
      }),
    )
    .min(1),
});

const kingdomSizeSchema = z.strictObject({
  units: intRange,
  ability: intRange,
  cohesion: intRange,
  generals: intRange,
  guards: intRange,
});

export const campaignSchema = z.strictObject({
  season: z.strictObject({ weeks: z.number().int(), decisions: z.number().int() }),
  economy: z.strictObject({
    homeIncome: z.number(),
    unitUpkeep: z.number(),
    salary: z.number(),
    facilityUpkeep: z.number(),
    expeditionPerUnitWeek: z.number(),
    foundBase: z.number(),
    foundPerBarracks: z.number(),
    /** 작업 지시서 T15: 파산 중 계절마다 모든 부대 연대 변화. */
    bankruptCohPerSeason: z.number(),
  }),
  /** 덤(T153, 기획서 20.2절). rate는 받은 보상에 곱해 얹는 몫, fromYear는 처음 받을 수 있는 해. */
  bonus: z.strictObject({
    fromYear: z.number().int(),
    spoils: z.strictObject({ rate: z.number(), perYear: z.number().int() }),
    relief: z.strictObject({ amount: z.number(), perYear: z.number().int() }),
  }),
  growth: z.strictObject({
    drillStatPerWeek: z.number(),
    drillCohPerWeek: z.number(),
    formationCohPerWeek: z.number(),
    jointCohPerWeek: z.number(),
    jointStatPerWeek: z.number(),
    capOverFound: z.number(),
    nearCapRange: z.number(),
    nearCapMult: z.number(),
    unitsPerFacility: z.number().int(),
  }),
  battleAftermath: z.strictObject({
    winCoh: z.number(),
    reserveWinCoh: z.number(),
    lossCoh: z.number(),
    routCoh: z.number(),
  }),
  /** 기획서 7.2절: 장군을 새로 배속하면 그 부대 연대가 바뀐다(−12). */
  roster: z.strictObject({
    assignGeneralCoh: z.number(),
    /** 기획서 7장 표: 그 부대의 장군 사망 −30 (3단계 T29). */
    generalDeathCoh: z.number(),
  }),
  intel: z.strictObject({
    scout: z.strictObject({
      cost: z.number(),
      arriveWeeks: intRange,
      maxLevel: z.number().int(),
      levelGain: z.number().int(),
      detect: z.number(),
    }),
    force: z.strictObject({
      cost: z.number(),
      arriveWeeks: intRange,
      setLevel: z.number().int(),
      detect: z.number(),
    }),
    confirm: z.strictObject({
      cost: z.number(),
      weeks: z.number().int(),
      setLevel: z.number().int(),
      detect: z.number(),
    }),
    detectSpymasterPerNeg: z.number(),
    detectWallBonus: z.number(),
    detectWallThreshold: z.number(),
    detectMin: z.number(),
    detectMax: z.number(),
    seasonDecay: z.number().int(),
    expeditionDecayEveryWeeks: z.number().int(),
    bigTransferDecay: z.number().int(),
  }),
  news: z.strictObject({ perSeason: intRange, rumorWrong: z.number() }),
  kingdomAi: z.strictObject({
    /** 플레이어의 지난 배치 모양을 알 때 후보를 평가해 가장 잘 이기는 것을 고를 확률(Q-037). */
    evalChance: z.number(),
    /** 후보 하나를 평가하는 모의 전투 수. */
    evalSims: z.number().int().min(1),
    variantMoves: intRange,
    reformOnDeclare: z.number(),
    weeklyShift: z.number(),
    growthCoh: z.number(),
    growthStat: z.number(),
    facilities: z.record(kingdomSizeIdSchema, z.number().int()),
    /** 기획서 7.2절: 충원한 비율만큼 연대가 이 값 쪽으로 끌린다. */
    recruitCohesion: z.number(),
    /** 5단계 T55(Q-012): 패주 부대 하나의 충원 비율. 연대가 recruitCohesion 쪽으로 이만큼 끌린다. */
    recruitPull: z.number().min(0).max(1),
  }),
  /** 기획서 9장 시작 로스터. */
  start: z.strictObject({
    year: z.number().int(),
    tribute: z.number(),
    roster: z.partialRecord(troopIdSchema, z.number().int().nonnegative()),
    ability: intRange,
    cohesion: intRange,
    retainers: z.strictObject({ rows: z.array(rowSchema).min(1), ability: intRange }),
    facilities: z.strictObject({
      training: z.number().int(),
      barracks: z.number().int(),
      wall: z.number().int(),
    }),
    formationTactic: tacticIdSchema,
  }),
  /**
   * 군주 출신(4단계 T37, 기획서 5.1절). 혈통 특성 id는 데이터 명세 10장(Q-024).
   * culture: 같은 특성을 가진 문화. profileTroop: 군주 능력 프로필의 주 능력(그 병종의 주 능력 3개). mainNeg: 교섭도 주 능력.
   * start: 시작 보정. extraUnit은 시작 로스터에 부대 하나를 더한다(연대를 비우면 시작 연대 구간).
   */
  lineages: z
    .array(
      z.strictObject({
        id: lineageIdSchema,
        trait: z.enum(["spear", "fortress", "arcana", "riding"]),
        /** 같은 혈통 특성을 가진 문화(5.1절 표). 출신 카드의 「이 피를 나눈 땅」. */
        culture: cultureIdSchema,
        profileTroop: troopIdSchema,
        mainNeg: z.boolean(),
        start: z.strictObject({
          extraUnit: z
            .strictObject({ troop: troopIdSchema, cohesion: z.number().optional() })
            .optional(),
          barracks: z.number().int().optional(),
          freeFirstScout: z.boolean().optional(),
        }),
      }),
    )
    .length(4),
  /** 새 게임의 기본 출신(캠페인 도입 3절)과 출신이 없던 세이브의 출신(T37). */
  lineageDefault: lineageIdSchema,
  lineageLegacy: lineageIdSchema,
  /**
   * 왕족 명부(4단계 T38, 기획서 15.2절). 나이는 해마다 봄에 1씩 먹는다.
   * mainAbility: 규모별 성년 공주 주 능력 구간. 나머지 능력과 통솔·교섭은 balance.unit.offStatMult배.
   */
  royals: z.strictObject({
    start: z.strictObject({
      adultPrincesses: intRange,
      adultAge: intRange,
      minors: intRange,
      minorAge: intRange,
    }),
    adultAge: z.number().int(),
    leaveAge: z.number().int(),
    birthChance: z.number(),
    princessShare: z.number(),
    variantChance: z.number(),
    mainAbility: z.record(kingdomSizeIdSchema, intRange),
    auras: z
      .array(z.enum(["finance", "training", "scouting", "morale", "craft", "command"]))
      .min(1),
  }),
  /**
   * 구애(4단계 T39, 기획서 15.3절 표). 규모별 필요 계절과 계절 예물, 시작 친밀.
   * 속국 대상은 필요 계절 × vassalSeasonsMult(올림), 예물 × vassalGiftMult, 시작 친밀 vassalAffinity.
   * 예물을 missLimit 계절 연속 못 내면 끝난다.
   */
  courtship: z.strictObject({
    seasons: z.record(kingdomSizeIdSchema, z.number().int().min(1)),
    gift: z.record(kingdomSizeIdSchema, z.number()),
    affinity: intRange,
    vassalSeasonsMult: z.number(),
    vassalGiftMult: z.number(),
    vassalAffinity: intRange,
    minIntel: z.number().int(),
    missLimit: z.number().int().min(1),
  }),
  /**
   * 왕자(T143, 기획서 17.1절). 시작 충성은 독립국과 속국의 구간에서 뽑고, 그 나라 볼모를 잡고 있으면 hostageHeld를 더한다.
   * 볼모로 온 왕자는 hostageLoyalty에서 시작해 hostageLeadAbove를 넘을 때까지 계절마다 hostagePerSeason이 오른다.
   */
  prince: z.strictObject({
    freeLoyalty: intRange,
    vassalLoyalty: intRange,
    hostageHeld: z.number().int(),
    hostageLoyalty: z.number().int(),
    hostageLeadAbove: z.number().int(),
    hostagePerSeason: z.number().int(),
    unrestPerSeason: z.number().int(),
    homeRuined: z.number().int(),
    leaveBelow: z.number().int(),
  }),
  /**
   * 볼모(4단계 T40, 기획서 15.3절). 시작 친밀, 출신 속국 불만(한 번), 위협도,
   * 볼모가 있는 동안 그 속국 반란 확률 배율, 독립국 출신 볼모의 정보 등급 하한, 야전 볼모가 열리는 등급.
   */
  hostage: z.strictObject({
    affinity: intRange,
    unrest: z.number(),
    threat: z.number(),
    rebelMult: z.number(),
    intelFloor: z.number().int(),
    fieldRank: rankIdSchema,
  }),
  /**
   * 외교 혼인과 동맹(T148, 기획서 17.3절, Q-094·Q-095·Q-107). 열리는 등급, 필요한 정보 등급, 위협도가 threatBelow 미만일 것,
   * 규모별 예물(강국과는 맺지 않는다), 보낼 왕자의 충성, 동맹국 정보 등급의 하한, 성사 때 줄어드는 위협도.
   * 파기: 오르는 위협도, breakYears년 동안 다른 나라가 응할 확률, 보낸 사람이 죽지 않고 볼모로 잡힐 확률.
   */
  alliance: z.strictObject({
    rank: rankIdSchema,
    minIntel: z.number().int(),
    threatBelow: z.number(),
    gift: z.strictObject({ minor: z.number(), middle: z.number() }),
    minLoyalty: z.number().int(),
    intelFloor: z.number().int(),
    threat: z.number(),
    breakThreat: z.number(),
    breakYears: z.number().int(),
    breakMult: z.number(),
    captiveChance: z.number(),
  }),
  /**
   * 가문 생활(4단계 T41, 기획서 15.4절). 친밀은 0~affinityMax.
   * 계절마다: 머무름(방침 없음) stay, 선물 gift(비용·친밀), 공동 행사 event(군주가 원정 중이 아닌 계절만),
   * 축제 festival(가문 전원, 비용·친밀), 방치 neglect(군주가 neglectSeasons 계절 연속 원정).
   * 원한: 머무름 grudge.stay, 선물·공동 행사 × grudge.mult. 친밀 grudge.prideAt 이상이면 원한이 「비틀린 긍지」로 바뀐다.
   * 오라: 오라마다 [효과, 원한일 때]. 같은 오라 두 번째부터 × auraRepeatMult.
   */
  family: z.strictObject({
    affinityMax: z.number(),
    stay: z.number(),
    gift: z.strictObject({ cost: z.number(), gain: z.number() }),
    /** 공동 행사(기획서 15.4절): 비용, 친밀, 출신 속국의 불만(음수). */
    event: z.strictObject({ cost: z.number(), gain: z.number(), unrest: z.number() }),
    festival: z.strictObject({ cost: z.number(), gain: z.number() }),
    neglect: z.number(),
    neglectSeasons: z.number().int().min(1),
    grudge: z.strictObject({ stay: z.number(), mult: z.number(), prideAt: z.number() }),
    auraRepeatMult: z.number(),
    auras: z.strictObject({
      finance: z.tuple([z.number(), z.number()]),
      training: z.tuple([z.number(), z.number()]),
      scouting: z.tuple([z.number(), z.number()]),
      morale: z.tuple([z.number(), z.number()]),
      craft: z.tuple([z.number(), z.number()]),
      command: z.tuple([z.number(), z.number()]),
    }),
  }),
  /**
   * 혼인(4단계 T42, 기획서 16장). 상대 친밀이 minAffinity 이상이면 받아들인다.
   * spousesByManor: 저택 등급(1부터)별 배우자 정원. 저택 상태는 T45 전까지 1단계다.
   */
  marriage: z.strictObject({
    minAffinity: z.number(),
    spousesByManor: z.array(z.number().int().min(1)).min(1),
  }),
  /**
   * 출생과 시드(4단계 T43, 기획서 16장·16.2절).
   * bands: 친밀 하한별 관계 품질 범위(하한 오름차순, 첫 하한 미만은 부부의 시간을 쓸 수 없다).
   * 출생 확률은 compat(부부 상성)이 정한다(2026-12-07 개정).
   * grudgeQuality: 원한이 남은 배우자의 관계 품질. 제외: 배우자 spouseMaxAge 이상, 아이 maxChildren,
   * recentSeasons 계절 안의 출생, 아이 정원(childrenByManor[저택 등급 − 1]) 가득.
   * 시드 = (군주 + 배우자) / 2 × 혈통 계수 × 관계 품질 × 무작위(roll), 상한 statCap.
   * 혈통 계수: 한쪽 특성이 가리키는 능력 lineageOne, 같은 특성이면 그 능력 lineageBoth(그 특성은 확정 유전).
   */
  birth: z.strictObject({
    bands: z
      .array(
        z.strictObject({
          min: z.number(),
          quality: z.tuple([z.number(), z.number()]),
        }),
      )
      .min(1),
    /**
     * 부부 상성(2026-12-07 개정, 기획서 16장). 보통(0)에서 시작해 요인을 더한다. 합이 1 이상이면 높음,
     * -1 이하면 낮음. chance: 등급별 부부의 시간 1회의 출생 확률.
     */
    compat: z.strictObject({
      shared: z.number(),
      grudge: z.number(),
      ruined: z.number(),
      chance: z.strictObject({ low: z.number(), mid: z.number(), high: z.number() }),
    }),
    /** 그 배우자에게서 이 계절 수 안에 아이가 태어났으면 부부의 시간을 쓸 수 없다. */
    recentSeasons: z.number().int().min(1),
    grudgeQuality: z.tuple([z.number(), z.number()]),
    spouseMaxAge: z.number().int(),
    maxChildren: z.number().int().min(1),
    childrenByManor: z.array(z.number().int().min(1)).min(1),
    roll: z.tuple([z.number(), z.number()]),
    statCap: z.number(),
    lineageOne: z.number(),
    lineageBoth: z.number(),
    traitInherit: z.number(),
    positive: z.strictObject({ minQuality: z.number(), chance: z.number() }),
    distrust: z.number(),
    girlShare: z.number(),
    shownRange: z.number(),
  }),
  /**
   * 교육, 적성 발현, 성년 의식(4단계 T44, 기획서 8.3절).
   * ages: 교육기(양 끝 포함). 성년 능력 = 시드 × (base + perRate × 이행률) + 방침 보너스, 상한 birth.statCap.
   * 방침 보너스: 받은 해마다 policyStats의 능력 + focusBonus. 교육 슬롯 = slots + 가정교사 × slotsPerTutor.
   * 적성 발현(aptitudeAge): 가장 많이 받은 열 taught, 혈통 열 lineage, 나머지 무작위.
   * flankRow: 측면 적성 자식이 장군이 될 때의 열(Q-028, 장군 열에 측면이 없다).
   */
  education: z.strictObject({
    ages: z.tuple([z.number().int(), z.number().int()]),
    base: z.number(),
    perRate: z.number(),
    focusBonus: z.number(),
    policyStats: z.strictObject({
      front: z.array(z.enum(["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"])),
      middle: z.array(z.enum(["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"])),
      back: z.array(z.enum(["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"])),
    }),
    slots: z.number().int().min(0),
    slotsPerTutor: z.number().int().min(0),
    shownStep: z.number(),
    aptitudeAge: z.number().int(),
    aptitude: z.strictObject({ taught: z.number(), lineage: z.number() }),
    adultAge: z.number().int(),
    lordXp: z.number(),
    flankRow: z.enum(["F", "M", "B"]),
  }),
  /**
   * 저택과 가정교사, 가문 지출(4단계 T45, 기획서 20.1절). 저택 등급은 1부터 marriage.spousesByManor의 길이까지.
   * 확장 비용은 올라갈 등급 × expandCostPerLevel. 가정교사 시설은 tutorCost, 최대 tutorMax.
   * 계절 유지비: 배우자·후보 1인당 member, 아이 1인당 child, 가정교사 시설 하나당 tutor.
   */
  manor: z.strictObject({
    expandCostPerLevel: z.number(),
    tutorCost: z.number(),
    tutorMax: z.number().int().min(0),
    upkeep: z.strictObject({ member: z.number(), child: z.number(), tutor: z.number() }),
  }),
  /** 군주 능력(기획서 16.2절): 주 능력, 나머지, 등급 단계마다 더하는 값. */
  lordProfile: z.strictObject({ main: z.number(), other: z.number(), perRankStep: z.number() }),
  /** 기획서 10.2절 규모표. guardTopShare는 Q-005의 임시값. */
  /** 데이터 명세 9.3 levels (3단계 T28). 등급은 레벨 오름차순이다. */
  levels: z.strictObject({
    xpBase: z.number(),
    xpPerLevel: z.number(),
    ranks: z
      .array(
        z.strictObject({
          id: rankIdSchema,
          level: z.number().int().min(1),
          generalSlots: z.number().int().nonnegative(),
          scouts: z.number().int().nonnegative(),
          wars: z.number().int().nonnegative(),
          barracksCap: z.number().int().nonnegative(),
          moraleBonus: z.number(),
        }),
      )
      .min(1),
    /**
     * 규모별로 원정을 선포할 수 있는 첫 등급(5단계 T50, 기획서 5장 표).
     * 강국은 대악마부터인데 그 등급이 아직 데이터에 없어 null(열리지 않음)이다.
     */
    kingdomSizeRank: z.strictObject({
      minor: rankIdSchema.nullable(),
      middle: rankIdSchema.nullable(),
      major: rankIdSchema.nullable(),
    }),
    /** 마지막 독립 왕국에 선포할 수 있는 첫 등급(T107, 기획서 21장). */
    finaleRank: rankIdSchema,
  }),
  /** 데이터 명세 9.3 xp (3단계 T28). repeatDungeonMult는 기획서 14장의 「같은 계절 재입장은 경험 1/4」. */
  xp: z.strictObject({
    frontierDungeon: z.number(),
    supplyDungeon: z.number(),
    remnantDungeon: z.number(),
    /** 시련 던전(T147). 해마다 한 번이다. */
    trialDungeon: z.number(),
    repeatDungeonMult: z.number(),
    fieldWin: z.strictObject({ minor: z.number(), middle: z.number(), major: z.number() }),
    conquest: z.strictObject({ minor: z.number(), middle: z.number(), major: z.number() }),
    /** 용사 격퇴(T117). */
    heroRepel: z.number(),
    veteranUnitPerSeason: z.number(),
    veteranThreshold: z.number(),
  }),
  /** 데이터 명세 9.3 aging (3단계 T29). 기획서 6.2절. */
  aging: z.strictObject({
    physicalStats: z.array(statIdSchema).min(1),
    declineFrom: z.number().int(),
    decline1: z.number(),
    decline2From: z.number().int(),
    decline2: z.number(),
    retireRollFrom: z.number().int(),
    retireChance: z.number().min(0).max(1),
    forcedRetire: z.number().int(),
  }),
  /** 데이터 명세 9.3 attach (3단계 T29). 기획서 7.1절 적응. */
  attach: z.strictObject({
    adaptWeeks: z.number().int().min(0),
    jointDrillWeekCounts: z.number().int().min(1),
  }),
  /** 데이터 명세 9.3 awakening (3단계 T29). abilityBonus·age는 작업 지시서 T29의 「부대 능력 + 5」「나이 20~26」. */
  awakening: z.strictObject({
    chance: z.number().min(0).max(1),
    minCohesion: z.number(),
    abilityCap: z.number(),
    abilityBonus: z.number(),
    age: intRange,
  }),
  /** 혈통 각성(T146, 기획서 16.1절). arcanaMind: 비술이 깨어난 장군의 정신. */
  bloodline: z.strictObject({
    chance: z.number().min(0).max(1),
    minRank: rankIdSchema,
    arcanaMind: z.number().positive(),
  }),
  /** 시련 던전(T147, 기획서 14장). awakeningMult: 병사의 각성 확률에 곱한다. */
  trial: z.strictObject({ minRank: rankIdSchema, awakeningMult: z.number().positive() }),
  /**
   * 데이터 명세 9.3 facilities (3단계 T30). 기획서 9장, 20.1절.
   * barracksCapacity·foundAbility는 병영 등급 1~5 순서다. foundAbility·foundCohesion은 기획서 9장 표의 수다.
   */
  facilities: z
    .strictObject({
      buildSeasons: z.number().int().min(1),
      trainingMax: z.number().int().min(1),
      trainingCost: z.number(),
      barracksCostPerLevel: z.number(),
      barracksCapacity: z.array(z.number().int().min(1)).min(1),
      wallStep: z.number().int().min(1),
      wallCost: z.number(),
      wallMax: z.number().int(),
      foundAbility: z.array(z.number()).min(1),
      foundCohesion: z.number(),
    })
    .refine((f) => f.foundAbility.length === f.barracksCapacity.length, {
      message: "foundAbility and barracksCapacity must cover the same barracks levels",
    }),
  /** 능력 하나에서 만든 장군의 나이: 시작 가신, 왕국 장군, 세이브 1 → 2 마이그레이션(3단계 T27, Q-015). */
  generalStartAge: z.number().int(),
  /** 데이터 명세 9.3 siege (3단계 T26). */
  siege: z.strictObject({
    gateHp: z.strictObject({ minor: z.number(), middle: z.number(), major: z.number() }),
    wallCultureBonus: z.record(z.string(), z.number()),
    defenderThrMult: z.number(),
    gateDamageRatio: z.number(),
  }),
  /** 엔딩(T108, Q-046): 멸망이나 속국이 전체의 part/whole 이상이면 그쪽 엔딩. */
  ending: z.strictObject({
    share: z.strictObject({ part: z.number().int().min(1), whole: z.number().int().min(1) }),
  }),
  /**
   * 데이터 명세 9.3 conquest (3단계 T32). 기획서 18.1절. 속국 수입은 세율(vassalTax)만큼이다.
   * 장군 운명 세 확률은 합이 1이다.
   */
  conquest: z.strictObject({
    ruinLootSeasons: z.number(),
    vassalStartUnrest: z.number(),
    vassalTax: z.number().min(0).max(1),
    /**
     * 가혹 징수(5단계 T52, 기획서 19장 표·20장). rank부터 속국 세율을 vassalTax 위 rates 중 하나로 올릴 수 있고,
     * 그렇게 둔 계절 끝마다 그 속국 불만 +unrest. vassalTax 아래로 내리는 선택은 없다.
     */
    harshTax: z.strictObject({
      rank: rankIdSchema,
      rates: z.array(z.number().min(0).max(1)).min(1),
      unrest: z.number(),
    }),
    generalFate: z
      .strictObject({
        surrender: z.number().min(0).max(1),
        exile: z.number().min(0).max(1),
        vanish: z.number().min(0).max(1),
      })
      .refine((f) => Math.abs(f.surrender + f.exile + f.vanish - 1) < 1e-9, {
        message: "generalFate must sum to 1",
      }),
    surrenderLoyalty: z.number(),
    threat: z.strictObject({ ruin: z.number(), vassal: z.number(), puppet: z.number() }),
    /** 속국당 주둔 부대 상한(3단계 T33, 기획서 18.1절 「주둔」). */
    maxGarrison: z.number().int().min(0),
    /**
     * 괴뢰 왕조(T149, 기획서 17.3절). 우리가 보낸 사람이 years년을 살면 고를 수 있다.
     * tax와 harshRates는 속국의 세율 대신, unrest는 계절마다 오르는 기본 불만 대신 쓴다.
     */
    puppet: z.strictObject({
      years: z.number().int().min(1),
      tax: z.number().min(0).max(1),
      harshRates: z.array(z.number().min(0).max(1)).min(1),
      unrest: z.number(),
    }),
  }),
  /**
   * 데이터 명세 9.3 unrest (3단계 T33). 기획서 19장 표의 3단계 항목과 19.1절.
   * rebelThreshold 이상이면 (불만 − rebelOffset)% 확률로 반란. lostGarrisonCoh는 19.1절 4번의 「연대 −5」.
   */
  unrest: z.strictObject({
    base: z.number(),
    noGarrison: z.number(),
    garrisonStronger: z.number(),
    veteranArmy: z.number(),
    veteranArmyThreshold: z.number(),
    rebelThreshold: z.number(),
    rebelOffset: z.number(),
    suppressedUnrest: z.number(),
    suppressedRebelCoh: z.number(),
    lostGarrisonCoh: z.number(),
    spreadToNeighbors: z.number(),
    remnantYearly: z.number().min(0).max(1),
    remnantIncomeMult: z.number().min(0).max(1),
    /**
     * 반란군 규모(Q-023 (5), 5단계 T51): 불만 unrest[0]에서 왕조 군대 편성의 share[0], unrest[1]에서 share[1].
     * 사이는 선형, 바깥은 끝값.
     */
    rebelArmy: z.strictObject({
      unrest: z.tuple([z.number(), z.number()]),
      share: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
    }),
  }),
  /** 잔당 던전의 틀(3단계 T33, 기획서 14장·26장 「잔당 1(틀)」). 멸망 영지마다 이 편성으로 생긴다. */
  /** 왕국이 아닌 군대의 소속색(T83). church는 본거지를 차지한 교단의 수비대. */
  armyColors: z.strictObject({ dungeon: colorPairSchema, church: colorPairSchema }),
  /** 본거지 탈환전(4단계 T49, 기획서 15.5절). 성채 수비대의 고정 편성, 보상, 탈환 공주의 나이. */
  prologue: z.strictObject({
    army: dungeonArmySchema,
    reward: z.strictObject({ tribute: z.number() }),
    princessAge: intRange,
  }),
  /** 참모의 교체 제안(T93). nearRout: 패주까지 남은 수가 이 값 이하면 전열이 아닌 빈 칸도 메우자고 한다. */
  substitutionAdvice: z.strictObject({ nearRout: z.number().int().min(0) }),
  /**
   * 승산의 경계(T172): 우리 전력 눈금 − 상대의 눈금이 good 이상이면 우세, bad 이하면 열세.
   * 선포 창과 배치 화면의 말만 읽는다. 전투는 읽지 않는다.
   */
  odds: z.strictObject({ good: z.number().min(0), bad: z.number().max(0) }),
  /** 진 까닭(T175): 다시 싸워 볼 수, 「해볼 만했다」의 승률, 모자란 것이라고 말할 승률의 차이. 결과 화면만 읽는다. */
  lossReason: z.strictObject({
    sims: z.number().int().positive(),
    winnable: z.number().min(0).max(1),
    gain: z.number().min(0).max(1),
  }),
  /**
   * 연대 구간마다 전술을 이기는 전술(T92, 기획서 13.7절). 배치 화면의 조언만 읽는다. 전투는 읽지 않는다.
   * 두 군대 중 높은 쪽의 연대로 구간을 고른다. 뚜렷이 이기는 전술이 없으면 비워 둔다.
   */
  tacticMatchups: z
    .array(
      z.strictObject({
        minCohesion: z.number().min(0),
        counters: z.partialRecord(tacticIdSchema, tacticIdSchema),
      }),
    )
    .min(1)
    .refine(
      (rows) =>
        rows.every((r, i) =>
          i === 0 ? r.minCohesion === 0 : r.minCohesion > rows[i - 1]!.minCohesion,
        ),
      { message: "minCohesion must start at 0 and increase" },
    ),
  /** 이웃 왕국의 선발대(T75, Q-042). 던전과 같은 고정 편성이고 우두머리는 없다. */
  vanguard: z.strictObject({
    kingdom: z.string().min(1),
    army: dungeonArmySchema.pick({ units: true }),
    reward: z.strictObject({ tribute: z.number() }),
  }),
  remnant: z.strictObject({
    army: dungeonArmySchema,
    reward: z.strictObject({ tribute: z.number() }),
  }),
  /**
   * 위협도(기획서 21.1절, T32·T112, Q-053). 해마다 봄에 yearlyDecay만큼 줄고, 속국 불만의 평균이 한 해 내내
   * calm.unrestBelow 아래였으면 calm.amount만큼 더 준다. 가진 땅의 floor 아래로는 내려가지 않는다.
   * wary: 문턱부터 정찰 발각 확률에 detect를 더한다.
   * coalition, hero: 문턱 at부터 해마다 봄 판정 확률 (위협도 − base) × mult.
   */
  threat: z.strictObject({
    yearlyDecay: z.number(),
    calm: z.strictObject({ unrestBelow: z.number(), amount: z.number() }),
    floor: z.strictObject({ ruin: z.number(), vassal: z.number(), puppet: z.number() }),
    wary: z.strictObject({ at: z.number(), detect: z.number() }),
    coalition: z.strictObject({ at: z.number(), base: z.number(), mult: z.number() }),
    hero: z.strictObject({ at: z.number(), base: z.number(), mult: z.number() }),
  }),
  /**
   * 연합군(T114, 기획서 21.1절). members 가맹국 수, foreignCover 다른 나라 부대끼리의 연대 커버 배율,
   * cohesion 섞인 군대의 부대마다 더하는 연대(Q-060. 나라에 남은 연대는 그대로다),
   * breakChance 한 번 진 연합이 봄마다 깨질 확률, brokenIntel 깨질 때 열리는 정보 등급. 결성 문턱은 threat.coalition.
   */
  coalition: z.strictObject({
    members: intRange,
    foreignCover: z.number().min(0).max(1),
    cohesion: z.number().max(0),
    breakChance: z.number().min(0).max(1),
    brokenIntel: z.number().int().min(0).max(4),
  }),
  /**
   * 용사 원정(T117, 기획서 21.2절, Q-055·Q-056). 문턱과 확률은 threat.hero, 격퇴 경험은 xp.heroRepel.
   * parties 파티와 사람(id, 직업, 능력), jobs 직업 → 병종, size 오는 인원, layouts 직업마다 서는 칸(좌우는 뒤집힐 수 있다).
   * hpMult 체력 배율, duelDamage 결투에서 주는 피해의 배율, routAtOrBelow 이 수 이하로 줄면 물러난다.
   * gate 본거지 성문: base + 성벽 수치 × perWall(TODO(Q-062)). easeThreat 격퇴하면 내려가는 위협도.
   */
  heroRaid: z.strictObject({
    parties: z
      .array(
        z.strictObject({
          id: z.string().min(1),
          /** 밝은 겉옷과 파티의 색(T118). 부대와 달리 늘 밝은 바탕으로 가른다. */
          coat: colorPairSchema,
          accent: colorPairSchema,
          /** 격퇴하면 얻는 유물(T131). 시작 사기나 주는 피해의 비율 가운데 하나. 전통의 효과보다 크지 않게 둔다. */
          relic: z.union([
            z.strictObject({ morale: z.number().positive() }),
            z.strictObject({ damage: z.number().positive() }),
          ]),
          members: z
            .array(
              z.strictObject({
                id: z.string().min(1),
                job: heroJobSchema,
                ability: z.number(),
                portrait: z.string(),
                hair: colorPairSchema,
              }),
            )
            .min(1),
        }),
      )
      .min(1),
    jobs: z.record(heroJobSchema, troopIdSchema),
    size: intRange,
    cohesion: z.number(),
    hpMult: z.number().positive(),
    duelDamage: z.number().positive(),
    routAtOrBelow: z.number().int().min(0),
    gate: z.strictObject({ base: z.number().positive(), perWall: z.number().min(0) }),
    layouts: z.array(z.record(heroJobSchema, cellIdSchema)).min(1),
    easeThreat: z.number().min(0),
    reward: z.strictObject({ tribute: z.number() }),
  }),
  kingdomSizes: z.strictObject({
    minor: kingdomSizeSchema,
    middle: kingdomSizeSchema,
    major: kingdomSizeSchema,
    guardTopShare: z.number().min(0).max(1),
  }),
  /**
   * 이적 시장(5단계 T53, 기획서 12장). 수치는 초안이다(T60에서 맞춘다).
   * - 참가는 rank부터. 매물 상한 능력은 등급마다 abilityCap(없는 등급은 참가 전).
   * - 매물은 계절마다 listings 개수만큼 다시 뽑는다. 생성 매물의 능력·연대 구간은 generated(능력 끝은 상한으로 자른다).
   * - 가치 = 능력 × (1 + 연대 / valueCohDiv). 시장 가격 = 가치 × 문화 수요(맞으면 cultureDemand) × (1 + 위협도 / threatDiv).
   * - 사기: 연대 × cohesionKeep(내림). 병사 사기: 연대 soldierCohesion, 가격 × soldierPriceMult(바로 되파는 값보다 싸지 않다). 팔기: 가치 × sellMult.
   */
  market: z.strictObject({
    rank: rankIdSchema,
    abilityCap: z.partialRecord(rankIdSchema, z.number()),
    listings: intRange,
    generated: z.strictObject({ ability: intRange, cohesion: intRange }),
    valueCohDiv: z.number().positive(),
    cultureDemand: z.number().positive(),
    threatDiv: z.number().positive(),
    cohesionKeep: z.number().min(0).max(1),
    soldierCohesion: z.number().min(0),
    soldierPriceMult: z.number().positive(),
    sellMult: z.number().positive(),
    exile: z.strictObject({
      chance: z.number().min(0).max(1),
      loyalty: z.number(),
      priceMult: z.number().positive(),
      kingdomChance: z.number().min(0).max(1),
    }),
    mercenary: z.strictObject({
      share: z.number().min(0).max(1),
      tradeShare: z.number().min(0).max(1),
      tradeCultures: z.array(cultureIdSchema),
      seasons: intRange,
      feeMult: z.number().positive(),
    }),
    loyalty: z.strictObject({
      leadDrill: z.number(),
      win: z.number(),
      max: z.number(),
      /** 파산한 계절마다(기획서 20장). */
      bankruptPerSeason: z.number(),
      /** 이보다 낮으면 태업한다(T143, 기획서 17.1절). */
      slackBelow: z.number(),
    }),
    /** 왕국의 시장(T56). 기획서 10.2절 「시장」. */
    kingdom: z.strictObject({
      buy: z.number().min(0).max(1),
      sell: z.number().min(0).max(1),
      tradeCultureMult: z.number().positive(),
      tradeCultures: z.array(cultureIdSchema),
      newsCohesion: z.number(),
      reportDecay: z.number().int().min(0),
    }),
  }),
  /** 왕국끼리의 국경 전투(T56). 기획서 10.2절 「전쟁 판단」. */
  border: z.strictObject({
    chance: z.number().min(0).max(1),
    units: z.number().int().min(0),
    cohesion: z.number(),
  }),
  /** 마계 평의회(T58). 기획서 5.3절, 작업 지시서 5단계 부록 A. */
  council: z.strictObject({
    annual: z.strictObject({
      xp: z.number(),
      offer: z.number().int().min(1),
      pair: z.tuple([z.enum(ANNUAL_TASKS), z.enum(ANNUAL_TASKS)]),
      tasks: z.array(z.enum(ANNUAL_TASKS)).min(1),
    }),
    perks: z.array(z.enum(["blueprint", "rareListing", "extraPower"])).min(1),
    blueprintDiscount: z.number().min(0).max(1),
    rareListingOverCap: z.number(),
    goals: z.strictObject({
      veteranCohesion: z.number(),
      veterans: z.number().int(),
      lowThreat: z.number(),
      treasury: z.number(),
      seaCulture: cultureIdSchema,
    }),
  }),
  /** 군주의 권능(T121). 기획서 5.2절. 효과의 세기는 balance.powers. */
  powers: z.strictObject({
    slots: z.number().int().min(1),
    /** 열리는 순서. lineage가 있으면 그 출신에게만 열린다(T126). */
    unlock: z
      .array(
        z.strictObject({
          id: powerIdSchema,
          rank: rankIdSchema,
          lineage: lineageIdSchema.optional(),
        }),
      )
      .min(1),
    uses: z.strictObject({
      base: z.number().int().min(1),
      moreFrom: rankIdSchema,
      more: z.number().int().min(1),
    }),
    threat: z.number().min(0),
    bloodPactCoh: z.number().max(0),
    sealSeasons: z.number().int().min(1),
  }),
  /** 공방과 병종 장비(T128). 기획서 9.1절. */
  workshop: z.strictObject({
    cost: z.number().positive(),
    rank: rankIdSchema,
    forgeSeasons: z.number().int().min(1),
    /** 단마다 여는 등급과 값. 앞이 1단이다. */
    steps: z.array(z.strictObject({ rank: rankIdSchema, cost: z.number().positive() })).min(1),
    /** stat: 한 단이 병종의 주 능력마다 더하는 값. costMult: 단의 값에 곱한다. */
    gear: z.partialRecord(
      troopIdSchema,
      z.strictObject({ stat: z.number().positive(), costMult: z.number().positive() }),
    ),
  }),
  /** 부대 전통(T124). 기획서 7.3절. */
  traditions: z.strictObject({
    /** 힘을 하나씩 깨우는 연대. 낮은 것부터. */
    wake: z.array(z.number().positive()).min(1),
    underWalls: z.strictObject({ morale: z.number().positive() }),
    unbroken: z.strictObject({ breakMorale: z.number().negative() }),
    heroHunter: z.strictObject({ damage: z.number().positive() }),
    threeGuards: z.strictObject({
      generals: z.number().int().min(1),
      assignGeneralCoh: z.number().max(0),
    }),
    oldFlag: z.strictObject({
      years: z.number().int().min(1),
      retireCohesion: z.number().positive(),
      floor: z.number().positive(),
    }),
    grudge: z.strictObject({ routs: z.number().int().min(1), morale: z.number().negative() }),
    vengeance: z.strictObject({ damage: z.number().positive() }),
  }),
  /** 참모와 위임(T57). 기획서 4.2절. */
  staff: z.strictObject({
    emptyEfficiency: z.number().positive(),
    statBase: z.number(),
    perPoint: z.number(),
    report: z.strictObject({
      cohesionDrop: z.number().positive(),
      affinityDrop: z.number().positive(),
      unrest: z.number(),
    }),
  }),
});

export const mapSchema = z.strictObject({
  nodes: z.array(
    z.strictObject({
      id: z.string().min(1),
      kind: z.enum(["home", "kingdom", "dungeon"]),
      /** 지도 화면 위치(0~100, 왼쪽 위 기준 백분율). 게임 규칙에는 쓰지 않는다. */
      x: z.number().min(0).max(100),
      y: z.number().min(0).max(100),
    }),
  ),
  edges: z.array(
    z.strictObject({
      a: z.string().min(1),
      b: z.string().min(1),
      weeks: z.number().int().min(1).max(3),
    }),
  ),
});

/** 거점 화면이 들어가는 기능 화면(6단계 K1). UI의 화면 이름이지만 여기서는 문자열로만 본다. */
export const keepScreenIds = [
  "hq",
  "territory",
  "map",
  "report",
  "expedition",
  "barracks",
  "roster",
  "family",
  "chronicle",
  "market",
  "staff",
  "council",
] as const;

/** 거점 화면의 장소(6단계 K1). 그림 위 위치와 들어가는 화면. 게임 규칙에는 쓰지 않는다. */
export const keepSchema = z.strictObject({
  places: z
    .array(
      z.strictObject({
        id: z.string().min(1),
        /** 그림 위 위치(0~100, 왼쪽 위 기준 백분율). 장소 표지의 가운데. */
        x: z.number().min(0).max(100),
        y: z.number().min(0).max(100),
        /** 하나면 바로 들어가고, 둘이면 작은 메뉴를 띄운다. */
        screens: z.array(z.enum(keepScreenIds)).min(1).max(2),
      }),
    )
    .min(1),
});

export const kingdomsSchema = z.array(
  z.strictObject({
    id: z.string().min(1),
    size: kingdomSizeIdSchema,
    cultures: z.array(cultureIdSchema).min(1),
    seed: z.number().int(),
    production: z.number(),
    wall: z.number(),
    colors: colorPairSchema,
  }),
);

export const dungeonsSchema = z.array(
  z.strictObject({
    id: z.string().min(1),
    /** remnant는 dungeons.json에 두지 않는다. 멸망 영지에 생기는 잔당 던전(campaign.remnant의 틀, T33). */
    kind: z.enum(["frontier", "supply", "trial", "remnant"]),
    army: dungeonArmySchema,
    reward: z.strictObject({ tribute: z.number() }),
    targetKingdom: z.string().min(1).optional(),
  }),
);

export const culturesSchema = z.record(
  cultureIdSchema,
  z.strictObject({
    bulwark: z.number(),
    wedge: z.number(),
    wings: z.number(),
    obliqueLeft: z.number(),
    obliqueRight: z.number(),
  }),
);

const syllables = z.array(z.string().min(1)).min(1);

export const namesSchema = z.strictObject({
  unitPattern: z.string().min(1),
  /** 부대 번호 서수 꼴. 키는 Intl.PluralRules의 ordinal 범주, 값은 `{n}`을 담은 꼴. */
  unitOrdinal: z.record(z.string(), z.string().includes("{n}")),
  unitPrefixes: z.record(z.enum(["legion", ...cultureIdSchema.options]), syllables),
  person: z.record(
    cultureIdSchema,
    z.strictObject({ front: syllables, middle: syllables, endM: syllables, endF: syllables }),
  ),
  demon: z.strictObject({ front: syllables, end: syllables }),
});

export type CultureId = z.infer<typeof cultureIdSchema>;
export type KingdomDef = z.infer<typeof kingdomsSchema>[number];
export type DungeonDef = z.infer<typeof dungeonsSchema>[number];
export type Campaign = z.infer<typeof campaignSchema>;

/**
 * 초상 목록(tools/portraits.ts가 art/portraits에서 만든다). 검수를 통과한 파일만 있다(기획서 24.3절 1번).
 * 태그는 초상 지침 7절. 모르는 키는 무시한다(지침 11.1절).
 */
export const portraitsSchema = z.array(
  z.object({
    id: z.string().regex(/^portrait\.[a-z]+\.\d{4}$/),
    pool: z.enum(["general", "demon", "princess", "prince", "hero"]),
    sex: z.enum(["m", "f"]),
    ageBand: z.enum(["20s", "30s", "40s"]),
    /** 용사는 왕국의 복식을 입지 않아 비어 있다. */
    culture: z.array(z.string()),
    race: z.enum(["human", "half-demon", "demon"]),
    role: z.string().optional(),
  }),
);

export type PortraitDef = z.infer<typeof portraitsSchema>[number];

export interface Content {
  balance: z.infer<typeof balanceSchema>;
  troops: z.infer<typeof troopsSchema>;
  tactics: z.infer<typeof tacticsSchema> & z.infer<typeof extraTacticsSchema>;
  strings: z.infer<typeof stringsSchema>;
  devPresets: z.infer<typeof devPresetsSchema>;
  campaign: Campaign;
  map: z.infer<typeof mapSchema>;
  keep: z.infer<typeof keepSchema>;
  kingdoms: KingdomDef[];
  dungeons: DungeonDef[];
  cultures: z.infer<typeof culturesSchema>;
  names: z.infer<typeof namesSchema>;
  portraits: PortraitDef[];
}

export function parseContentFile<T>(file: string, schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const lines = result.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
      return `${file}:${path}: ${issue.message}`;
    });
    throw new Error(lines.join("\n"));
  }
  return result.data;
}
