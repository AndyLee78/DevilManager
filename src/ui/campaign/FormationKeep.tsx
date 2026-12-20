import { useState } from "react";
import { nameText, t } from "@content/text";
import type { DeployView } from "@game/deployView";
import {
  fitFormation,
  keepFormation,
  type Draft,
  type FittedFormation,
  type KeptFormation,
} from "./deployPanel";

/** 편성 보관(T63): 지금 편성을 보관하고, 불러오기 전에 빠진 부대와 빈칸을 먼저 보인다. */

export function FitPreview({ fit, fieldSize }: { fit: FittedFormation; fieldSize: number }) {
  const short = fieldSize - Object.keys(fit.cells).length;
  return (
    <div className="small">
      {fit.missing.map((m) => (
        <div key={m.id} className="red">
          {t("ui.deploy.keep.missing", {
            name: nameText(m.name),
            where: m.cell ?? t("ui.deploy.reserves"),
          })}
        </div>
      ))}
      {fit.benched.map((b) => (
        <div key={b.id} className="dim">
          {t("ui.deploy.keep.benched", { name: nameText(b.name) })}
        </div>
      ))}
      <div className={short > 0 ? "red" : "dim"}>
        {short > 0 ? t("ui.deploy.keep.short", { n: short }) : t("ui.deploy.keep.whole")}
      </div>
    </div>
  );
}

export function FormationKeep({
  view,
  draft,
  kept,
  canUndo,
  onKeep,
  onLoad,
  onUndo,
  onReset,
}: {
  view: DeployView;
  draft: Draft;
  kept: KeptFormation | null;
  canUndo: boolean;
  onKeep: (kept: KeptFormation) => void;
  onLoad: (draft: Draft) => void;
  onUndo: () => void;
  onReset: () => void;
}) {
  const [fit, setFit] = useState<FittedFormation | null>(null);
  return (
    <div className="formation-keep">
      <h3 className="win-sub-title">{t("ui.deploy.keep.title")}</h3>
      {fit === null ? (
        <>
          <div className="confirm-actions">
            <button type="button" disabled={!canUndo} onClick={onUndo}>
              {t("ui.deploy.keep.undo")}
            </button>
            <button type="button" disabled={!canUndo} onClick={onReset}>
              {t("ui.deploy.keep.reset")}
            </button>
            <button
              type="button"
              onClick={() => {
                onKeep(keepFormation(draft, view.pool));
              }}
            >
              {t("ui.deploy.keep.save")}
            </button>
            <button
              type="button"
              disabled={kept === null}
              onClick={() => {
                if (kept !== null) setFit(fitFormation(kept, view));
              }}
            >
              {t("ui.deploy.keep.load")}
            </button>
          </div>
          <div className="tiny dim">
            {kept === null
              ? t("ui.deploy.keep.none")
              : t("ui.deploy.keep.have", {
                  n: Object.keys(kept.cells).length,
                  r: kept.reserves.length,
                })}
          </div>
        </>
      ) : (
        <>
          <FitPreview fit={fit} fieldSize={view.fieldSize} />
          <div className="confirm-actions">
            <button
              type="button"
              autoFocus
              onClick={() => {
                onLoad({ cells: fit.cells, reserves: fit.reserves });
                setFit(null);
              }}
            >
              {t("ui.deploy.keep.apply")}
            </button>
            <button
              type="button"
              onClick={() => {
                setFit(null);
              }}
            >
              {t("ui.scout.cancel")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
