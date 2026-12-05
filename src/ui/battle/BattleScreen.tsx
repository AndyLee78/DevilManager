import { useEffect, useMemo } from "react";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { CellId, EndReason, Side } from "@engine/battle/types";
import { BattleCanvas } from "@render/battle/BattleCanvas";
import { useBattleStore, type PlaybackSpeed, type WatchMode } from "./battleStore";

const content = loadContent();

function endReasonKey(reason: EndReason): string {
  return `ui.battle.reason.${reason}`;
}

function sideKey(side: Side): string {
  return side === "a" ? "ui.formation.side.a" : "ui.formation.side.b";
}

export function BattleScreen({ onBack }: { onBack: () => void }) {
  const phase = useBattleStore((s) => s.phase);
  const session = useBattleStore((s) => s.session);
  const displayUnits = useBattleStore((s) => s.displayUnits);
  const timeline = useBattleStore((s) => s.timeline);
  const timeMs = useBattleStore((s) => s.timeMs);
  const watchMode = useBattleStore((s) => s.watchMode);
  const speed = useBattleStore((s) => s.speed);
  const pendingSubs = useBattleStore((s) => s.pendingSubs);
  const pendingMiddle = useBattleStore((s) => s.pendingMiddle);
  const intervening = useBattleStore((s) => s.intervening);
  const tick = useBattleStore((s) => s.tick);
  const onSceneEnded = useBattleStore((s) => s.onSceneEnded);
  const setWatchMode = useBattleStore((s) => s.setWatchMode);
  const setSpeed = useBattleStore((s) => s.setSpeed);
  const togglePause = useBattleStore((s) => s.togglePause);
  const openIntervene = useBattleStore((s) => s.openIntervene);
  const closeIntervene = useBattleStore((s) => s.closeIntervene);
  const queueSubstitution = useBattleStore((s) => s.queueSubstitution);
  const queueMiddle = useBattleStore((s) => s.queueMiddle);
  const subsRemaining = useBattleStore((s) => s.subsRemaining);
  const result = useBattleStore((s) => s.result);

  const maxRounds = content.balance.outcome.maxRounds;
  const round = session?.round ?? 0;
  const progress = timeline ? Math.min(1, timeMs / timeline.durationMs) : 0;

  const unitKey = useMemo(
    () => displayUnits.map((u) => `${u.id}:${u.cell}:${u.alive ? 1 : 0}`).join("|"),
    [displayUnits],
  );
  void unitKey;

  useEffect(() => {
    if (phase === "finished") {
      return;
    }
  }, [phase]);

  const finished = phase === "finished";
  const battleResult = result();

  return (
    <div className="battle-screen">
      <div className="battle-hud">
        <div className="battle-hud-row">
          <span>{t("ui.battle.round", { current: Math.max(1, round), max: maxRounds })}</span>
          <div className="battle-progress">
            <div className="battle-progress-fill" style={{ width: `${progress * 100}%` }} />
          </div>
          <span>{t(`ui.battle.mode.${watchMode}`)}</span>
        </div>
        <div className="battle-hud-row">
          {([1, 2, 4] as PlaybackSpeed[]).map((s) => (
            <button
              key={s}
              type="button"
              className={speed === s ? "active" : undefined}
              onClick={() => {
                setSpeed(s);
              }}
            >
              {t("ui.battle.speed", { n: s })}
            </button>
          ))}
          <button type="button" onClick={togglePause}>
            {phase === "playing" ? t("ui.battle.pause") : t("ui.battle.resume")}
          </button>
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
          <button type="button" onClick={openIntervene}>
            {t("ui.battle.intervene")}
          </button>
        </div>
        {(pendingSubs.length > 0 || Object.keys(pendingMiddle).length > 0) && (
          <p className="battle-pending">{t("ui.battle.pendingNext")}</p>
        )}
        <p className="battle-subs">
          {t("ui.battle.subsLeft", {
            a: subsRemaining("a"),
            b: subsRemaining("b"),
          })}
        </p>
      </div>

      <BattleCanvas
        units={displayUnits}
        timeline={timeline}
        timeMs={timeMs}
        playing={phase === "playing"}
        onFrame={(dt) => {
          if (tick(dt)) {
            onSceneEnded();
          }
        }}
      />

      {intervening && session !== null && (
        <div className="battle-intervene">
          <h3>{t("ui.battle.interveneTitle")}</h3>
          <p>{t("ui.battle.interveneHint")}</p>
          <div className="battle-intervene-actions">
            {session.reserves.a.slice(0, 3).map((r) => (
              <button
                key={r.id}
                type="button"
                disabled={subsRemaining("a") <= 0}
                onClick={() => {
                  const fallen = session.units.find((u) => u.side === "a" && !u.alive);
                  queueSubstitution({
                    side: "a",
                    inReserveId: r.id,
                    outUnitId: fallen?.id,
                    emptyCell: fallen === undefined ? findEmpty(session, "a") : undefined,
                  });
                }}
              >
                {t("ui.battle.subIn", { troop: t(`troop.${r.troop}`) })}
              </button>
            ))}
            {session.units
              .filter((u) => u.side === "a" && u.alive && parseCellRow(u.cell) === "M")
              .slice(0, 3)
              .map((u) => (
                <button
                  key={`m-${u.id}`}
                  type="button"
                  onClick={() => {
                    queueMiddle(u.cell, "heal");
                  }}
                >
                  {t("ui.battle.middleHeal", { cell: u.cell })}
                </button>
              ))}
            <button type="button" onClick={closeIntervene}>
              {t("ui.battle.interveneClose")}
            </button>
          </div>
        </div>
      )}

      {finished && battleResult !== undefined && (
        <aside className="battle-result">
          <h2>{t("ui.battle.resultTitle")}</h2>
          <p>{t("ui.battle.winner", { side: t(sideKey(battleResult.winner)) })}</p>
          <p>{t(endReasonKey(battleResult.reason))}</p>
          <p>{t("ui.battle.endRound", { round: battleResult.endRound })}</p>
          <ul>
            {battleResult.duels.map((d) => (
              <li key={d.cell}>
                {t("ui.battle.duelLine", {
                  cell: d.cell,
                  result: t(`ui.battle.duel.${d.result}`),
                })}
              </li>
            ))}
          </ul>
          {battleResult.fallenGenerals.length > 0 && (
            <ul>
              {battleResult.fallenGenerals.map((g) => (
                <li key={g.generalId}>
                  {t("ui.battle.fallenGeneral", {
                    id: g.generalId,
                    side: t(sideKey(g.side)),
                  })}
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={onBack}>
            {t("ui.formation.back")}
          </button>
        </aside>
      )}
    </div>
  );
}

function parseCellRow(cell: CellId): string {
  return cell[0] ?? "";
}

function findEmpty(
  session: NonNullable<ReturnType<typeof useBattleStore.getState>["session"]>,
  side: Side,
): CellId | undefined {
  const taken = new Set(session.units.filter((u) => u.side === side && u.alive).map((u) => u.cell));
  for (const row of ["F", "M", "B"] as const) {
    for (let lane = 1; lane <= 7; lane++) {
      const cell = `${row}${lane}` as CellId;
      if (!taken.has(cell)) {
        return cell;
      }
    }
  }
  return undefined;
}
