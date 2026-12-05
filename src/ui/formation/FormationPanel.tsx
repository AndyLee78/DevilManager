import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { CellId, Side } from "@engine/battle/types";
import { useBattleStore, type WatchMode } from "@ui/battle/battleStore";
import { BACKDROPS } from "@render/art/backdrop";
import { useSettings } from "@ui/theme/settings";
import { Win } from "@ui/theme/Win";
import { aptitudeKeyForTroopCell } from "./aptitudeDisplay";
import { type FormationUnit, type TacticId, useFormationStore } from "./store";

const content = loadContent();
const TACTICS: TacticId[] = ["bulwark", "wedge", "wings"];

function unitLabel(unit: FormationUnit): string {
  return t(`troop.${unit.troop}`);
}

function CellTip({ side, cell }: { side: Side; cell: CellId }) {
  const unit = useFormationStore((s) => s.unitAt(side, cell));
  const foe = useFormationStore((s) => s.expectedDuelOpponent(side, cell));
  if (unit === undefined) {
    return <p className="formation-tip">{t("ui.formation.tip.empty", { cell })}</p>;
  }
  const apt = aptitudeKeyForTroopCell(content, unit.troop, cell);
  return (
    <div className="formation-tip">
      <p>
        {t("ui.formation.tip.unit", {
          cell,
          troop: unitLabel(unit),
          aptitude: t(`aptitude.${apt}`),
        })}
      </p>
      <p>
        {foe === undefined
          ? t("ui.formation.tip.noDuel")
          : t("ui.formation.tip.duel", {
              troop: unitLabel(foe),
              cell: foe.cell ?? cell,
            })}
      </p>
    </div>
  );
}

export function FormationPanel({ onStartBattle }: { onStartBattle: () => void }) {
  const editingSide = useFormationStore((s) => s.editingSide);
  const setEditingSide = useFormationStore((s) => s.setEditingSide);
  const applyTactic = useFormationStore((s) => s.applyTactic);
  const hideEnemy = useFormationStore((s) => s.hideEnemy);
  const setHideEnemy = useFormationStore((s) => s.setHideEnemy);
  const field = useFormationStore((s) => s.fieldOf(editingSide));
  const reserves = useFormationStore((s) => s.reservesOf(editingSide));
  const generals = useFormationStore((s) => s.generals);
  const selectedId = useFormationStore((s) => s.selectedId);
  const selectUnit = useFormationStore((s) => s.selectUnit);
  const assignGeneral = useFormationStore((s) => s.assignGeneral);
  const moveSelectedToReserve = useFormationStore((s) => s.moveSelectedToReserve);
  const hover = useFormationStore((s) => s.hover);
  const focus = useFormationStore((s) => s.focus);
  const startGate = useFormationStore((s) => s.startGate);
  const watchMode = useBattleStore((s) => s.watchMode);
  const setWatchMode = useBattleStore((s) => s.setWatchMode);
  const backdrop = useSettings((s) => s.backdrop);
  const setBackdrop = useSettings((s) => s.setBackdrop);

  const tipTarget = hover ?? focus;
  const gate = startGate();
  const maxReserves = content.balance.substitution.maxReserves;
  const reserveSlots = Array.from({ length: maxReserves }, (_, i) => reserves[i]);

  return (
    <Win as="aside" className="formation-panel" title={t("ui.formation.title")}>
      <div className="formation-side-tabs">
        <button
          type="button"
          className={editingSide === "a" ? "active" : undefined}
          onClick={() => {
            setEditingSide("a");
          }}
        >
          {t("ui.formation.side.a")}
        </button>
        <button
          type="button"
          className={editingSide === "b" ? "active" : undefined}
          onClick={() => {
            setEditingSide("b");
          }}
        >
          {t("ui.formation.side.b")}
        </button>
      </div>

      <div className="formation-tactics">
        {TACTICS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              applyTactic(editingSide, id);
            }}
          >
            {t(`tactic.${id}`)}
          </button>
        ))}
      </div>

      <h3 className="win-sub-title">{t("ui.formation.backdrop")}</h3>
      <div className="formation-tactics">
        {BACKDROPS.map((id) => (
          <button
            key={id}
            type="button"
            className={backdrop === id ? "active" : undefined}
            onClick={() => {
              setBackdrop(id);
            }}
          >
            {t(`ui.backdrop.${id}`)}
          </button>
        ))}
      </div>

      <label className="formation-hide">
        <input
          type="checkbox"
          checked={hideEnemy}
          onChange={(e) => {
            setHideEnemy(e.target.checked);
          }}
        />
        {t("ui.formation.hideEnemy")}
      </label>

      <h3 className="win-sub-title">{t("ui.formation.unitList")}</h3>
      <ul className="formation-unit-list">
        {field
          .filter((u) => u.cell !== null)
          .sort((a, b) => (a.cell ?? "").localeCompare(b.cell ?? ""))
          .map((unit) => {
            const cell = unit.cell!;
            const apt = aptitudeKeyForTroopCell(content, unit.troop, cell);
            return (
              <li key={unit.id}>
                <button
                  type="button"
                  className={selectedId === unit.id ? "active" : undefined}
                  onClick={() => {
                    selectUnit(unit.id);
                  }}
                >
                  {t("ui.formation.unitRow", {
                    cell,
                    troop: unitLabel(unit),
                    ability: unit.ability,
                    cohesion: unit.cohesion,
                    aptitude: t(`aptitude.${apt}`),
                  })}
                </button>
                <label>
                  {t("ui.formation.general")}
                  <select
                    value={unit.generalId ?? ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      assignGeneral(unit.id, v === "" ? null : v);
                    }}
                  >
                    <option value="">{t("ui.formation.general.none")}</option>
                    {generals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {t("ui.formation.general.option", {
                          id: g.id,
                          ability: g.ability,
                        })}
                      </option>
                    ))}
                  </select>
                </label>
              </li>
            );
          })}
      </ul>

      <h3 className="win-sub-title">{t("ui.formation.reserves")}</h3>
      <ul className="formation-reserves">
        {reserveSlots.map((unit, index) => (
          <li key={unit?.id ?? `empty-${index}`}>
            {unit === undefined ? (
              <span>{t("ui.formation.reserve.empty")}</span>
            ) : (
              <button
                type="button"
                className={selectedId === unit.id ? "active" : undefined}
                onClick={() => {
                  selectUnit(unit.id);
                }}
              >
                {unitLabel(unit)}
              </button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" onClick={moveSelectedToReserve}>
        {t("ui.formation.toReserve")}
      </button>

      <CellTip side={tipTarget.side} cell={tipTarget.cell} />

      <div className="formation-tactics">
        {(["full", "highlight", "result"] as WatchMode[]).map((m) => (
          <button
            key={m}
            type="button"
            className={watchMode === m ? "active" : undefined}
            onClick={() => {
              setWatchMode(m);
            }}
          >
            {t(`ui.battle.mode.${m}`)}
          </button>
        ))}
      </div>

      <div className="formation-start">
        <button type="button" className="primary" disabled={!gate.ok} onClick={onStartBattle}>
          {t("ui.formation.start")}
        </button>
        {!gate.ok && gate.reasonKey !== undefined ? (
          <p className="formation-start-reason">{t(gate.reasonKey)}</p>
        ) : null}
      </div>
    </Win>
  );
}
