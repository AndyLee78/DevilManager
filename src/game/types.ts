import type { AnnualTaskId, CultureId, TraditionId } from "@content/schema";
import type { CellId, EndReason, PowerId, Row, StatBlock, TroopId } from "@engine/battle/types";

/** 데이터 명세 8.4, 9.4 게임 상태. 순수 JSON이다(기술 설계서 8절). 3단계 T27까지 쓰는 부분만 둔다. */

/** 기본 셋(방벽·쐐기·날개)과 몰아 서는 사선 좌·우(Q-037 답 C). */
export type TacticId = "bulwark" | "wedge" | "wings" | "obliqueLeft" | "obliqueRight";
export type Season = 0 | 1 | 2 | 3;
export type IntelLevel = 0 | 1 | 2 | 3 | 4;
export type DrillPolicy = "front" | "middle" | "back" | "formation" | "joint";

export interface Clock {
  year: number;
  season: Season;
  /** 0~11 */
  week: number;
}

/** 데이터 명세 9.4 장군. 2단계의 「능력 하나」 형식에서 바뀌었다(saveVersion 2). */
export interface GeneralState {
  id: string;
  name: string;
  age: number;
  stats: StatBlock;
  /** 통솔 */
  lead: number;
  /** 교섭 */
  neg: number;
  naturalRow: Row;
  /** 투항·망명 장군과 왕자만. 통솔 훈련과 승전으로 오르고(T54), 낮으면 태업한다(T143, Q-098). */
  loyalty?: number;
  origin: "retainer" | "surrendered" | "awakened" | "family" | "exile" | "prince";
  /** 가문의 자식만(T148, 세이브 28). 이름으로 알 수 없던 옛 세이브의 자식에게는 없다. */
  sex?: "f" | "m";
  /** 왕자만(T143): 출신 왕국. */
  homeland?: string;
  /** 혈통 특성. 왕자(T143)와 가문의 자식(T146)에게만 있다. */
  traits?: TraitId[];
  /** 깨어난 혈통 특성(T146). 병사의 각성(origin "awakened")과 다르다. */
  bloodTrait?: TraitId;
  /** 왕자만(T143): 볼모로 왔는가. */
  hostage?: true;
  /** 0이면 적응 끝. */
  adaptWeeksLeft: number;
  retired: boolean;
  /** 초상 id(portraits.json). 한 번 붙으면 바뀌지 않는다. 기획서 24.3절. */
  portraitId?: string;
  /** 가문 출신만. 세이브 14까지 성년이 된 장군은 없다(T68). */
  upbringing?: Upbringing;
}

export interface UnitState {
  id: string;
  name: string;
  troop: TroopId;
  stats: StatBlock;
  /** 창설 능력. 상한 = foundStat + capOverFound */
  foundStat: number;
  cohesion: number;
  /** 훈련으로 오른 적성 단계. 2단계는 비워 둔다. */
  aptitudeBonus: Partial<Record<CellId, number>>;
  drill: DrillPolicy | null;
  generalId?: string;
  /** 용병 계약(5단계 T54). 있으면 용병 부대다: 연대가 오르지 않고 팔 수 없다. */
  mercenary?: MercenaryContract;
  /**
   * 창설한 해. 사들인 부대는 우리 군에 든 해, 버전 22까지의 세이브는 버전을 올린 해다(T124, Q-068).
   * 왕국의 부대와 용병에는 없다.
   */
  since?: number;
  /** 얻은 전통. 얻은 차례다. 「첫 피」는 연대기의 첫 승리로만 있다. */
  traditions?: UnitTradition[];
  /** 왕국마다 진 전투에서 이탈한 때. 「피의 원한」이 되면 지운다. */
  routs?: Record<string, Clock[]>;
  /** 지닌 유물(T131). player.relics 가운데 하나이고, 한 유물은 한 부대에만 있다. */
  relic?: string;
}

/** 부대 전통 하나(T124, 기획서 7.3절). */
export interface UnitTradition {
  id: Exclude<TraditionId, "firstBlood">;
  at: Clock;
  /** 얻은 전투의 곳. 전투로 얻지 않은 것에는 없다. */
  place?: string;
  /** 「피의 원한」과 「설욕」의 왕국. */
  kingdomId?: string;
}

/** 용병 계약. 계약금은 고용 때 정해지고 연장해도 같다. */
export interface MercenaryContract {
  /** 매 계절 끝에 내는 계약금. */
  fee: number;
  /** 계약 기간(계절). 연장하면 이만큼 늘어난다. */
  seasons: number;
  /** 남은 계절. 계절 끝에 계약금을 내고 1 줄며, 0이 되면 돌아간다. */
  seasonsLeft: number;
  /** 보낸 왕국. */
  kingdomId: string;
}

export interface FormationState {
  cells: Partial<Record<CellId, string>>;
  reserves: string[];
}

export interface PlayerState {
  units: UnitState[];
  generals: GeneralState[];
  formation: FormationState;
  /** wall: 본거지 성벽 수치(3단계 T30, 기획서 20.1절). */
  facilities: {
    training: number;
    barracks: number;
    wall: number;
    /** 저택 등급(4단계 T45). 없으면 1. */
    manor?: number;
    /** 가정교사 시설 수(T45). 없으면 0. */
    tutors?: number;
  };
  /** 공방(T128). 짓기 전에는 없다. */
  workshop?: WorkshopState;
  /** 얻은 유물, 얻은 차례(T131). id는 용사 파티의 id다. 어느 부대의 relic도 아니면 창고에 있다. */
  relics?: string[];
}

/** 공방과 병종 장비(T128, 기획서 9.1절). */
export interface WorkshopState {
  /** 병종마다 벼린 단. 없으면 0. */
  gear: Partial<Record<TroopId, number>>;
  /** 지금 벼리는 병종. doneAt 계절 첫머리에 한 단 오른다. */
  forging?: { troop: TroopId; doneAt: Clock };
}

export interface KingdomState {
  id: string;
  units: UnitState[];
  generals: GeneralState[];
  /** 실제 편성. 플레이어에게는 IntelReport로만 보인다. */
  formation: FormationState;
  lastTactic: TacticId;
  supplyCutUntil?: Clock;
  /**
   * 야전에서 패주(이탈)해 충원을 기다리는 부대 id, 패주한 순서(5단계 T55, Q-012).
   * 계절 끝 왕국 처리에서 충원하고 지운다. 보급로가 끊긴 계절은 앞의 절반(올림)만 충원한다.
   */
  routed?: string[];
  /** 속국이었다가 반란으로 독립한 적이 있다. 다시 점령하면 멸망만(기획서 19.1절 4번, T33). */
  betrayed?: boolean;
  /** 왕족 명부(4단계 T38). 멸망하면 비운다. */
  royals: Royal[];
  /** 다음 왕족 id 번호. 떠난 왕족의 id를 다시 쓰지 않는다. */
  royalSeq: number;
}

/** 혈통 특성(데이터 명세 10.1, Q-024)과 내정 오라(기획서 15.4절). */
export type TraitId = "spear" | "fortress" | "arcana" | "riding";
export type AuraId = "finance" | "training" | "scouting" | "morale" | "craft" | "command";

/** 성년 공주의 신상(4단계 T38). 성년이 되는 순간 만든다. 그 전에는 나이만 있다. */
export interface RoyalProfile {
  name: string;
  /** 문화에서 하나, 개인 변이로 하나 더 붙을 수 있다. */
  traits: TraitId[];
  aura: AuraId;
  stats: StatBlock;
  lead: number;
  neg: number;
  /** 초상(공주 풀). 신상이 생길 때 붙고, 가문에 들어도 그대로 간다. 없으면 빈 틀. */
  portraitId?: string;
}

/** 성년 왕자의 신상(T143). 공주와 달리 오라가 없다. */
export type PrinceProfile = Omit<RoyalProfile, "aura">;

/** 왕족 명부의 한 사람(기획서 15.2절). 성년이 되면 공주는 profile, 왕자는 prince가 생긴다. */
export interface Royal {
  id: string;
  sex: "f" | "m";
  age: number;
  profile?: RoyalProfile;
  prince?: PrinceProfile;
}

/** 가문에 든 사람(4단계 T39~). 왕족 명부에서 빠져 여기로 온다. */
export interface FamilyMember {
  /** 왕족 명부의 id를 그대로 쓴다. */
  id: string;
  /** 출신 왕국. */
  kingdomId: string;
  age: number;
  profile: RoyalProfile;
  /** 친밀 0~100(기획서 15.4절). */
  affinity: number;
  joinedBy: "courtship" | "hostage";
  /** 원한(볼모, T40). 없으면 원한이 없다. */
  grudge?: boolean;
  /** 비틀린 긍지(T41): 원한이 친밀 80 이상에서 바뀐 특성. 효과는 이후 단계(기획서 15.1절). */
  twistedPride?: boolean;
  /** 혼인한 때(T42). 없으면 아직 혼인 전이다. */
  marriedAt?: Clock;
  /** 계절 방침(T41). 없으면 머무름. */
  policy?: FamilyPolicy;
  joinedAt: Clock;
}

/** 가문의 아이(4단계 T43, 기획서 16.2절). 성년 의식(T44) 전까지 여기 있다. */
export interface Child {
  /** `{어머니 id}-c{n}`. */
  id: string;
  /** 어머니(가문의 배우자) id. */
  motherId: string;
  name: string;
  sex: "f" | "m";
  age: number;
  bornAt: Clock;
  /** 혈통 특성. 0~1개. */
  traits: TraitId[];
  /** 태어날 때 깨어난 혈통 특성(T146). */
  bloodTrait?: TraitId;
  /** 시드: 성년 능력의 기준값. 화면에는 shownRange 범위로만 보인다. */
  seed: { stats: StatBlock; lead: number; neg: number };
  /** 개인 특성(Q-027): 긍정 / 불신. 없으면 없다. */
  personal?: "positive" | "distrust";
  /** 시드가 보이는 범위(±). */
  shownRange: number;
  /** 올해 교육 방침(T44). 없으면 방치. 바꾸기 전까지 해마다 이어진다. */
  eduPolicy?: EduPolicy;
  /** 교육을 받은 해(그해의 나이와 방침). */
  education?: { age: number; policy: EduPolicy }[];
  /** 12세에 정해진 자연 적성(T44). */
  aptitude?: Row | "flank";
}

/** 교육 방침(기획서 8.3절): 전열, 중열, 후열, 통솔, 교섭. */
export type EduPolicy = "front" | "middle" | "back" | "lead" | "neg";

/** 가문 출신 장군이 자란 기록(T68). 성년 의식 때 아이에게서 그대로 옮긴다. 시드는 옮기지 않는다. */
export interface Upbringing {
  bornAt: Clock;
  education?: Child["education"];
  aptitude?: Child["aptitude"];
  /** 성년 의식을 치른 때. */
  grownAt: Clock;
}

/** 한 사람의 계절 방침(기획서 15.4절, Q-026). 둘 다 꺼져 있으면 머무름이다. */
export interface FamilyPolicy {
  gift: boolean;
  event: boolean;
}

/** 진행 중인 구애(T39). 필요 계절과 예물은 착수할 때 정한다. */
export interface Courtship {
  kingdomId: string;
  royalId: string;
  /** 예물을 낸 계절 수. */
  progress: number;
  need: number;
  gift: number;
  /** 예물을 연속으로 못 낸 계절 수. */
  missed: number;
  /** 착수할 때 속국이었는가(시작 친밀 구간). */
  vassal: boolean;
  /** 왕자의 충성 교섭(T143). 없으면 공주에게 하는 구애다. */
  target?: "prince";
  startedAt: Clock;
}

/**
 * 던전은 고정 편성(dungeons.json)이라 상태에는 보상 시점만 둔다(기획서 14장: 보상은 계절당 한 번).
 * enteredAt은 시련 던전에서 마지막으로 싸운 때다(T147, 해마다 한 번).
 */
export interface DungeonState {
  id: string;
  lastRewardAt: Clock | null;
  enteredAt?: Clock;
}

/** 데이터 명세 8.5 리포트 투영. 등급보다 높은 정보는 절대 들어가지 않는다. */
export type Treasury = "poor" | "normal" | "rich";
export type Band = [number, number];

export interface ReportL0 {
  level: 0;
  /** 1~10. 등급 0만 ±1 오차가 들어 있다. */
  powerGauge: number;
}

export interface ReportL1 {
  level: 1;
  powerGauge: number;
  /** 왕국 전체 부대의 병종별 수. 등급 1은 ±1 오차, 2 이상은 정확하다. */
  troopCounts: Partial<Record<TroopId, number>>;
  treasury: Treasury;
}

/** 리포트의 성년 공주(T38). 등급 2~3은 존재와 나이만. */
export interface PrincessSighting {
  royalId: string;
  age: number;
}

/** 등급 4: 이름, 특성, 오라, 능력 구간. */
export interface PrincessDetail extends PrincessSighting {
  name: string;
  traits: TraitId[];
  aura: AuraId;
  abilityBand: Band;
  /** 초상(이름이 보이는 등급 4부터). */
  portraitId?: string;
}

/** 리포트의 성년 왕자(T144). 보이는 것은 공주와 같고 오라가 없다. */
export type PrinceSighting = PrincessSighting;
export type PrinceDetail = Omit<PrincessDetail, "aura">;

export interface ReportL2 extends Omit<ReportL1, "level"> {
  level: 2;
  /** origin은 연합군(T115)의 리포트에만 있다: 그 부대의 나라. */
  units: { name: string; troop: TroopId; cohesionBand: Band; origin?: string }[];
  generals: { name: string; abilityBand: Band; portraitId?: string }[];
  usualTactic: TacticId;
  /** 성년 공주(T38). */
  adultPrincesses: PrincessSighting[];
  /** 성년 왕자(T144). 그 전에 찍은 리포트에는 없다. */
  adultPrinces?: PrinceSighting[];
  /** 성년 전 왕족마다 성년까지 남은 해. 오름차순. 예상 성년 해 = 찍은 해 + 이 값. */
  minorRoyals: number[];
}

export interface ReportL3 extends Omit<ReportL2, "level"> {
  level: 3;
  cells: Partial<
    Record<CellId, { troop: TroopId; hasGeneral: boolean; unitName: string; origin?: string }>
  >;
  reserveCount: number;
}

export interface ReportL4 extends Omit<ReportL3, "level" | "adultPrincesses" | "adultPrinces"> {
  level: 4;
  adultPrincesses: PrincessDetail[];
  adultPrinces?: PrinceDetail[];
  exact: { units: UnitState[]; generals: GeneralState[] };
}

export type ReportView = ReportL0 | ReportL1 | ReportL2 | ReportL3 | ReportL4;

export interface IntelReport {
  kingdomId: string;
  level: IntelLevel;
  takenAt: Clock;
  takenLevel: IntelLevel;
  detected: boolean;
  snapshot: ReportView;
  /** 야전에서 본 부대만 담은 기록이다(T31 fieldSighting). 왕국 전체의 목록이 아니다. */
  sighting?: true;
}

export interface PendingScout {
  kingdomId: string;
  kind: "scout" | "force";
  arriveWeek: number;
  detected: boolean;
}

export interface NewsItem {
  id: string;
  when: Clock;
  kind: "transfer" | "trend" | "person" | "war" | "dungeon" | "forge";
  textKey: string;
  params: Record<string, string | number>;
  confirmed: boolean;
  /** 화면에 절대 보이지 않는다. 테스트와 디버그용. */
  wrong: boolean;
}

/**
 * 3단계 T31: 야전에서 이긴 뒤의 공성 준비. 기획서 4.3, 13.4.1절.
 * 야전에서 이탈한 부대는 양쪽 모두 공성에 나오지 못한다.
 */
export interface ExpeditionSiege {
  /** 야전 결과(이긴 경우만 공성이 붙는다). 배상받고 회군하면 원정 결과가 된다. */
  field: { won: true; reason: EndReason };
  /** 야전에서 이탈한 플레이어 부대. 원정에는 남아 함께 돌아온다. */
  playerOut: string[];
  /** 야전에서 이탈한 왕국 부대. */
  kingdomOut: string[];
}

export interface Expedition {
  targetKind: "kingdom" | "dungeon";
  targetId: string;
  units: string[];
  reserves: string[];
  /**
   * siege: 야전 승리 뒤. weeksLeftInPhase 1이면 「공성 / 배상받고 회군」을 고르고, 0이면 공성을 기다린다.
   * conquest: 공성 승리 뒤 점령 선택을 기다린다(T32).
   */
  phase: "gather" | "march" | "confirm" | "battle" | "siege" | "conquest" | "return" | "done";
  weeksLeftInPhase: number;
  path: string[];
  result?: { won: boolean; reason: EndReason };
  crossedSeason: boolean;
  /** 선포 뒤 흐른 주 수. 리포트 낡음(3주마다)에 쓴다(T19). */
  weeksOut: number;
  siege?: ExpeditionSiege;
  /** 이 원정에서 받은 야전 배상(T40). 배상 대신 볼모를 고르면 되돌리고 지운다. */
  reparation?: number;
  /**
   * 이 원정의 출전 편성(5단계 T52). 칸에는 출전 부대(units), reserves는 예비대와 같다.
   * 배치 화면과 공성 준비가 바꾸고, 전투는 이 편성으로 연다.
   */
  formation: FormationState;
  /** 본거지 출전 편성 그대로 나간 원정. 돌아오면 이 원정의 편성이 본거지 출전 편성이 된다. */
  home: boolean;
}

/** 공물 수입·지출 한 줄. 수입은 양수, 지출은 음수. */
export type LedgerKind =
  | "income.home"
  | "upkeep.units"
  | "upkeep.salary"
  | "upkeep.facilities"
  | "upkeep.family"
  | "intel.scout"
  | "intel.force"
  | "intel.confirm"
  | "expedition.upkeep"
  | "reward.kingdom"
  | "reward.dungeon"
  | "reward.vanguard"
  | "reward.heroes"
  | `bonus.${BonusKind}`
  | "build.facility"
  | "found.unit"
  | "forge.gear"
  | "income.territory"
  | "conquest.loot"
  | "courtship.gift"
  | "alliance.gift"
  | "family.gift"
  | "family.festival"
  | "family.event"
  | "market.buy"
  | "market.sell"
  | "market.exile"
  | "upkeep.mercenary";

/** 덤의 종류(T153, bonus.ts). spoils 이긴 전투의 보상에 얹는 것, relief 공물이 모자랄 때의 지원금. */
export type BonusKind = "spoils" | "relief";

export interface LedgerEntry {
  when: Clock;
  kind: LedgerKind;
  amount: number;
}

/** 데이터 명세 9.4. 3단계 범위는 악마까지, 5단계(T52)에 상급 악마. */
export type RankId = "ember" | "fiend" | "demon" | "archdemon" | "greatDemon" | "overlord";

/** 군주 출신 혈족(4단계 T37, 기획서 5.1절). */
export type LineageId = "ember" | "ironhorn" | "shadow" | "windmane";

export interface LordState {
  level: number;
  xp: number;
  rank: RankId;
  threat: number;
  /** 올해 속국 불만의 평균이 낮았던 계절 수(T112). 봄에 지운다. 없으면 0이다. */
  calmSeasons?: number;
  /** 출신 혈족(T37). 군주 능력과 혈통 특성은 출신과 등급에서 계산한다(lineage.ts). */
  lineage: LineageId;
  /** 그림자 혈족의 「첫 정찰 비용 없음」이 남아 있는가(T37). */
  freeScout: boolean;
  /** 군주의 얼굴(T84). 혈족의 군주 초상 가운데 하나. 화면에만 쓰고 규칙은 읽지 않는다. */
  portraitId: string;
  /** 마지막에 고른 권능의 장전(T121). 없으면 먼저 열린 순서로 채운다. */
  powers?: PowerId[];
  /** 용사에게 져서 권능이 봉인된 때의 끝(T121). 지난 때면 봉인이 풀린 것이다. */
  powersSealedUntil?: Clock;
}

export type ConstructionKind = "training" | "barracks" | "wall" | "manor" | "tutor" | "workshop";

export interface ConstructionState {
  kind: ConstructionKind;
  doneAt: Clock;
}

/** 괴뢰 왕조의 왕(T149). 다시 장군이 되지 않으므로 이름과 얼굴만 남긴다. */
export interface PuppetKing {
  id: string;
  name: string;
  portraitId?: string;
}

/** 데이터 명세 9.4 점령 상태. 왕국 id로 찾는다. 없으면 독립국이다. */
export interface TerritoryState {
  kingdomId: string;
  status: "ruined" | "vassal";
  since: Clock;
  /** 속국만 */
  unrest?: number;
  /** 속국만, 3단계는 0.5 고정 */
  tax?: number;
  /** 플레이어 부대 id */
  garrison: string[];
  /** 반란으로 독립했던 적이 있음 → 다시 점령하면 멸망만 */
  betrayed?: boolean;
  /** 괴뢰 왕조의 왕(T149). 우리가 보낸 사람이다. 있으면 괴뢰 왕조고 status는 vassal이다. */
  king?: PuppetKing;
  /** 잔당이 일어났을 때 */
  remnantDungeonId?: string;
}

/**
 * 이적 시장 매물(5단계 T53, 기획서 12장). 출처 왕국과 문화가 붙는다.
 * unit은 매물 부대 그대로다(사면 새 id를 받고, 장군은 따라오지 않는다).
 */
export interface MarketListing {
  id: string;
  kingdomId: string;
  culture: CultureId;
  /** generated: 계절마다 새로 만든 매물. disbanded: 멸망으로 해산된 군대. sold: 왕국이 판 부대(T56). */
  source: "generated" | "disbanded" | "sold";
  unit: UnitState;
  /** 용병 매물(T54): 사지 않고 이 기간으로 고용한다. */
  contract?: { seasons: number };
  /** 평의회 특전 희귀 매물(T58): 등급 상한을 넘어도 살 수 있고, 왕국은 사지 않는다. */
  rare?: boolean;
}

/** 망명 장군 매물(T54). */
export interface ExileListing {
  id: string;
  kingdomId: string;
  culture: CultureId;
  general: GeneralState;
}

export interface MarketState {
  /** 이번 계절 매물. 계절이 바뀌면 다시 뽑는다. */
  listings: MarketListing[];
  /** 멸망으로 해산되어 아직 매물로 나오지 않은 부대. 계절마다 매물 자리에 먼저 나온다. */
  disbanded: MarketListing[];
  /** 이번 계절 망명 장군 매물(T54). 매물 수 안에서 드물게 하나. */
  exiles: ExileListing[];
}

/** 참모 자리(5단계 T57). 교관, 집사, 첩보관, 총독. 기획서 4.2절. */
export type StaffRole = "drill" | "steward" | "spy" | "governor";

/** 참모 예외 보고 한 줄(계절 끝에 모은다). */
export interface StaffReportItem {
  role: StaffRole;
  kind:
    | "cohesionDrop"
    | "affinityDrop"
    | "marriageable"
    | "birth"
    | "comingOfAge"
    | "detected"
    | "bigTransfer"
    | "unrest";
  params: Record<string, string | number>;
}

export interface StaffState {
  /** 자리 → 앉은 은퇴 장군 id. 없으면 빈 자리. */
  seats: Partial<Record<StaffRole, string>>;
  /** 자리 → 위임을 켰는가. */
  delegate: Partial<Record<StaffRole, boolean>>;
  /** 지난 계절 끝의 예외 보고. */
  report: StaffReportItem[];
}

/** 평의회가 기억하는 그때의 값(과제 판정의 기준). */
export interface CouncilBase {
  /** 영지 수. */
  territories?: number;
  /** 속국 id. */
  vassals?: string[];
  /** 가문 출신 장군 id. */
  familyGenerals?: string[];
}

/** 평의회(5단계 T58). 기획서 5.3절. 계절 과제와 신임은 T73에서 없앴다. */
export interface CouncilState {
  /** 올해 제시된 연간 과제(봄에 뽑는다). */
  offer: AnnualTaskId[];
  /** 고른 연간 과제와 그 기준값. failed: 한 해 동안 지켜야 하는 과제를 이미 놓쳤다. */
  annual: { id: AnnualTaskId; base: CouncilBase; failed?: boolean }[];
  /** 받은 특전(쓰면 사라진다). */
  perks: CouncilPerk[];
  /** 올해의 전투 표시(과제 판정용). */
  marks: { mark: CouncilMark; when: Clock }[];
  /** 지난 계절 끝에 판정한 과제와 결과(화면용). */
  last: { id: AnnualTaskId; done: boolean }[];
}

export type CouncilPerk = "blueprint" | "rareListing" | "extraPower";
export type CouncilMark = "middleWin";

/** 연대기에 남는 사건(T70). 던전 반복, 정찰, 공물, 소문은 남기지 않는다. */
export type ChronicleKind =
  | "reclaimed"
  | "fieldWon"
  | "fieldLost"
  | "siegeWon"
  | "siegeLost"
  | "ruined"
  | "vassal"
  | "puppet"
  | "rebellionWon"
  | "rebellionLost"
  | "independence"
  | "coalitionWon"
  | "coalitionLost"
  | "heroesWon"
  | "heroesLost"
  | "landLost"
  | "landRegained"
  | "married"
  | "allied"
  | "allianceBroken"
  | "born"
  | "grown"
  | "retired"
  | "tradition"
  | "relic"
  | "firstWin"
  | "unitSold"
  | "unitLeft"
  | "finale";

export interface ChronicleEvent {
  id: string;
  when: Clock;
  kind: ChronicleKind;
  /** 왕국이나 던전 id. */
  place?: string;
  /** kind가 tradition일 때만. */
  tradition?: UnitTradition["id"];
  /** kind가 relic일 때만. */
  relic?: string;
  /** 연대기 번호(ChronicleName.no). 전투는 출전 부대와 그 지휘관, 출생은 아이와 어머니 차례다. */
  units?: number[];
  people?: number[];
}

/** 사건에 나온 부대와 사람. 떠난 뒤에도 이름을 남긴다. id는 다시 쓰일 수 있어 no로 구분한다. */
export interface ChronicleName {
  no: number;
  kind: "unit" | "person";
  id: string;
  name: string;
  gone?: true;
  /** 부대만. 우리 군에서 첫 승리를 이미 거뒀다(옛 세이브의 부대는 알 수 없어 참). */
  firstWinDone?: true;
}

export interface ChronicleTenure {
  unit: number;
  general: number;
  /** 없으면 기록을 시작하기 전부터다. */
  from?: Clock;
  /** 없으면 지금도 지휘한다. */
  to?: Clock;
  end?: "fell" | "retired" | "moved" | "unitGone";
}

export interface ChronicleState {
  /** 옛 세이브를 이어 온 판만: 기록을 시작한 때. */
  since?: Clock;
  events: ChronicleEvent[];
  names: ChronicleName[];
  tenures: ChronicleTenure[];
}

/** 외교 혼인으로 맺은 동맹(T148). */
export interface AllianceState {
  kingdomId: string;
  /** 우리가 보낸 사람. 장군 명부에서 빠진 모습 그대로이고 나이만 먹는다. */
  person: GeneralState;
  /** 그 나라의 짝. 왕족 명부에서 빠진다. */
  spouse: { id: string; name: string };
  since: Clock;
}

export interface GameState {
  saveVersion: 30;
  seed: number;
  rngState: number[];
  clock: Clock;
  decisionsLeft: number;
  tribute: number;
  player: PlayerState;
  kingdoms: Record<string, KingdomState>;
  dungeons: Record<string, DungeonState>;
  intel: Record<string, IntelReport>;
  /** 왕국마다 바로 앞에 찍은 리포트 한 장(T64). 새로 찍을 때만 밀려 들어온다. */
  prevIntel: Record<string, IntelReport>;
  pendingScouts: PendingScout[];
  news: NewsItem[];
  /**
   * 원정 목록(5단계 T52 「2개 전선」), 선포 순서. 끝나지 않은 원정은 등급의 동시 전쟁 수까지(던전 원정 포함).
   * 끝난(done) 원정은 그 계절 동안 결과를 보여 주고 계절 끝이나 다음 선포에서 지운다.
   */
  expeditions: Expedition[];
  /** 이적 시장(5단계 T53). */
  market: MarketState;
  /** 참모와 위임(5단계 T57). */
  staff: StaffState;
  /** 마계 평의회(5단계 T58). */
  council: CouncilState;
  battleHistory: {
    kingdomId: string;
    tactic: TacticId;
    won: boolean;
    when: Clock;
    /** 플레이어 배치 모양(칸 → 병종). 왕국이 소문으로 알고 편성을 고른다(Q-037). 옛 저장에는 없다. */
    shape?: Partial<Record<CellId, TroopId>>;
  }[];
  log: LedgerEntry[];
  /** 연대기(T70). 지우지 않는다. */
  chronicle: ChronicleState;
  /** 이번 계절에 원정으로 나가 있던 주 수(부대 id → 주). 훈련에서 뺀다. 계절이 바뀌면 비운다(T15). */
  awayWeeks: Record<string, number>;
  lord: LordState;
  construction: ConstructionState | null;
  territories: Record<string, TerritoryState>;
  /**
   * 반란이 나 주둔 전투를 기다리는 속국(3단계 T33, 기획서 19.1절). 계절 끝에 생기고,
   * 다 치르기 전에는 큰 결정·원정·계절 끝내기를 하지 않는다. formation은 플레이어가 고른 주둔 배치.
   */
  rebellions: RebellionState[];
  /** 가문(4단계 T39~). */
  family: FamilyMember[];
  /** 진행 중인 구애. 동시에 1건(T39). */
  courtship: Courtship | null;
  /**
   * 본거지 탈환전(T49)을 기다린다. 새 게임에만 있고 이기면 지운다. 없으면 탈환이 끝났거나
   * 탈환 프롤로그 전에 시작한 판이다(탈환 공주를 주지 않는다). attempts는 진 횟수.
   */
  prologue?: { attempts: number };
  /** 이웃 왕국의 선발대(T75)가 변경에 와 있다. 첫해 여름에만 있고, 이기거나 계절이 끝나면 지운다. */
  vanguard?: { attempts: number };
  /** 가문의 아이(T43). 없으면 없다. */
  children?: Child[];
  /** 가문 축제(T41). 켜 두면 계절 끝마다 연다. 없으면 꺼짐. */
  festival?: boolean;
  /** 군주가 연속으로 원정에 나가 있던 계절 수(T41 방치). 없으면 0. */
  awaySeasons?: number;
  /**
   * 이번 계절 부부의 시간(2026-12-07 개정, 세이브 13). 쓴 배우자와, 아이가 생겼으면 그 아이 id.
   * 계절이 넘어가면 지운다. 없으면 이번 계절에 쓰지 않았다.
   */
  coupleTime?: { memberId: string; childId?: string }[];
  /** 진행 안내(캠페인 도입 4절). 없으면 아무것도 보지 않았고 켜져 있다. */
  guide?: GuideState;
  /** 연합군(T114). 결성된 동안만 있다. */
  coalition?: CoalitionState;
  /** 연합군에 빼앗긴 멸망 영지 → 쥐고 있는 나라(T114). 그 나라를 점령하면 되찾는다. 없으면 없다. */
  occupied?: Record<string, string>;
  /** 외교 혼인으로 맺은 동맹(T148). 한 번에 하나다. 없으면 없다. */
  alliance?: AllianceState;
  /** 마지막으로 동맹을 깬 나라와 때(T148). 한동안 다른 나라가 외교 혼인을 꺼린다. */
  allianceBroken?: { kingdomId: string; at: Clock };
  /** 동맹을 깨 볼모로 잡힌 우리 사람(T148). 그 나라를 점령하면 돌아온다. 없으면 없다. */
  captives?: {
    kingdomId: string;
    person: GeneralState;
    /** 왕좌를 요구하는 사람(T149). */ claim?: true;
  }[];
  /** 용사 원정(T117). 떠난 봄부터 방어전이 끝날 때까지만 있다. */
  heroRaid?: HeroRaidState;
  /** 전투에서 쓰러져 다시 오지 않는 용사의 id(T117). 용사에 대해 남기는 것은 이것뿐이다. 없으면 없다. */
  fallenHeroes?: string[];
  /** 올해 받은 덤(T153). spoils는 덤을 얹은 보상을 받은 때다. 없으면 받은 적이 없다. */
  bonuses?: { kind: BonusKind; at: Clock }[];
  /** 엔딩(T108). 마지막 왕국을 점령했을 때 한 번만 정한다. 그 전에는 없다. */
  ending?: EndingState;
}

/**
 * 연합군(T114, 기획서 21.1절). 봄에 선전포고(declared), 가을이 끝나면 도착(invading), 그해의 싸움이 끝나면 fought.
 */
export interface CoalitionState {
  /** 가맹국. 노리는 영지에 가까운 나라부터. */
  members: string[];
  /** 노리는 영지의 왕국 id. */
  target: string;
  phase: "declared" | "invading" | "fought";
  /** 올해 선전포고한 때. */
  declaredAt: Clock;
  tactic: TacticId;
  /** 방어전에서 한 번이라도 졌다. 그 뒤 해마다 봄에 깨질 수 있다. */
  beaten?: true;
  /** 플레이어가 고른 방어 배치. 없으면 기본 배치. */
  formation?: FormationState;
  /** 연합군을 정찰한 리포트와 그 앞의 것(T115). kingdomId는 COALITION_ID다. 다시 선전포고하면 사라진다. */
  report?: IntelReport;
  prevReport?: IntelReport;
}

/**
 * 용사 원정(T117, 기획서 21.2절). 봄에 떠나고(hidden), 소식이 들리면 declared, 여름이 끝나면 invading.
 * hidden은 플레이어가 아직 모르는 것이다. 화면은 읽지 않는다.
 */
export interface HeroRaidState {
  party: string;
  phase: "hidden" | "declared" | "invading";
  /** 온 용사와 서는 칸. */
  cells: Partial<Record<CellId, string>>;
  /** 플레이어가 고른 방어 배치. 없으면 기본 배치. */
  formation?: FormationState;
  /** 용사를 정찰한 리포트(T118). kingdomId는 HEROES_ID다. 원정이 끝나면 사라진다. */
  report?: IntelReport;
}

/** 엔딩 세 갈래(기획서 21장): 폐허의 마왕, 혈통의 마왕, 두 왕좌. */
export type EndingKind = "ruins" | "bloodline" | "twoThrones";

export interface EndingState {
  kind: EndingKind;
  when: Clock;
  /** 마지막 왕국. */
  kingdomId: string;
  /** 그때의 멸망과 속국 수. */
  ruined: number;
  vassal: number;
}

/** 본 안내 id와 끄기. 게임 규칙에는 쓰지 않는다. */
export interface GuideState {
  seen: string[];
  off: boolean;
}

export interface RebellionState {
  kingdomId: string;
  formation: FormationState | null;
}
