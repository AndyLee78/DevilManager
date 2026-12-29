import { useEffect, useRef } from "react";
import { t } from "@content/text";
import { arcanaLanes } from "@engine/battle/powers";
import type { Balance, PowerId } from "@engine/battle/types";
import type { UnitSnapshot } from "@render/battle/timeline";
import { Win } from "@ui/theme/Win";
import {
  aimsAlly,
  changesText,
  needsLane,
  powerEffectText,
  powerOrderText,
  powerTargets,
  type PowerAim,
  type PowerOption,
  type PowerPick,
} from "./powerMenu";

/**
 * 전투 중의 권능 창(T122). 권능을 고르고, 레인이나 부대를 고르고, 바뀌는 숫자를 본 뒤 쓴다.
 * 레인과 부대는 전장을 눌러서도 고른다. 이길지는 말하지 않는다.
 */
export function PowerPanel({
  options,
  left,
  pick,
  units,
  balance,
  unitName,
  onPick,
  onAim,
  onUse,
  onCancel,
  onClose,
}: {
  options: readonly PowerOption[];
  left: number;
  pick: PowerPick | null;
  /** 재생된 순간의 부대(화면 진영). */
  units: readonly UnitSnapshot[];
  balance: Balance;
  unitName: (id: string) => string;
  onPick: (power: PowerId) => void;
  onAim: (aim: PowerAim) => void;
  onUse: () => void;
  onCancel: (power: PowerId) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 닫으면 창을 연 단추로 돌아간다. 키보드로 이어서 재생할 수 있게 한다.
    const opener = document.activeElement;
    box.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  const targets = pick === null ? [] : powerTargets(units, pick.power, balance);
  const arcana = arcanaLanes(units, "a");
  const chosen = targets.find(
    (x) => pick !== null && x.aim.lane === pick.lane && x.aim.unitId === pick.unitId,
  );
  return (
    <div
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <Win
        as="div"
        important
        className={
          pick !== null && aimsAlly(pick.power)
            ? "battle-intervene battle-powers aims-ally"
            : "battle-intervene battle-powers"
        }
        title={t("ui.power.title")}
      >
        <p className="small">{t("ui.power.hint", { n: left })}</p>
        {arcana.length > 0 && (
          <p className="small blood-line">
            <i className="blood-mark" aria-hidden="true" />{" "}
            {t("ui.power.arcana", {
              lanes: [...new Set(arcana)].sort((a, b) => a - b).join(", "),
              n: balance.bloodTraits.arcana.powerMult,
            })}
          </p>
        )}
        <ul className="power-list">
          {options.map(({ power, state }) => (
            <li key={power}>
              <button
                type="button"
                aria-pressed={pick?.power === power}
                className={pick?.power === power ? "power-card active" : "power-card"}
                disabled={state !== "ready"}
                onClick={() => {
                  onPick(power);
                }}
              >
                <b className={`power-name ${power}`}>{t(`power.${power}`)}</b>
                <span className="tiny">{powerEffectText(power, balance)}</span>
                {state !== "ready" && (
                  <span className="tiny gold">{t(`ui.power.state.${state}`)}</span>
                )}
              </button>
              {state === "queued" && (
                <button
                  type="button"
                  onClick={() => {
                    onCancel(power);
                  }}
                >
                  {t("ui.power.cancel")}
                </button>
              )}
            </li>
          ))}
        </ul>
        {pick !== null && (
          <div className="battle-intervene-section">
            <h4>
              {t(
                needsLane(pick.power)
                  ? "ui.power.pickLane"
                  : pick.power === "bloodPact"
                    ? "ui.power.pickUnit"
                    : "ui.power.all",
              )}
            </h4>
            {targets.length === 0 && <p className="dim">{t("ui.power.noTarget")}</p>}
            {pick.power === "dominion" ? (
              <p className="small">{chosen === undefined ? "" : changesText(chosen.changes)}</p>
            ) : (
              <div className="battle-intervene-actions power-targets">
                {targets.map(({ aim, changes }) => {
                  const on = aim.lane === pick.lane && aim.unitId === pick.unitId;
                  return (
                    <button
                      key={aim.lane ?? aim.unitId}
                      type="button"
                      aria-pressed={on}
                      className={on ? "active" : undefined}
                      onClick={() => {
                        onAim(aim);
                      }}
                    >
                      <b>
                        {aim.lane !== undefined
                          ? t("ui.power.lane", { n: aim.lane })
                          : unitName(aim.unitId!)}
                      </b>
                      {changes.length > 0 &&
                        changes.every((c) => arcana.includes(Number(c.unit.cell.slice(1)))) && (
                          <span className="tiny blood-line">
                            <i className="blood-mark" aria-hidden="true" />{" "}
                            {t("ui.power.arcanaLane", { n: balance.bloodTraits.arcana.powerMult })}
                          </span>
                        )}
                      <span className="tiny">{changesText(changes)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <div className="power-actions">
          {pick !== null && chosen !== undefined && (
            <p className="small gold power-chosen">{powerOrderText(pick, unitName)}</p>
          )}
          {pick !== null && (
            <button
              type="button"
              className="active"
              disabled={chosen === undefined}
              onClick={onUse}
            >
              {t("ui.power.use")}
            </button>
          )}
          <button type="button" onClick={onClose}>
            {t("ui.battle.interveneClose")}
          </button>
        </div>
      </Win>
    </div>
  );
}
