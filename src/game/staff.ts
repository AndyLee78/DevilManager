import type { Content } from "@content/schema";
import type { StatId } from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { focusRow } from "./autoFamily";
import { eduSlots, inSchoolAge } from "./education";
import { awayOnExpedition } from "./expeditionRoster";
import { currentLevel, sendScout } from "./intel";
import { scoutLimit } from "./levels";
import { fail, ok, type Result } from "./result";
import { delegated, staffEfficiency } from "./staffCore";
import { isRuined, isTerritory } from "./territory";
import type { DrillPolicy, GameState, StaffReportItem, StaffRole, UnitState } from "./types";
import { unitAbility } from "./units";
import { garrisonOf } from "./vassal";

/**
 * 참모와 위임(5단계 T57). 기획서 4.2절, 6.2절. 데이터 명세 11.8절.
 * - 자리 넷(교관·집사·첩보관·총독)에 은퇴 장군을 앉히거나 비운다(미결 정리 4-4: 은퇴 장군만). 큰 결정을 쓰지 않는다.
 * - 위임을 켠 자리는 계절 첫머리(endSeason 끝)에 그 일을 방침대로 실행하고, 그 일의 결과에 효율을 곱한다.
 *   효율은 빈 자리 emptyEfficiency(70%), 앉으면 1 + (능력 − statBase) × perPoint(능력: 교관·총독 통솔, 집사·첩보관 교섭).
 * - 위임을 끈 자리는 플레이어가 직접 고른 방침이 그대로 쓰이고 효율은 1이다.
 */

export { delegated, delegationMult, staffEfficiency, staffMember } from "./staffCore";

export const STAFF_ROLES: readonly StaffRole[] = ["drill", "steward", "spy", "governor"];

/** 자리에 은퇴 장군을 앉힌다. generalId가 null이면 비운다. 다른 자리에 있던 사람이면 거부. */
export function appointStaff(
  state: GameState,
  role: StaffRole,
  generalId: string | null,
): Result<GameState> {
  if (!STAFF_ROLES.includes(role)) return fail("unknownStaffRole");
  const next = structuredClone(state);
  if (generalId === null) {
    delete next.staff.seats[role];
    return ok(next);
  }
  const g = state.player.generals.find((x) => x.id === generalId);
  if (g === undefined) return fail("unknownGeneral");
  if (!g.retired) return fail("staffNotRetired");
  const seatedAt = STAFF_ROLES.find((r) => r !== role && state.staff.seats[r] === generalId);
  if (seatedAt !== undefined) return fail("staffSeated");
  next.staff.seats[role] = generalId;
  return ok(next);
}

/** 위임을 켜거나 끈다. 큰 결정을 쓰지 않는다. */
export function setDelegate(state: GameState, role: StaffRole, on: boolean): Result<GameState> {
  if (!STAFF_ROLES.includes(role)) return fail("unknownStaffRole");
  const next = structuredClone(state);
  if (on) next.staff.delegate[role] = true;
  else delete next.staff.delegate[role];
  return ok(next);
}

// ── 위임 실행(계절 첫머리) ──────────────────────────────────────

/** 병종 주 능력과 가장 많이 겹치는 열 훈련. 같으면 전열, 중열, 후열 순(세월 넘기기와 같은 규칙). */
export function drillFor(unit: UnitState, content: Content): DrillPolicy {
  const mains = new Set(content.troops.find((t) => t.id === unit.troop)!.mainStats);
  const options: [DrillPolicy, readonly StatId[]][] = [
    ["front", ["hp", "def", "thr"]],
    ["middle", ["mind", "sup"]],
    ["back", ["atk", "crit"]],
  ];
  let best = options[0]!;
  for (const o of options) {
    if (o[1].filter((x) => mains.has(x)).length > best[1].filter((x) => mains.has(x)).length) {
      best = o;
    }
  }
  return best[0];
}

/**
 * 교관: 훈련 방침. 적응 중인 장군이 붙은 부대(장군 적응 훈련)를 먼저 합동 훈련에, 그다음 주둔·원정이 아닌 부대 중
 * 표시 능력이 낮은 부대부터 훈련 한도까지 병종에 맞는 열 훈련을 준다. 나머지는 방침을 거둔다.
 */
function runDrill(state: GameState, content: Content): void {
  const limit = state.player.facilities.training * content.campaign.growth.unitsPerFacility;
  const free = state.player.units.filter(
    (u) => garrisonOf(state, u.id) === undefined && !awayOnExpedition(state, u.id),
  );
  const adapting = (u: UnitState) =>
    u.generalId !== undefined &&
    (state.player.generals.find((g) => g.id === u.generalId)?.adaptWeeksLeft ?? 0) > 0;
  const order = [...free].sort(
    (a, b) =>
      Number(adapting(b)) - Number(adapting(a)) ||
      unitAbility(a, content) - unitAbility(b, content) ||
      a.id.localeCompare(b.id),
  );
  const chosen = new Map(
    order.slice(0, limit).map((u) => [u.id, adapting(u) ? "joint" : drillFor(u, content)] as const),
  );
  for (const u of state.player.units) {
    if (garrisonOf(state, u.id) !== undefined || awayOnExpedition(state, u.id)) continue;
    u.drill = chosen.get(u.id) ?? null;
  }
}

/** 집사: 교육 방침이 없는 학령 아이에게 집중 열 방침을, 가문 모두에게 선물과 공동 행사를. */
function runSteward(state: GameState, content: Content): void {
  const children = state.children ?? [];
  const waiting = children
    .filter((c) => c.eduPolicy === undefined && inSchoolAge(c.age, content))
    .sort((a, b) => b.age - a.age || a.id.localeCompare(b.id));
  const policy = { F: "front", M: "middle", B: "back" } as const;
  for (const c of waiting) {
    if (children.filter((x) => x.eduPolicy !== undefined).length >= eduSlots(state, content)) break;
    c.eduPolicy = policy[focusRow(c, content)];
  }
  for (const m of state.family) m.policy = { gift: true, event: true };
}

/**
 * 첩보관: 정찰 유지. 정찰 자리가 비어 있으면, 영지가 아닌 왕국 중 리포트가 찍힌 등급보다 낡은 곳(낡음이 큰 곳,
 * 같으면 id 순) 하나에 정찰대를 보낸다. 공물은 들고 큰 결정은 쓰지 않는다. 발각 확률은 (2 − 효율)배.
 */
function runSpy(state: GameState, content: Content): void {
  if (state.pendingScouts.length >= scoutLimit(state, content)) return;
  const stale = Object.values(state.intel)
    .filter(
      (r) =>
        !isTerritory(state, r.kingdomId) && !isRuined(state, r.kingdomId) && r.level < r.takenLevel,
    )
    .filter((r) => !state.pendingScouts.some((p) => p.kingdomId === r.kingdomId))
    .sort(
      (a, b) =>
        b.takenLevel - b.level - (a.takenLevel - a.level) || a.kingdomId.localeCompare(b.kingdomId),
    )[0];
  if (stale === undefined) return;
  const c = state.clock;
  const rng = createRng(state.rngState).fork(`staffScout:${c.year}.${c.season}`);
  const detectMult = 2 - staffEfficiency(state, "spy", content);
  sendScout(state, stale.kingdomId, "scout", content, rng, detectMult);
}

/**
 * 위임한 일을 실행한다. state를 직접 바꾼다. endSeason이 새 계절로 넘어간 뒤 부른다.
 * 총독은 따로 실행할 일이 없다(세율은 정한 대로 계속 걷힌다). 효율만 불만 감소량에 붙는다(vassal.ts).
 */
export function runDelegation(state: GameState, content: Content): void {
  if (delegated(state, "drill")) runDrill(state, content);
  if (delegated(state, "steward")) runSteward(state, content);
  if (delegated(state, "spy")) runSpy(state, content);
}

// ── 예외 보고(계절 끝) ──────────────────────────────────────────

/**
 * 지난 계절의 예외 보고. before는 계절 끝 처리 전, after는 처리 뒤(새 계절)다.
 * 교관: 연대 급락. 집사: 친밀 급락, 혼인 가능, 출생, 성년 도래. 첩보관: 발각, 큰 이적. 총독: 불만 70 돌파.
 * 장비·연합·왕자 망명은 이 단계에 없다.
 */
export function staffReport(
  before: GameState,
  after: GameState,
  content: Content,
): StaffReportItem[] {
  const r = content.campaign.staff.report;
  const out: StaffReportItem[] = [];
  for (const u of after.player.units) {
    const b = before.player.units.find((x) => x.id === u.id);
    if (b !== undefined && b.cohesion - u.cohesion >= r.cohesionDrop) {
      out.push({
        role: "drill",
        kind: "cohesionDrop",
        params: { name: u.name, from: Math.round(b.cohesion), to: Math.round(u.cohesion) },
      });
    }
  }
  const minAffinity = content.campaign.marriage.minAffinity;
  for (const m of after.family) {
    const b = before.family.find((x) => x.id === m.id);
    if (b === undefined) continue;
    if (b.affinity - m.affinity >= r.affinityDrop) {
      out.push({
        role: "steward",
        kind: "affinityDrop",
        params: { name: m.profile.name, from: Math.round(b.affinity), to: Math.round(m.affinity) },
      });
    }
    if (m.marriedAt === undefined && b.affinity < minAffinity && m.affinity >= minAffinity) {
      out.push({ role: "steward", kind: "marriageable", params: { name: m.profile.name } });
    }
  }
  const fresh = after.news.filter((n) => !before.news.some((x) => x.id === n.id));
  for (const n of fresh) {
    if (n.textKey === "news.person.birth") {
      out.push({ role: "steward", kind: "birth", params: n.params });
    } else if (n.textKey === "news.person.comingOfAge") {
      out.push({ role: "steward", kind: "comingOfAge", params: n.params });
    } else if (n.kind === "transfer" && n.textKey.startsWith("news.transfer.kingdom")) {
      out.push({ role: "spy", kind: "bigTransfer", params: n.params });
    }
  }
  for (const [id, rep] of Object.entries(after.intel)) {
    const b = before.intel[id];
    const newReport = b === undefined || JSON.stringify(b.takenAt) !== JSON.stringify(rep.takenAt);
    if (rep.detected && newReport) {
      out.push({
        role: "spy",
        kind: "detected",
        params: { kingdom: id, level: currentLevel(after, id) },
      });
    }
  }
  for (const [id, t] of Object.entries(after.territories)) {
    const b = before.territories[id];
    if (t.status !== "vassal" || t.unrest === undefined) continue;
    if ((b?.unrest ?? 0) < r.unrest && t.unrest >= r.unrest) {
      out.push({
        role: "governor",
        kind: "unrest",
        params: { kingdom: id, unrest: Math.round(t.unrest) },
      });
    }
  }
  return out;
}
