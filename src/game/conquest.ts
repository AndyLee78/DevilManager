import { claimant, freeCaptives } from "./alliance";
import { chronicle } from "./chronicle";
import type { Content } from "@content/schema";
import { createRng, type Rng } from "@engine/rng";
import { conquestExpedition, expeditionTag, pathWeeks, startReturn } from "./expedition";
import { seasonSettleTotal } from "./forecast";
import { activeGenerals } from "./generals";
import { interruptCourtship } from "./courtship";
import { projectReport } from "./intel";
import { addNews } from "./news";
import { gainXp } from "./levels";
import { settleEnding } from "./ending";
import { disbandToMarket } from "./market";
import { leaveCoalition, regainLands } from "./coalition";
import { settleRuinedPrinces } from "./princes";
import { fail, ok, type Result } from "./result";
import { taxRates } from "./territory";
import { addThreat } from "./threat";
import type { GameState, GeneralState } from "./types";

/**
 * 점령 처리(3단계 T32). 기획서 18.1절의 순서 그대로다.
 *
 *   1 선택 → 2 위협도 → 3 왕국군 → 4 장군 → 5 왕족(4단계) → 6 영지 → 7 속국 초기값
 *
 * 공성에서 이긴 그 주(원정 phase "conquest")에만 부른다. 끝나면 점령 경험을 받고 회군을 시작한다.
 */

/** 괴뢰 왕조(T149)는 왕이 우리 사람인 속국이다. */
export type ConquestChoice = "ruin" | "vassal" | "puppet";

/** 왕국 장군의 운명(멸망). 망명은 5단계 이적 시장의 몫이라 지금은 명부에서 빠지기만 한다. */
export type GeneralFate = "surrender" | "exile" | "vanish";

/** 18.1절의 단계 이름. 순서 테스트가 이 배열을 본다. */
export const CONQUEST_STEPS = [
  "choice",
  "threat",
  "army",
  "generals",
  "royals",
  "territory",
  "vassalInit",
] as const;
export type ConquestStep = (typeof CONQUEST_STEPS)[number];

/**
 * 고를 수 있는 점령 방식. 한 번 배신한 왕조(betrayed)는 멸망만(기획서 19.1절 4번).
 * 괴뢰 왕조는 왕좌를 요구하는 우리 사람이 있을 때만(T149, 17.3절).
 */
export function conquestChoices(state: GameState, kingdomId: string): ConquestChoice[] {
  const betrayed =
    state.kingdoms[kingdomId]?.betrayed === true || state.territories[kingdomId]?.betrayed === true;
  if (betrayed) return ["ruin"];
  return claimant(state, kingdomId) === undefined
    ? ["ruin", "vassal"]
    : ["ruin", "vassal", "puppet"];
}

/** 멸망 때 왕국 장군 한 명의 운명. u는 [0, 1)의 수. */
export function generalFate(u: number, content: Content): GeneralFate {
  const f = content.campaign.conquest.generalFate;
  if (u < f.surrender) return "surrender";
  if (u < f.surrender + f.exile) return "exile";
  return "vanish";
}

/** 점령 선택 화면용: 그 선택으로 바뀌는 위협도와 영지 계절 수입. */
export function conquestPreview(
  kingdomId: string,
  choice: ConquestChoice,
  content: Content,
): { threat: number; floor: number; seasonIncome: number; loot: number } {
  const c = content.campaign.conquest;
  const production = content.kingdoms.find((d) => d.id === kingdomId)?.production ?? 0;
  return {
    threat: c.threat[choice],
    floor: content.campaign.threat.floor[choice],
    seasonIncome:
      choice === "ruin"
        ? production
        : production * (choice === "puppet" ? c.puppet.tax : c.vassalTax),
    loot: choice === "ruin" ? production * c.ruinLootSeasons : 0,
  };
}

/**
 * 점령 선택 화면의 「계절 순수입 예상」: 그 선택을 한 뒤 계절 끝 정산의 합. 복사본에 실제 conquer를 돌려 계산하므로
 * 투항 장군의 봉급까지 실제 정산과 같다(Q-022). 고를 수 없는 선택이면 undefined.
 */
export function conquestNetIncome(
  state: GameState,
  choice: ConquestChoice,
  content: Content,
): number | undefined {
  const r = conquer(state, choice, content);
  return r.ok ? seasonSettleTotal(r.state, content) : undefined;
}

/** 한 단계를 처리한다. state를 직접 바꾼다. */
function runStep(
  step: ConquestStep,
  state: GameState,
  kingdomId: string,
  choice: ConquestChoice,
  content: Content,
  rng: Rng,
): void {
  const c = content.campaign.conquest;
  const kingdom = state.kingdoms[kingdomId]!;
  const def = content.kingdoms.find((d) => d.id === kingdomId)!;
  switch (step) {
    case "choice":
      // 선택은 conquer가 받기 전에 검사했다.
      return;
    case "threat":
      addThreat(state, c.threat[choice], content);
      return;
    case "army":
      if (choice === "ruin") {
        // 모든 부대 해산. 해산된 부대는 이적 시장에 나온다(T53). 장비 노획으로 생산 1계절분의 공물을 한 번 받는다.
        disbandToMarket(state, kingdomId, kingdom.units, content);
        kingdom.units = [];
        kingdom.formation = { cells: {}, reserves: [] };
        const loot = def.production * c.ruinLootSeasons;
        if (loot !== 0) {
          state.log.push({ when: { ...state.clock }, kind: "conquest.loot", amount: loot });
          state.tribute += loot;
        }
      }
      // 속국: 부대는 왕조 군대로 남는다.
      return;
    case "generals":
      if (choice === "ruin") {
        for (const g of activeGenerals(kingdom.generals)) {
          if (generalFate(rng.next(), content) === "surrender") {
            state.player.generals.push(surrendered(g, content));
          }
        }
        kingdom.generals = [];
      }
      return;
    case "royals":
      // 멸망: 앞으로 출생하지 않고, 가문에 없는 왕족은 명부에서 빠진다(기획서 18장, T38).
      // 가문에 든 왕족은 이미 명부에 없다(T39~). 속국은 명부가 그대로 이어진다.
      if (choice === "ruin") {
        // 그 왕국과의 구애도 끝난다(기획서 18장, T39).
        addNews(state, interruptCourtship(state, kingdomId), state.clock);
        // 남은 성년 왕자는 충성 맹세, 망명, 소멸로 정리한다(T143).
        const fates = settleRuinedPrinces(state, kingdomId, content, rng.fork("princes"));
        addNews(state, fates, state.clock);
        kingdom.royals = [];
      }
      return;
    case "territory":
      state.territories[kingdomId] = {
        kingdomId,
        status: choice === "ruin" ? "ruined" : "vassal",
        since: { ...state.clock },
        garrison: [],
        ...(kingdom.betrayed === true || state.territories[kingdomId]?.betrayed === true
          ? { betrayed: true }
          : {}),
      };
      if (choice === "puppet") {
        const { id, name, portraitId } = claimant(state, kingdomId)!;
        state.territories[kingdomId].king = {
          id,
          name,
          ...(portraitId === undefined ? {} : { portraitId }),
        };
      }
      if (choice === "ruin") {
        // 영지가 되므로 내부 등급 4로 고정한다(기획서 18장 표 「정보」).
        // 내 영지는 늘 보이므로 지난 리포트와 견줄 것이 없다(T64).
        delete state.prevIntel[kingdomId];
        state.intel[kingdomId] = {
          kingdomId,
          level: 4,
          takenAt: { ...state.clock },
          takenLevel: 4,
          detected: false,
          snapshot: projectReport(kingdom, 4, content, rng),
        };
      }
      return;
    case "vassalInit":
      if (choice !== "ruin") {
        const t = state.territories[kingdomId]!;
        t.unrest = c.vassalStartUnrest;
        t.tax = taxRates(t, content).base;
      }
      return;
  }
}

/** 투항한 장군: 충성 40으로 플레이어 장군이 된다. 초상과 id는 그대로다. */
function surrendered(g: GeneralState, content: Content): GeneralState {
  return {
    ...structuredClone(g),
    origin: "surrendered",
    loyalty: content.campaign.conquest.surrenderLoyalty,
    adaptWeeksLeft: 0,
  };
}

/**
 * 공성에서 이긴 왕국을 멸망 또는 속국으로 만든다. 장군 운명은 게임 rng에서 갈라 쓴다
 * (`conquest:{year}.{season}.{week}`). 게임 rng는 그대로다.
 */
export function conquer(
  state: GameState,
  choice: ConquestChoice,
  content: Content,
  /** 테스트용: 단계마다 그 단계를 마친 상태를 본다. */
  observe?: (step: ConquestStep, state: Readonly<GameState>) => void,
): Result<GameState> {
  const exp0 = conquestExpedition(state);
  if (exp0 === undefined) return fail("noConquest");
  const kingdomId = exp0.targetId;
  if (!conquestChoices(state, kingdomId).includes(choice)) {
    return fail(choice === "puppet" ? "noClaimant" : "betrayedRuinOnly");
  }
  const tag = expeditionTag(state, exp0);

  const next = structuredClone(state);
  const c = next.clock;
  const rng = createRng(next.rngState).fork(`conquest:${c.year}.${c.season}.${c.week}${tag}`);
  for (const step of CONQUEST_STEPS) {
    runStep(step, next, kingdomId, choice, content, rng);
    observe?.(step, next);
  }

  if (choice === "puppet") {
    const { name } = next.territories[kingdomId]!.king!;
    chronicle(next, "puppet", { place: kingdomId, people: [claimant(next, kingdomId)!] });
    addNews(
      next,
      [
        {
          id: `news-${c.year}-${c.season}-${c.week}-puppet-${kingdomId}`,
          when: { ...c },
          kind: "person",
          textKey: "news.person.puppetKing",
          params: { kingdom: kingdomId, name },
          confirmed: true,
          wrong: false,
        },
      ],
      c,
    );
  } else {
    chronicle(next, choice === "ruin" ? "ruined" : "vassal", { place: kingdomId });
  }
  // 연합에서 빠지고, 그 나라가 쥐고 있던 옛 영지를 되찾는다(T114). 엔딩 판정이 되찾은 땅까지 센다.
  leaveCoalition(next, kingdomId, content);
  regainLands(next, kingdomId);
  // 그 나라에 볼모로 잡힌 우리 사람이 돌아온다(T148).
  freeCaptives(next, kingdomId);
  settleEnding(next, kingdomId, content);
  const def = content.kingdoms.find((d) => d.id === kingdomId)!;
  gainXp(next, content.campaign.xp.conquest[def.size]);
  const exp = conquestExpedition(next)!;
  startReturn(exp, pathWeeks(exp.path, content));
  return ok(next);
}
