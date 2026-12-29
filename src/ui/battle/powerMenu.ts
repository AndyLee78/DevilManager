import { t } from "@content/text";
import {
  arcanaLanes,
  needsLane,
  powerAfter,
  powerReach,
  powerStrength,
  strengthened,
  veilLanes,
} from "@engine/battle/powers";
import type {
  Balance,
  BattleSession,
  CellId,
  PowerId,
  PowerOrder,
  RoundPower,
  Side,
} from "@engine/battle/types";
import { showsMoraleBar } from "@render/battle/effects";
import type { UnitSnapshot } from "@render/battle/timeline";
import { makeCell } from "@render/layout";

/**
 * 전투 화면의 권능 창(T122)이 보일 것.
 * - 재생된 순간의 부대만 읽는다. 세션의 부대를 넣으면 이 라운드의 결과가 미리 새어 나간다.
 * - 적의 사기는 전장에 사기 막대가 떠 있을 때만 숫자로 적는다. 아니면 바뀌는 만큼만 적는다.
 * - 바뀌는 값은 엔진의 계산(powerAfter)을 그대로 부른다.
 */

/** 권능이 겨누는 곳. 군림은 고를 것이 없다. */
export type PowerAim = Pick<PowerOrder, "lane" | "unitId">;

export interface PowerPick extends PowerAim {
  power: PowerId;
}

/** 부대 하나에 일어날 일. from이 없으면 지금 값을 화면에서 볼 수 없다. */
export interface PowerChange {
  unit: UnitSnapshot;
  /** 라운드 동안만 듣는 권능은 부대의 값이 아니라 주고받는 피해가 바뀐다. */
  stat: "hp" | "morale" | RoundPower;
  delta: number;
  from?: number;
  to?: number;
}

export interface PowerTarget {
  aim: PowerAim;
  changes: PowerChange[];
  /** 전장에서 밝힐 칸(화면 진영). */
  cells: { side: Side; cell: CellId }[];
}

/** onlyBefore: 「기만」은 전투를 시작하기 전에만 쓴다. */
export type PowerState = "ready" | "queued" | "used" | "noUses" | "onlyBefore";

export interface PowerOption {
  power: PowerId;
  state: PowerState;
}

/** 권능의 설명에 들어갈 수. strength는 비술이 키운 몫이고, 한 라운드 동안만 듣는 권능에만 쓴다. */
export function powerParams(
  power: PowerId,
  { powers: k, grid }: Balance,
  strength = 1,
): { n: number; lanes?: string } {
  const gap = (mult: number) => Math.round(Math.abs(strengthened(mult, strength) - 1) * 100);
  switch (power) {
    case "dreadCry":
      return { n: k.dreadCry.morale };
    case "bloodPact":
      return { n: Math.round(k.bloodPact.hpRatio * 100) };
    case "shadowVeil":
      return { n: gap(k.shadowVeil.rangedMult) };
    case "dominion":
      return { n: k.dominion.morale };
    case "fireRain":
      return { n: gap(k.fireRain.rangedMult) };
    case "ironWall":
      return { n: gap(k.ironWall.takenMult) };
    case "gale":
      return { n: gap(k.gale.chargeMult), lanes: grid.hybridLanes.join(", ") };
    case "deception":
      return { n: 1 };
  }
}

export function powerEffectText(power: PowerId, balance: Balance): string {
  return t(`power.${power}.effect`, powerParams(power, balance));
}

export { needsLane };

/** 겨누는 곳이 우리 쪽인가. 군림과 기만은 전장에서 고를 것이 없다. */
export function aimsAlly(power: PowerId): boolean {
  return ["bloodPact", "fireRain", "ironWall", "gale"].includes(power);
}

/** 한 라운드 동안만 듣는 권능. */
function isRoundPower(power: PowerId): power is RoundPower {
  return ["shadowVeil", "fireRain", "ironWall", "gale"].includes(power);
}

/** 겨눌 곳까지 골랐는가. */
export function hasAim({ power, lane, unitId }: PowerPick): boolean {
  return power === "dominion" || lane !== undefined || unitId !== undefined;
}

/** 앞으로 더 내릴 수 있는 권능의 수. 예약한 것도 센다. */
export function powersLeft(
  session: BattleSession,
  side: Side,
  pending: readonly PowerOrder[],
): number {
  const used = session.powersUsed.filter((p) => p.side === side).length;
  return Math.max(0, (session.input[side].powers?.uses ?? 0) - used - pending.length);
}

export function powerOptions(
  session: BattleSession,
  side: Side,
  pending: readonly PowerOrder[],
): PowerOption[] {
  const left = powersLeft(session, side, pending);
  return (session.input[side].powers?.loaded ?? []).map((power) => ({
    power,
    state: pending.some((p) => p.power === power)
      ? "queued"
      : session.powersUsed.some((p) => p.side === side && p.power === power)
        ? "used"
        : power === "deception"
          ? "onlyBefore"
          : left === 0
            ? "noUses"
            : "ready",
  }));
}

/** 이곳에 쓰면 바뀌는 것. 화면에서 플레이어는 늘 a다. */
export function powerTarget(
  units: readonly UnitSnapshot[],
  power: PowerId,
  aim: PowerAim,
  balance: Balance,
): PowerTarget {
  const reach = powerReach(units, { side: "a", power, ...aim }, balance);
  // 비술(5.6)은 엔진과 똑같이 우리 쪽이 선 레인에서만 듣는다.
  const arcana = arcanaLanes(units, "a");
  const changes = reach.map((unit): PowerChange => {
    const strength = powerStrength(arcana, unit.cell, balance);
    if (isRoundPower(power)) {
      return { unit, stat: power, delta: powerParams(power, balance, strength).n };
    }
    const after = powerAfter(unit, power, balance, strength);
    if (power === "bloodPact") {
      const [from, to] = [Math.round(unit.hp), Math.round(after.hp)];
      return { unit, stat: "hp", delta: to - from, from, to };
    }
    const delta = after.morale - unit.morale;
    if (!showsMoraleBar(unit.morale / 100)) return { unit, stat: "morale", delta };
    const from = Math.round(unit.morale);
    return { unit, stat: "morale", delta, from, to: Math.max(0, Math.round(after.morale)) };
  });
  const lanes =
    aim.lane === undefined || power !== "shadowVeil" ? [] : veilLanes(aim.lane, balance);
  return {
    aim,
    changes,
    cells:
      lanes.length > 0
        ? lanes.map((lane) => ({ side: "b", cell: makeCell("B", lane) }))
        : reach.map((u) => ({ side: u.side, cell: u.cell })),
  };
}

/** 고를 수 있는 곳을 모두. 닿는 부대가 없거나 다치지 않은 부대는 뺀다. */
export function powerTargets(
  units: readonly UnitSnapshot[],
  power: PowerId,
  balance: Balance,
): PowerTarget[] {
  const aims: PowerAim[] = needsLane(power)
    ? Array.from({ length: balance.grid.lanes }, (_, i) => ({ lane: i + 1 }))
    : power === "bloodPact"
      ? units.filter((u) => u.side === "a").map((u) => ({ unitId: u.id }))
      : [{}];
  return aims
    .map((aim) => powerTarget(units, power, aim, balance))
    .filter((x) => x.changes.some((c) => c.stat !== "hp" || c.delta > 0));
}

export function changeText({ unit, stat, delta, from, to }: PowerChange): string {
  const who = { cell: unit.cell, troop: t(`troop.${unit.troop}`) };
  if (stat !== "hp" && stat !== "morale") {
    return t(`ui.power.change.${stat}`, { ...who, n: delta });
  }
  if (from === undefined || to === undefined) {
    return t("ui.power.change.morale", { ...who, d: delta > 0 ? `+${delta}` : `−${-delta}` });
  }
  return t(`ui.power.change.${stat}Now`, { ...who, from, to });
}

/** 이보다 많은 부대가 똑같이 바뀌면 수로 묶는다(군림). */
const LIST_MAX = 3;

export function changesText(changes: readonly PowerChange[]): string {
  const same = changes.filter((c) => c.from === undefined && c.stat === "morale");
  if (same.length <= LIST_MAX) return changes.map(changeText).join(" · ");
  const { delta } = same[0]!;
  return [
    ...changes.filter((c) => !same.includes(c)).map(changeText),
    t("ui.power.change.group", { n: same.length, d: delta > 0 ? `+${delta}` : `−${-delta}` }),
  ].join(" · ");
}

/** 예약하거나 쓴 권능 한 줄. 부대는 이름이 있으면 이름으로 부른다. */
export function powerOrderText(
  order: { power: PowerId; lane?: number; unitId?: string; cell?: CellId },
  unitName: (id: string) => string,
): string {
  const power = t(`power.${order.power}`);
  if (order.lane !== undefined) return t("ui.power.atLane", { power, lane: order.lane });
  if (order.cell !== undefined) return t("ui.power.atCell", { power, cell: order.cell });
  if (order.unitId !== undefined)
    return t("ui.power.atUnit", { power, unit: unitName(order.unitId) });
  return power;
}
