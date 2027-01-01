import { create } from "zustand";
import type { GoalJump } from "./goalJump";
import { loadContent } from "@content/load";
import type { BattleResult, CellId, PowerId, TroopId } from "@engine/battle/types";
import { bonusOffer, takeBonus } from "@game/bonus";
import { assignGeneral, swapSortie } from "@game/barracks";
import { setDefenseFormation, startDefenseBattle } from "@game/coalition";
import { coalitionNotice, type CoalitionNotice } from "@game/coalitionView";
import { deployView } from "@game/deployView";
import {
  advanceWeek,
  declareExpedition,
  battleExpedition,
  siegePending,
  takeSurrender,
  defaultSortie,
  playerSide as expeditionPlayerSide,
  setExpeditionFormation,
  startExpeditionBattle,
  type WeekChoice,
} from "@game/expedition";
import { endingNow } from "@game/ending";
import { newAwakenings, type Awakening } from "@game/bloodline";
import { breakAlliance } from "@game/alliance";
import { conquer, type ConquestChoice } from "@game/conquest";
import { chooseAnnual } from "@game/council";
import {
  buyExile,
  buySoldiers,
  buyUnit,
  extendMercenary,
  hireMercenary,
  sellUnit,
} from "@game/market";
import { appointStaff, setDelegate } from "@game/staff";
import type { AnnualTaskId } from "@content/schema";
import { setEducation } from "@game/education";
import { foundUnit } from "@game/facilities";
import { forgeGear } from "@game/workshop";
import { setFamilyPolicy, setFestival } from "@game/family";
import { takeHostage } from "@game/hostage";
import { markGuideSeen, resetGuide, setGuideOff, type GuideId } from "@game/guide";
import {
  setGarrison,
  setVassalTax,
  setRebellionFormation,
  startRebellionBattle,
} from "@game/vassal";
import type { ScoutMode } from "@game/intel";
import { advanceToDecision, type Trip } from "@game/nextDecision";
import { newGame } from "@game/newGame";
import { prologuePending, setPrologueFormation, startPrologueBattle } from "@game/prologue";
import { setVanguardFormation, startVanguardBattle, vanguardError } from "@game/vanguard";
import { heroesNotice, type HeroesNotice } from "@game/heroesNotice";
import { gainsBetween, levelUpBetween, type Gains, type LevelUp } from "@game/gains";
import { heroMember } from "@game/heroParty";
import { setHomeDefense, startHeroBattle } from "@game/heroes";
import { settleBattle } from "@game/battleOutcome";
import { heroesPending, homeBattleError, invasionPending } from "@game/homeBattle";
import { setPowers, type BattleOpts } from "@game/powers";
import { deceivableCells } from "@game/duelForecast";
import { assignRelic } from "@game/relics";
import type { Result } from "@game/result";
import { AUTO_SLOT, shouldAutosave } from "@game/save";
import { applyDecision, endSeason, setDrill } from "@game/season";
import type {
  Child,
  ConstructionKind,
  DrillPolicy,
  BonusKind,
  EduPolicy,
  FamilyPolicy,
  GameState,
  LineageId,
  RankId,
  StaffRole,
} from "@game/types";
import { rewardedAds, type AdOutcome } from "@platform/ads";
import type { BackdropId } from "@render/art/backdrop";
import type { Coat } from "@render/art/flag";
import { setPortraitFiles, type PortraitFile } from "@render/art/portrait";
import { useBattleStore } from "@ui/battle/battleStore";
import { portraitUrl } from "@ui/theme/portraitUrl";
import { battleBackdrop, enemyCoat } from "./battleBackdrop";
import type { KeptFormation } from "./deployPanel";
import { useSaveStore } from "@ui/save/saveStore";

/**
 * 캠페인 화면 스토어(2단계 T21). 게임 규칙은 src/game이 계산하고, 여기는 명령을 넘기고 결과를 받는다.
 * 상태가 바뀔 때마다 shouldAutosave로 자동 저장을 판정한다.
 */

const content = loadContent();

export type CampaignScreen =
  /** 거점(6단계 K1): 첫 화면. 본거지 그림 위의 장소로 기능 화면에 들어간다. */
  | "keep"
  | "hq"
  | "map"
  | "report"
  /** 영지(3단계 T34): 속국별 주둔, 불만 요인, 반란 확률. */
  | "territory"
  /** 장군 명부(3단계 T34). */
  | "roster"
  | "barracks"
  | "expedition"
  | "deploy"
  | "battle"
  /** 가문(4단계 T46): 배우자·후보, 아이, 축제, 가문 시설, 가문 지출. */
  | "family"
  /** 연대기(T70). */
  | "chronicle"
  /** 이적 시장(5단계 T59): 매물, 사기·팔기, 망명 장군, 용병 계약. */
  | "market"
  /** 참모(5단계 T59): 자리 넷, 위임, 효율, 예외 보고. */
  | "staff"
  /** 마계 평의회(5단계 T59): 연간 과제, 특전. */
  | "council"
  /** 탈환 프롤로그 장면(4단계 T49): 도입 두 장, 또는 승리와 볼모 공주. */
  | "prologue"
  /** 엔딩(T109): 최종전에서 이긴 때, 그리고 연대기에서 다시 볼 때. */
  | "ending"
  /** 개발 빌드 전용 개발 도구(T23). */
  | "dev";

/** 탈환 프롤로그 장면(4단계 T49). intro: 탈환전 앞, victory: 이긴 뒤. */
export type PrologueScene = "intro" | "victory";

/** 성년 의식 화면에 보일 것(4단계 T46). 장군이 된 아이의 아이 시절 기록을 함께 둔다. */
export interface Ceremony {
  generalId: string;
  child: Child;
}

interface CampaignStore {
  game: GameState | null;
  screen: CampaignScreen;
  /** 지도·리포트에서 고른 노드 id. */
  selected: string | null;
  /** 목표 줄을 눌러 왔는가(T151). 지도가 고른 곳의 설명까지 내려간다. */
  jumped: boolean;
  /** 휴대폰 본부에서 켠 부분(T100). null이면 본부가 고른다. */
  hqPart: string | null;
  setHqPart: (part: string) => void;
  /** 병영을 다시 열 때 켤 부분(T152). */
  barracksPart: "units" | "build";
  /** 목표 줄이 가리키는 화면으로 간다. */
  follow: (jump: GoalJump) => void;
  /** 마지막 명령의 거부 코드(error.{code}). */
  error: string | null;
  /** 등급 상승 의식(3단계 T34). 계절 끝에 등급이 오르면 채우고, 받들면 비운다. */
  rankUp: { from: RankId; to: RankId; level: number } | null;
  dismissRankUp: () => void;
  /** 방금 얻은 것과 레벨업(T158). 주나 화면이 바뀌면 묵은 것을 지운다. 세이브에 넣지 않는다. */
  gains: Gains | null;
  levelUp: LevelUp | null;
  clearMoments: () => void;
  /** 성년 의식(4단계 T46). 봄에 아이가 장군이 되면 채우고, 하나씩 닫는다. */
  ceremonies: Ceremony[];
  dismissCeremony: () => void;
  /** 피가 깨어난 사람(T147). 장면을 하나씩 보고 닫는다. */
  awakenings: Awakening[];
  dismissAwakening: () => void;
  /** 연합군의 선전포고나 방어전 결과를 알리는 창(T115). 보고 닫으면 비운다. */
  coalitionNotice: CoalitionNotice | null;
  dismissCoalitionNotice: () => void;
  /** 용사가 온다는 소식이나 방어전 결과를 알리는 창(T118). */
  heroesNotice: HeroesNotice | null;
  dismissHeroesNotice: () => void;
  /** 탈환 프롤로그 장면(T49). screen이 "prologue"일 때 무엇을 보일지. */
  prologueScene: PrologueScene;
  /** 지금 전투가 벌어지는 곳의 배경(T82). 전투를 열 때 정한다. */
  backdrop: BackdropId;
  /** 지금 전투의 적 소속색(T83). backdrop과 함께 정한다. */
  enemyCoat: Coat | undefined;
  /** 지금 전투의 연합군 가맹국(T115). 연합군이 아니면 비어 있다. */
  enemyNations: string[];
  /** 장면을 닫는다: intro는 탈환전 배치로, victory는 가문 화면으로. */
  leavePrologueScene: () => void;
  /** 엔딩 화면(T109)을 닫으면 갈 곳. 처음 볼 때는 거점, 다시 볼 때는 연대기다. */
  endingBack: "keep" | "chronicle";
  replayEnding: () => void;
  start: (seed: number, lineage?: LineageId, portraitId?: string) => void;
  /** 개발 도구(T23): 세월 넘기기 결과나 불러온 JSON으로 상태를 바꾼다. 자동 저장하지 않는다. */
  replaceGame: (game: GameState) => void;
  continueAuto: () => Promise<boolean>;
  setScreen: (screen: CampaignScreen) => void;
  select: (id: string | null) => void;
  clearError: () => void;
  pass: () => void;
  scout: (kingdomId: string, mode: ScoutMode) => boolean;
  /** 시설 건설(3단계 T30). 큰 결정 1회. */
  build: (facility: ConstructionKind) => void;
  /** 부대 창설(3단계 T30). 병영 행동이라 큰 결정을 쓰지 않는다. */
  found: (troop: TroopId) => boolean;
  /** 장비 벼리기(T129). 공물만 쓴다. */
  forge: (troop: TroopId) => void;
  /** go면 선포하고 곧바로 다음 결정까지 간다(T152). */
  declare: (kind: "kingdom" | "dungeon", id: string, go?: boolean) => boolean;
  /** targetId가 없으면 끝나지 않은 원정 중 첫째(5단계 T52). */
  advance: (choice: WeekChoice, targetId?: string) => void;
  /** 원정을 다음 결정까지 진행한다(T62). 멈춘 까닭은 trip에 남는다. */
  advanceToDecision: () => void;
  /** 마지막 「다음 결정까지」의 결과. trip.state가 지금 판일 때만 유효하다(판이 바뀌면 옛 알림이다). */
  trip: Trip | null;
  /** 점령 선택(3단계 T32). 고르면 회군이 시작된다. */
  conquer: (choice: ConquestChoice) => void;
  endSeason: () => void;
  /** 속국 주둔 지정(3단계 T33). 계절 방침이라 큰 결정을 쓰지 않는다. */
  setGarrison: (kingdomId: string, unitIds: string[]) => boolean;
  setVassalTax: (kingdomId: string, rate: number) => boolean;
  setDrill: (unitId: string, policy: DrillPolicy | null) => void;
  assignGeneral: (unitId: string, generalId: string | null) => void;
  /** 유물을 부대에 붙이거나(null이면) 창고에 둔다(T132). */
  assignRelic: (relic: string, unitId: string | null) => void;
  /** 보관한 편성(T63). 실행 중에만 있고 세이브에 넣지 않는다. 다른 판을 열면 지운다. */
  keptFormation: KeptFormation | null;
  keepFormation: (kept: KeptFormation) => void;
  /** 배치를 확정하고 야전을 연다. 전투 화면으로 간다. */
  /** deceive는 「기만」으로 무승부로 만들 칸(T126). 고를 수 없는 칸이면 없는 것으로 친다. */
  fight: (cells: Partial<Record<CellId, string>>, reserves: string[], deceive?: CellId) => boolean;
  /** 끝난 전투의 결과를 반영하고 원정 화면(회군)으로 돌아간다. */
  /** 배치 화면을 거치지 않고 지금 편성으로 싸운다(T152). 편성이 모자라면 배치 화면을 연다. */
  fightAsIs: () => void;
  /** 야전에 이긴 뒤 공성으로 간다. 공성할 수 있게 되면 배치 화면을 열거나(asIs가 아니면) 바로 싸운다. */
  assault: (targetId: string, asIs: boolean) => void;
  /** 무너진 성으로 나아가 항복을 받고 점령 선택으로 간다(T156). */
  acceptSurrender: (targetId: string) => void;
  resolveBattle: (result: BattleResult) => void;
  /** 진행 안내(캠페인 도입 4절): 본 것으로 남기기, 끄기·켜기, 다시 보기. 큰 결정을 쓰지 않는다. */
  seeGuide: (id: GuideId) => void;
  /** 방금 안내를 읽은 화면과 계절(T157). 여기 있는 동안 급하지 않은 다음 안내는 쉰다. */
  guideRest: string | null;
  setGuideOff: (off: boolean) => void;
  replayGuide: () => void;
  /** 가문(4단계 T41~T46). 혼인과 구애는 큰 결정, 나머지는 결정을 쓰지 않는다. */
  setFamilyPolicy: (memberId: string, policy: FamilyPolicy) => void;
  setFestival: (on: boolean) => void;
  marry: (memberId: string) => void;
  /** 부부의 시간(2026-12-07 개정, 큰 결정). 결과는 game.coupleTime에 남는다. */
  coupleTime: (memberId: string) => void;
  court: (kingdomId: string, royalId: string) => void;
  takeHostage: (kingdomId: string, royalId: string) => void;
  /** 외교 혼인(T148, 큰 결정). 응했는지 거절했는지, 청하지 못했으면 undefined. */
  proposeAlliance: (
    kingdomId: string,
    generalId: string,
    royalId: string,
  ) => "made" | "refused" | undefined;
  /** 동맹을 깬다(T148). 큰 결정을 쓰지 않는다. */
  breakAlliance: () => boolean;
  setEducation: (childId: string, policy: EduPolicy | null) => void;
  /** 광고를 끝까지 보고 덤을 받는다(T153). 광고가 없거나 중간에 닫으면 아무 일도 없다. */
  watchForBonus: (kind: BonusKind) => Promise<AdOutcome>;
  /** 이적 시장(5단계 T53·T54). 큰 결정을 쓰지 않는다. */
  buyUnit: (listingId: string) => boolean;
  /** 본거지 출전 칸의 부대를 맞바꾼다(5단계 T59). 큰 결정을 쓰지 않는다. */
  swapSortie: (inId: string, outId: string) => boolean;
  buySoldiers: (listingId: string) => boolean;
  hireMercenary: (listingId: string) => boolean;
  buyExile: (listingId: string) => boolean;
  sellUnit: (unitId: string) => boolean;
  extendMercenary: (unitId: string) => boolean;
  /** 참모(5단계 T57). 큰 결정을 쓰지 않는다. */
  appointStaff: (role: StaffRole, generalId: string | null) => boolean;
  setDelegate: (role: StaffRole, on: boolean) => boolean;
  /** 평의회 연간 과제(5단계 T58). */
  chooseAnnual: (id: AnnualTaskId) => boolean;
  /** 장전할 권능을 고른다(T122). */
  setPowers: (powers: PowerId[]) => boolean;
}

/** 안내를 쉬는 자리: 화면이나 계절이 바뀌면 달라진다(T157). */
export function guidePlace(screen: CampaignScreen, game: GameState): string {
  return `${screen}:${game.clock.year}.${game.clock.season}`;
}

export const useCampaignStore = create<CampaignStore>((set, get) => {
  /** 새 상태를 받아들이고, 자동 저장할 때면 저장한다. */
  const commit = (next: GameState) => {
    const prev = get().game;
    set({ game: next, error: null });
    if (prev !== null && prev.lord.rank !== next.lord.rank) {
      // 한 계절에 두 등급을 넘어도 의식은 한 번, 처음 등급에서 마지막 등급까지 모아 보인다.
      const from = get().rankUp?.from ?? prev.lord.rank;
      set({ rankUp: { from, to: next.lord.rank, level: next.lord.level } });
    }
    if (prev !== null) {
      // 탈환전은 승리 장면이 따로 알린다.
      const gained = prologuePending(prev) ? undefined : gainsBetween(prev, next, content);
      const { year, season, week } = prev.clock;
      const moved =
        year !== next.clock.year || season !== next.clock.season || week !== next.clock.week;
      if (gained !== undefined || moved) set({ gains: gained ?? null });
      const up = levelUpBetween(prev, next, content);
      if (up !== undefined) set({ levelUp: up });
      else if (year !== next.clock.year || season !== next.clock.season) set({ levelUp: null });
    }
    // 성년 의식(T46): 아이 목록에서 빠지고 장군 명부에 든 가문 자식.
    if (prev !== null) {
      const before = new Set(prev.player.generals.map((g) => g.id));
      const grown = next.player.generals
        .filter((g) => g.origin === "family" && !before.has(g.id))
        .flatMap((g) => {
          const child = (prev.children ?? []).find((c) => c.id === g.id);
          return child === undefined ? [] : [{ generalId: g.id, child }];
        });
      if (grown.length > 0) set({ ceremonies: [...get().ceremonies, ...grown] });
      const awake = newAwakenings(prev, next);
      if (awake.length > 0) set({ awakenings: [...get().awakenings, ...awake] });
    }
    const notice = prev === null ? undefined : coalitionNotice(prev, next);
    if (notice !== undefined) set({ coalitionNotice: notice });
    // 연합이 그사이 깨졌으면 묵은 선전포고는 접는다. 땅을 잃은 결과는 연합이 흩어진 뒤에도 남는다.
    else if (next.coalition === undefined && get().coalitionNotice?.kind === "declared") {
      set({ coalitionNotice: null });
    }
    const heroes = prev === null ? undefined : heroesNotice(prev, next, content);
    if (heroes !== undefined) set({ heroesNotice: heroes });
    if (prev !== null && prev.ending === undefined && next.ending !== undefined) {
      set({ screen: "ending", endingBack: "keep" });
    }
    if (prev !== null && shouldAutosave(prev, next)) {
      void useSaveStore.getState().save(AUTO_SLOT, next);
    }
  };

  const apply = (run: (g: GameState) => Result<GameState>): boolean => {
    const game = get().game;
    if (game === null) return false;
    const r = run(game);
    if (!r.ok) {
      set({ error: r.error });
      return false;
    }
    commit(r.state);
    return true;
  };

  return {
    game: null,
    screen: "keep",
    selected: null,
    jumped: false,
    hqPart: null,
    barracksPart: "units",
    setHqPart: (part) => {
      set({ hqPart: part });
    },
    follow: (jump) => {
      set({
        screen: jump.screen,
        error: null,
        jumped: jump.screen === "map",
        hqPart: jump.screen === "hq" ? jump.part : null,
        // 권할 곳이 없으면 비운다. 앞서 고른 닫힌 던전이 열린 채로 남지 않게(T179).
        ...(jump.screen === "map" ? { selected: jump.select ?? null } : {}),
      });
    },
    error: null,
    gains: null,
    levelUp: null,
    clearMoments: () => {
      set({ gains: null, levelUp: null });
    },
    rankUp: null,
    dismissRankUp: () => {
      set({ rankUp: null });
    },
    ceremonies: [],
    dismissCeremony: () => {
      set({ ceremonies: get().ceremonies.slice(1) });
    },
    awakenings: [],
    dismissAwakening: () => {
      set({ awakenings: get().awakenings.slice(1) });
    },
    coalitionNotice: null,
    dismissCoalitionNotice: () => {
      set({ coalitionNotice: null });
    },
    heroesNotice: null,
    dismissHeroesNotice: () => {
      set({ heroesNotice: null });
    },
    prologueScene: "intro",
    backdrop: "field",
    enemyCoat: undefined,
    enemyNations: [],
    endingBack: "keep",
    replayEnding: () => {
      set({ screen: "ending", endingBack: "chronicle", error: null });
    },
    leavePrologueScene: () => {
      set({ screen: get().prologueScene === "intro" ? "deploy" : "family", error: null });
    },
    start: (seed, lineage, portraitId) => {
      // 새 게임은 본거지 탈환으로 시작한다(T49): 도입 장면 → 탈환전 배치.
      set({
        game: newGame(seed, content, lineage, portraitId),
        keptFormation: null,
        screen: "prologue",
        prologueScene: "intro",
        selected: null,
        error: null,
        rankUp: null,
        gains: null,
        levelUp: null,
        ceremonies: [],
        awakenings: [],
        coalitionNotice: null,
        heroesNotice: null,
      });
    },
    replaceGame: (game) => {
      set({
        game,
        keptFormation: null,
        error: null,
        rankUp: null,
        gains: null,
        levelUp: null,
        awakenings: [],
        coalitionNotice: null,
        heroesNotice: null,
      });
    },
    continueAuto: async () => {
      const loaded = await useSaveStore.getState().load(AUTO_SLOT, content);
      if (loaded === null) {
        set({ error: "noSave" });
        return false;
      }
      if (!loaded.ok) {
        set({ error: loaded.error });
        return false;
      }
      set({
        game: loaded.state,
        keptFormation: null,
        // 탈환전 전에 저장된 판은 탈환전 배치로 돌아간다(T49).
        // 엔딩을 본 그 주에 저장된 판은 엔딩 화면으로 돌아간다(T109).
        screen: prologuePending(loaded.state)
          ? "deploy"
          : endingNow(loaded.state)
            ? "ending"
            : "keep",
        endingBack: "keep",
        selected: null,
        error: null,
        rankUp: null,
        gains: null,
        levelUp: null,
        awakenings: [],
        coalitionNotice: null,
        heroesNotice: null,
      });
      return true;
    },
    setScreen: (screen) => {
      set({ screen, error: null, jumped: false, hqPart: null, gains: null });
    },
    select: (id) => {
      set({ selected: id, error: null, jumped: false });
    },
    clearError: () => {
      set({ error: null });
    },
    pass: () => {
      apply((g) => applyDecision(g, { kind: "pass" }, content));
    },
    scout: (kingdomId, mode) =>
      apply((g) => applyDecision(g, { kind: "scout", kingdomId, mode }, content)),
    build: (facility) => {
      apply((g) => applyDecision(g, { kind: "build", facility }, content));
    },
    found: (troop) => {
      return apply((g) => foundUnit(g, troop, content));
    },
    forge: (troop) => {
      apply((g) => forgeGear(g, troop, content));
    },
    declare: (kind, id, go = false) => {
      // 둘째 전선(5단계 T52)은 본거지에 남은 부대에서 고른다(defaultSortie).
      const done = apply((g) => {
        const sortie = defaultSortie(g, content);
        return sortie === undefined
          ? { ok: false as const, error: "sortieCount" }
          : declareExpedition(g, { kind, id }, sortie.units, sortie.reserves, content);
      });
      if (done) set({ screen: "expedition" });
      if (done && go) get().advanceToDecision();
      return done;
    },
    advance: (choice, targetId) => {
      apply((g) => advanceWeek(g, choice, content, targetId));
    },
    trip: null,
    keptFormation: null,
    keepFormation: (kept) => {
      set({ keptFormation: kept });
    },
    advanceToDecision: () => {
      const game = get().game;
      if (game === null) return;
      const trip = advanceToDecision(game, content);
      if (trip.state !== game) commit(trip.state);
      set({ trip, error: trip.stop.reason === "refused" ? trip.stop.error : null });
    },
    conquer: (choice) => {
      apply((g) => conquer(g, choice, content));
    },
    endSeason: () => {
      const game = get().game;
      if (game === null) return;
      // 반란 주둔 전투(T33)나 연합군 방어전(T114)을 치르기 전에는 계절을 넘기지 않는다.
      const waiting = homeBattleError(game);
      if (waiting !== undefined) {
        set({ error: waiting });
        return;
      }
      commit(endSeason(game, content));
    },
    setGarrison: (kingdomId, unitIds) => apply((g) => setGarrison(g, kingdomId, unitIds, content)),
    setVassalTax: (kingdomId, rate) => apply((g) => setVassalTax(g, kingdomId, rate, content)),
    setDrill: (unitId, policy) => {
      apply((g) => setDrill(g, unitId, policy, content));
    },
    assignGeneral: (unitId, generalId) => {
      apply((g) => assignGeneral(g, unitId, generalId, content));
    },
    assignRelic: (relic, unitId) => {
      apply((g) => assignRelic(g, relic, unitId));
    },
    fight: (cells, reserves, deceive) => {
      // 탈환전(T49): 원정 없이 가진 부대로.
      const pending = get().game;
      const view = pending === null ? undefined : deployView(pending, content);
      if (view !== undefined) {
        set({
          backdrop: battleBackdrop(view),
          enemyCoat: enemyCoat(view, content),
          enemyNations: view.members ?? [],
        });
      }
      const opts: BattleOpts =
        pending !== null &&
        view !== undefined &&
        deceive !== undefined &&
        deceivableCells(pending, view, cells, content).includes(deceive)
          ? { deceive }
          : {};
      if (pending !== null && prologuePending(pending)) {
        if (!apply((g) => setPrologueFormation(g, cells, reserves, content))) return false;
        const game = get().game!;
        setPortraitFiles(portraitFiles(game));
        useBattleStore.getState().beginFromSession(startPrologueBattle(game, content), "a");
        set({ screen: "battle" });
        return true;
      }
      // 반란 주둔 전투(T33): 주둔 부대가 a, 교체 없음.
      if (get().game?.rebellions.length) {
        if (!apply((g) => setRebellionFormation(g, cells))) return false;
        const game = get().game!;
        const session = startRebellionBattle(game, content, opts);
        setPortraitFiles(portraitFiles(game));
        useBattleStore.getState().beginFromSession(session, "a");
        set({ screen: "battle" });
        return true;
      }
      // 연합군 방어전(T115): 우리가 성벽 안의 a다.
      if (pending !== null && invasionPending(pending)) {
        if (!apply((g) => setDefenseFormation(g, cells, reserves, content))) return false;
        const game = get().game!;
        setPortraitFiles(portraitFiles(game));
        useBattleStore.getState().beginFromSession(startDefenseBattle(game, content, opts), "a");
        set({ screen: "battle" });
        return true;
      }
      // 용사와의 방어전(T117): 우리가 본거지 성벽 안의 a다.
      if (pending !== null && heroesPending(pending)) {
        if (!apply((g) => setHomeDefense(g, cells, reserves, content))) return false;
        const game = get().game!;
        setPortraitFiles(portraitFiles(game));
        useBattleStore.getState().beginFromSession(startHeroBattle(game, content, opts), "a");
        set({ screen: "battle" });
        return true;
      }
      // 이웃 왕국의 선발대(T75): 원정 없이 본거지 편성으로.
      if (pending !== null && vanguardError(pending) === undefined) {
        if (!apply((g) => setVanguardFormation(g, cells, reserves, content))) return false;
        const game = get().game!;
        setPortraitFiles(portraitFiles(game));
        useBattleStore.getState().beginFromSession(startVanguardBattle(game, content), "a");
        set({ screen: "battle" });
        return true;
      }
      const done = apply((g) => setExpeditionFormation(g, cells, reserves, content));
      if (!done) return false;
      const game = get().game!;
      const session = startExpeditionBattle(game, content, opts);
      setPortraitFiles(portraitFiles(game));
      // 공성(3단계 T31)은 플레이어가 b다. 전투 화면이 좌우를 뒤집어 보인다.
      useBattleStore
        .getState()
        .beginFromSession(session, expeditionPlayerSide(battleExpedition(game)!));
      set({ screen: "battle" });
      return true;
    },
    fightAsIs: () => {
      const game = get().game;
      const view = game === null ? undefined : deployView(game, content);
      if (view === undefined) return;
      const { cells, reserves } = view.formation;
      const ready =
        Object.keys(cells).length === view.fieldSize && reserves.length <= view.maxReserves;
      if (ready) get().fight(cells, reserves);
      else set({ screen: "deploy", error: null });
    },
    assault: (targetId, asIs) => {
      if (!apply((g) => advanceWeek(g, "continue", content, targetId))) return;
      const game = get().game!;
      // 공성 준비가 계절을 넘겨 본거지에 싸울 일이 생겼거나, 다른 원정의 전투가 먼저면 원정 화면에 남는다.
      if (homeBattleError(game) !== undefined) return;
      const exp = battleExpedition(game);
      if (exp?.targetId !== targetId || !siegePending(exp)) return;
      if (asIs) get().fightAsIs();
      else set({ screen: "deploy", error: null });
    },
    acceptSurrender: (targetId) => {
      const waiting = () => battleExpedition(get().game!)?.targetId === targetId;
      if (!waiting() && !apply((g) => advanceWeek(g, "continue", content, targetId))) return;
      if (homeBattleError(get().game!) !== undefined || !waiting()) return;
      apply((g) => takeSurrender(g, content));
    },
    watchForBonus: async (kind) => {
      const ads = rewardedAds();
      const game = get().game;
      if (game === null || !ads.available()) return "none";
      if (bonusOffer(game, kind, content) === undefined) return "none";
      const outcome = await ads.show();
      if (outcome === "rewarded") apply((g) => takeBonus(g, kind, content));
      return outcome;
    },
    guideRest: null,
    seeGuide: (id) => {
      const game = get().game;
      if (game === null) return;
      set({ guideRest: guidePlace(get().screen, game) });
      commit(markGuideSeen(game, id));
    },
    setGuideOff: (off) => {
      const game = get().game;
      if (game !== null) commit(setGuideOff(game, off));
    },
    replayGuide: () => {
      set({ guideRest: null });
      const game = get().game;
      if (game !== null) commit(resetGuide(game));
    },
    setFamilyPolicy: (memberId, policy) => {
      apply((g) => setFamilyPolicy(g, memberId, policy));
    },
    setFestival: (on) => {
      const game = get().game;
      if (game !== null) commit(setFestival(game, on));
    },
    marry: (memberId) => {
      apply((g) => applyDecision(g, { kind: "marriage", memberId }, content));
    },
    coupleTime: (memberId) => {
      apply((g) => applyDecision(g, { kind: "coupleTime", memberId }, content));
    },
    court: (kingdomId, royalId) => {
      apply((g) => applyDecision(g, { kind: "courtship", kingdomId, royalId }, content));
    },
    takeHostage: (kingdomId, royalId) => {
      apply((g) => takeHostage(g, kingdomId, royalId, content));
    },
    proposeAlliance: (kingdomId, generalId, royalId) => {
      const asked = apply((g) =>
        applyDecision(g, { kind: "alliance", kingdomId, generalId, royalId }, content),
      );
      if (!asked) return undefined;
      return get().game?.alliance === undefined ? "refused" : "made";
    },
    breakAlliance: () => apply((g) => breakAlliance(g, content)),
    setEducation: (childId, policy) => {
      apply((g) => setEducation(g, childId, policy, content));
    },
    buyUnit: (id) => apply((g) => buyUnit(g, id, content)),
    swapSortie: (inId, outId) => apply((g) => swapSortie(g, inId, outId)),
    buySoldiers: (id) => apply((g) => buySoldiers(g, id, content)),
    hireMercenary: (id) => apply((g) => hireMercenary(g, id, content)),
    buyExile: (id) => apply((g) => buyExile(g, id, content)),
    sellUnit: (id) => apply((g) => sellUnit(g, id, content)),
    extendMercenary: (id) => apply((g) => extendMercenary(g, id)),
    appointStaff: (role, generalId) => apply((g) => appointStaff(g, role, generalId)),
    setDelegate: (role, on) => apply((g) => setDelegate(g, role, on)),
    chooseAnnual: (id) => apply((g) => chooseAnnual(g, id)),
    setPowers: (powers) => apply((g) => setPowers(g, powers, content)),
    resolveBattle: (result) => {
      const pending = get().game;
      if (pending !== null && prologuePending(pending)) {
        apply((g) => settleBattle(g, result, content));
        useBattleStore.getState().reset();
        // 지면 다시 배치로, 이기면 승리와 볼모 공주 장면.
        if (prologuePending(get().game!)) set({ screen: "deploy" });
        else set({ screen: "prologue", prologueScene: "victory" });
        return;
      }
      if (get().game?.rebellions.length) {
        apply((g) => settleBattle(g, result, content));
        useBattleStore.getState().reset();
        // 다음 반란이나 연합군 방어전이 남아 있으면 그 배치로, 아니면 거점으로.
        set({ screen: homeBattleError(get().game!) === undefined ? "keep" : "deploy" });
        return;
      }
      if (pending !== null && invasionPending(pending)) {
        // 지킨 것과 잃은 것은 coalitionNotice의 창이 알린다.
        apply((g) => settleBattle(g, result, content));
        useBattleStore.getState().reset();
        set({ screen: "keep" });
        return;
      }
      if (pending !== null && heroesPending(pending)) {
        // 얻은 것과 무너진 것은 heroesNotice의 창이 알린다.
        apply((g) => settleBattle(g, result, content));
        useBattleStore.getState().reset();
        set({ screen: "keep" });
        return;
      }
      if (pending !== null && vanguardError(pending) === undefined) {
        apply((g) => settleBattle(g, result, content));
        useBattleStore.getState().reset();
        // 지면 다시 배치로(그만두고 돌아갈 수 있다), 이기면 거점으로.
        set({ screen: get().game!.vanguard === undefined ? "keep" : "deploy" });
        return;
      }
      apply((g) => settleBattle(g, result, content));
      useBattleStore.getState().reset();
      set({ screen: "expedition" });
    },
  };
});

export function campaignContent() {
  return content;
}

/** 결투 장면이 쓸 장군 id → 초상(플레이어와 모든 왕국). */
function portraitFiles(game: GameState): Record<string, PortraitFile> {
  const files: Record<string, PortraitFile> = {};
  const defs = new Map(content.portraits.map((p) => [p.id, p]));
  const all = [...game.player.generals, ...Object.values(game.kingdoms).flatMap((k) => k.generals)];
  for (const g of all) {
    if (g.portraitId === undefined) continue;
    const def = defs.get(g.portraitId);
    files[g.id] = {
      url: portraitUrl(g.portraitId),
      // 반마의 초상은 뿔이 없거나 아주 작다.
      horns: def?.race === "demon",
      longHair: def?.sex === "f",
    };
  }
  // 용사(T118)는 장군이 아니라 부대 하나가 한 사람이다. 부대의 id로 얼굴을 찾는다.
  for (const id of Object.values(game.heroRaid?.cells ?? {})) {
    const portrait = heroMember(id, content)?.portrait;
    if (portrait === undefined) continue;
    const sex = defs.get(portrait)?.sex;
    files[id] = { url: portraitUrl(portrait), horns: false, longHair: sex === "f" };
  }
  return files;
}
