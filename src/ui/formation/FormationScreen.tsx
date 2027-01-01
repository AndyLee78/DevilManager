import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "@content/text";
import type { CellId } from "@engine/battle/types";
import { FormationCanvas } from "@render/formation/FormationCanvas";
import { moveFocus } from "@render/layout";
import { playSound } from "@ui/audio/audio";
import { useBattleStore } from "@ui/battle/battleStore";
import { useSettings } from "@ui/theme/settings";
import { FormationPanel } from "./FormationPanel";
import { useFormationStore } from "./store";

export function FormationScreen({ onTitle }: { onTitle: () => void }) {
  const aField = useFormationStore((s) => s.aField);
  const bField = useFormationStore((s) => s.bField);
  const aReserves = useFormationStore((s) => s.aReserves);
  const bReserves = useFormationStore((s) => s.bReserves);
  const generals = useFormationStore((s) => s.generals);
  const hideEnemy = useFormationStore((s) => s.hideEnemy);
  const selectedId = useFormationStore((s) => s.selectedId);
  const hover = useFormationStore((s) => s.hover);
  const focus = useFormationStore((s) => s.focus);
  const phase = useFormationStore((s) => s.phase);
  const setHover = useFormationStore((s) => s.setHover);
  const setFocus = useFormationStore((s) => s.setFocus);
  const selectUnit = useFormationStore((s) => s.selectUnit);
  const placeOnCell = useFormationStore((s) => s.placeOnCell);
  const dragDrop = useFormationStore((s) => s.dragDrop);
  const pickOrPlaceAtFocus = useFormationStore((s) => s.pickOrPlaceAtFocus);
  const startFormationBattle = useFormationStore((s) => s.startBattle);
  const beginBattle = useBattleStore((s) => s.beginFromFormation);
  const gate = useFormationStore((s) => s.startGate)();
  const start = () => {
    beginBattle({ aField, bField, aReserves, bReserves, generals });
    startFormationBattle();
  };
  const [drawerOpen, setDrawerOpen] = useState(false);
  const backdrop = useSettings((s) => s.backdrop);

  const canvasUnits = useMemo(() => {
    const from = (side: "a" | "b", list: typeof aField) =>
      list
        .filter((u): u is typeof u & { cell: CellId } => u.cell !== null)
        .map((u) => ({
          id: u.id,
          side,
          troop: u.troop,
          cell: u.cell,
          // 적을 가리는 중이면 장군 부대 표시도 넘기지 않는다.
          hasGeneral: u.generalId !== undefined && !(hideEnemy && side === "b"),
        }));
    return [...from("a", aField), ...from("b", bField)];
  }, [aField, bField, hideEnemy]);

  const duelCells = useMemo(() => {
    const aCells = new Set(aField.filter((u) => u.cell !== null).map((u) => u.cell as CellId));
    const set = new Map<CellId, "plain">();
    for (const u of bField) {
      if (u.cell !== null && aCells.has(u.cell)) {
        set.set(u.cell, "plain");
      }
    }
    return set;
  }, [aField, bField]);

  // 놓기와 겹침 칸(T86). 겹침 칸이 늘었으면 겹침 소리가 놓는 소리를 대신한다.
  const heard = useRef({ aField, bField, duels: duelCells.size });
  useEffect(() => {
    const prev = heard.current;
    heard.current = { aField, bField, duels: duelCells.size };
    if (prev.aField === aField && prev.bField === bField) return;
    playSound(duelCells.size > prev.duels ? "sfx.deploy.overlap" : "sfx.deploy.drop");
  }, [aField, bField, duelCells]);
  useEffect(() => {
    if (selectedId !== null) playSound("sfx.deploy.pick");
  }, [selectedId]);

  return (
    <div
      className={drawerOpen ? "formation-screen drawer-open" : "formation-screen"}
      tabIndex={0}
      onKeyDown={(e) => {
        if (phase !== "formation") {
          return;
        }
        if (
          e.key === "ArrowLeft" ||
          e.key === "ArrowRight" ||
          e.key === "ArrowUp" ||
          e.key === "ArrowDown"
        ) {
          e.preventDefault();
          const next = moveFocus(focus.side, focus.cell, e.key);
          if (next !== null) {
            setFocus({ side: focus.side, cell: next });
          }
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          pickOrPlaceAtFocus();
        }
      }}
    >
      <FormationCanvas
        units={canvasUnits}
        backdrop={backdrop}
        hideEnemy={hideEnemy}
        interactive={phase === "formation"}
        selectedId={selectedId}
        hover={hover}
        focus={focus}
        duelCells={duelCells}
        onHover={setHover}
        onSelectUnit={selectUnit}
        onPlace={placeOnCell}
        onDragDrop={dragDrop}
      />
      <button type="button" className="formation-exit" onClick={onTitle}>
        {t("ui.result.toTitle")}
      </button>
      <button
        type="button"
        className="drawer-toggle"
        aria-expanded={drawerOpen}
        onClick={() => {
          setDrawerOpen((v) => !v);
        }}
      >
        {drawerOpen ? t("ui.drawer.close") : t("ui.drawer.open")}
      </button>
      {/* 좁은 화면에서는 패널이 서랍에 들어가므로 시작 단추를 밖에도 둔다(T176). */}
      {!drawerOpen && (
        <div className="formation-quick-start">
          <button type="button" className="primary" disabled={!gate.ok} onClick={start}>
            {t("ui.formation.start")}
          </button>
          {!gate.ok && gate.reasonKey !== undefined && (
            <p className="formation-start-reason">{t(gate.reasonKey)}</p>
          )}
        </div>
      )}
      <FormationPanel onStartBattle={start} />
    </div>
  );
}
