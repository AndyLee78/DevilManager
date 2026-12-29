import type { Content } from "@content/schema";
import { breakAlliance, breakBlock, allianceBlock, canClaim, envoys, matches } from "./alliance";
import { assignGeneral } from "./barracks";
import { bloodCandidates } from "./bloodline";
import { courtshipBlock } from "./courtship";
import { activeGenerals, canLead } from "./generals";
import { homeBattleError } from "./homeBattle";
import { canSiege, kingdomSizeOpen } from "./levels";
import { lineageDef } from "./lineage";
import { adultPrincesOf } from "./princes";
import type { Result } from "./result";
import { applyDecision } from "./season";
import { bordersUs } from "./territory";
import { trialLock } from "./trial";
import type { GameState, GeneralState } from "./types";

/**
 * 왕자와 동맹의 자동 방침(T150 측정). 게임 명령만 부르고 규칙은 바꾸지 않는다. 고르지 않으면 아무것도 하지 않는다.
 *
 * - keep: 왕자를 곁에 둔다. 외교 혼인을 하지 않는다.
 * - ally: 한 사람을 보내 동맹을 맺고 깨지 않는다.
 * - puppet: 보낸 사람이 햇수를 채우고 그 나라를 칠 만하면 왕좌를 요구하며 깨고, 점령하면 왕으로 세운다.
 * 셋 다 왕자를 HOLD명까지 설득한다. 군주와 혈통이 같은 왕자를 먼저 고르고, 통솔이 가장 낮은 장군 대신 앞세우며,
 * 혈통 각성이 열리면 해마다 시련 던전에 들어간다(혈통을 노리는 사람의 흉내).
 * 가문 방침처럼 왕족은 실제 명부에서 고르고, 정보가 모자라면 위력 정찰을 보낸다.
 */
export type AutoHouse = "keep" | "ally" | "puppet";
export const AUTO_HOUSES: readonly AutoHouse[] = ["keep", "ally", "puppet"];

/** 곁에 둘 왕자의 수. 측정 방침의 정의이고 게임 규칙 수치가 아니다. */
const HOLD = 2;

/** 그 나라를 지금 칠 만한가. 전쟁 방침이 정한다. */
export type Worth = (state: GameState, kingdomId: string) => boolean;

function orElse(r: Result<GameState>, fallback: GameState): GameState {
  return r.ok ? r.state : fallback;
}

function princes(state: GameState): GeneralState[] {
  return activeGenerals(state.player.generals).filter((g) => g.origin === "prince");
}

/** 군주의 출신과 같은 특성을 지녔는가. */
function kindred(state: GameState, traits: readonly string[] | undefined, content: Content) {
  return traits?.includes(lineageDef(state.lord.lineage, content).trait) === true;
}

/** 왕자와 충성 교섭을 한다. 공물이 spare보다 적으면 시작하지 않는다. 가문이 비었으면 구애가 먼저다(자리를 나눠 쓴다). */
function persuade(state: GameState, content: Content, spare: number): GameState {
  if (state.courtship !== null || state.decisionsLeft <= 0 || state.family.length === 0) {
    return state;
  }
  if (princes(state).length >= HOLD || state.tribute < spare) return state;
  const list = Object.keys(state.kingdoms)
    .sort()
    .flatMap((kingdomId) =>
      adultPrincesOf(state.kingdoms[kingdomId]!).map((p) => ({
        kingdomId,
        royalId: p.id,
        kin: Number(kindred(state, p.prince.traits, content)),
        lead: p.prince.lead,
      })),
    )
    .sort((a, b) => b.kin - a.kin || b.lead - a.lead || a.royalId.localeCompare(b.royalId));
  for (const { kingdomId, royalId } of list) {
    const block = courtshipBlock(state, kingdomId, royalId, content);
    if (block === undefined) {
      return orElse(
        applyDecision(state, { kind: "courtship", kingdomId, royalId }, content),
        state,
      );
    }
    if (block === "courtshipIntel") {
      if (state.pendingScouts.some((p) => p.kingdomId === kingdomId)) return state;
      return orElse(
        applyDecision(state, { kind: "scout", kingdomId, mode: "force" }, content),
        state,
      );
    }
  }
  return state;
}

/** 쉬는 왕자를 출전 부대에 세운다. 자리가 없으면 통솔이 가장 낮은 다른 장군과 바꾼다. */
function promote(state: GameState, content: Content): GameState {
  let next = state;
  const fielded = new Set(Object.values(state.player.formation.cells));
  for (const g of princes(state)) {
    if (!canLead(g, content) || next.player.units.some((u) => u.generalId === g.id)) continue;
    const byId = new Map(next.player.generals.map((x) => [x.id, x]));
    const units = next.player.units.filter((u) => fielded.has(u.id));
    const lead = (id: string | undefined) => (id === undefined ? -1 : (byId.get(id)?.lead ?? -1));
    const open = units
      .filter((u) => u.generalId === undefined || byId.get(u.generalId)?.origin !== "prince")
      .sort((a, b) => lead(a.generalId) - lead(b.generalId) || a.id.localeCompare(b.id));
    for (const u of open) {
      if (lead(u.generalId) >= g.lead && !kindred(next, g.traits, content)) break;
      const r = assignGeneral(next, u.id, g.id, content);
      if (!r.ok) continue;
      next = r.state;
      break;
    }
  }
  return next;
}

/** 강한 나라부터, 보낼 수 있는 사람 가운데 혈통이 다르고 통솔이 낮은 사람을 보낸다. */
function wed(state: GameState, content: Content): GameState {
  if (state.alliance !== undefined || state.decisionsLeft <= 0) return state;
  const size = (id: string) =>
    content.kingdoms.find((k) => k.id === id)?.size === "middle" ? 0 : 1;
  const ids = Object.keys(state.kingdoms).sort((a, b) => size(a) - size(b) || a.localeCompare(b));
  for (const kingdomId of ids) {
    const block = allianceBlock(state, kingdomId, content);
    if (block !== undefined && block !== "courtshipIntel") continue;
    const send = envoys(state, kingdomId, content)
      .filter((e) => e.block === undefined && matches(state, kingdomId, e.general).length > 0)
      .map((e) => e.general)
      .sort(
        (a, b) =>
          Number(kindred(state, a.traits, content)) - Number(kindred(state, b.traits, content)) ||
          a.lead - b.lead ||
          a.id.localeCompare(b.id),
      )[0];
    if (send === undefined) continue;
    if (block === "courtshipIntel") {
      if (state.pendingScouts.some((p) => p.kingdomId === kingdomId)) return state;
      return orElse(
        applyDecision(state, { kind: "scout", kingdomId, mode: "force" }, content),
        state,
      );
    }
    const royalId = matches(state, kingdomId, send)[0]!.id;
    return orElse(
      applyDecision(state, { kind: "alliance", kingdomId, generalId: send.id, royalId }, content),
      state,
    );
  }
  return state;
}

/** 왕좌를 요구할 수 있고 그 나라를 곧 칠 수 있으면 깬다. */
function claim(state: GameState, content: Content, worth: Worth): GameState {
  const id = state.alliance?.kingdomId;
  if (id === undefined || !canClaim(state, content)) return state;
  if (breakBlock(state, content) !== undefined || !canSiege(state, content)) return state;
  if (!bordersUs(state, id, content) || !kingdomSizeOpen(state, id, content)) return state;
  return worth(state, id) ? orElse(breakAlliance(state, content), state) : state;
}

/** 계절 첫머리, 가문 결정 앞에서 부른다. */
export function houseDecide(
  state: GameState,
  house: AutoHouse | undefined,
  content: Content,
  worth: Worth = () => true,
  spare = 0,
): GameState {
  if (house === undefined) return state;
  let next = state;
  if (house === "puppet") next = claim(next, content, worth);
  if (house !== "keep") next = wed(next, content);
  return promote(persuade(next, content, spare), content);
}

/** 올해 들어갈 시련 던전. 지금 편성에 깨어날 수 있는 장군이 있고 막히지 않았을 때만. */
export function bloodTrialTarget(state: GameState, content: Content): string | undefined {
  if (homeBattleError(state) !== undefined || state.decisionsLeft <= 0) return undefined;
  const ids = Object.values(state.player.formation.cells);
  if (bloodCandidates(state, ids, content).length === 0) return undefined;
  return content.dungeons.find(
    (d) => d.kind === "trial" && trialLock(state, d.id, content) === undefined,
  )?.id;
}
