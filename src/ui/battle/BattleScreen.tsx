import { useEffect, useMemo } from "react";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { CellId, EndReason, MiddleDirective, Side } from "@engine/battle/types";
import { BattleCanvas } from "@render/battle/BattleCanvas";
import { useSettings } from "@ui/theme/settings";
import { Win } from "@ui/theme/Win";
import { useBattleStore, type PlaybackSpeed, type WatchMode } from "./battleStore";

const content = loadContent();
const MIDDLE_DIRECTIVES: MiddleDirective[] = ["auto", "heal", "attack"];

function endReasonKey(reason: EndReason): string {
  return `ui.battle.reason.${reason}`;
}

function sideKey(side: Side): string {
  return side === "a" ? "ui.formation.side.a" : "ui.formation.side.b";
}

function parseCellRow(cell: CellId): string {
  return cell[0] ?? "";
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
  const subTarget = useBattleStore((s) => s.subTarget);
  const lastSubFailures = useBattleStore((s) => s.lastSubFailures);
  const tick = useBattleStore((s) => s.tick);
  const onSceneEnded = useBattleStore((s) => s.onSceneEnded);
  const setWatchMode = useBattleStore((s) => s.setWatchMode);
  const setSpeed = useBattleStore((s) => s.setSpeed);
  const togglePause = useBattleStore((s) => s.togglePause);
  const openIntervene = useBattleStore((s) => s.openIntervene);
  const closeIntervene = useBattleStore((s) => s.closeIntervene);
  const selectSubTarget = useBattleStore((s) => s.selectSubTarget);
  const clearSubTarget = useBattleStore((s) => s.clearSubTarget);
  const queueReserveIn = useBattleStore((s) => s.queueReserveIn);
  const queueMiddle = useBattleStore((s) => s.queueMiddle);
  const subsRemaining = useBattleStore((s) => s.subsRemaining);
  const result = useBattleStore((s) => s.result);
  const backdrop = useSettings((s) => s.backdrop);

  const battleBalance = session?.content.balance ?? content.balance;
  const maxRounds = battleBalance.outcome.maxRounds;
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
  const middleUnits =
    session?.units.filter((u) => u.side === "a" && u.alive && parseCellRow(u.cell) === "M") ?? [];
  const reserves = session?.reserves.a ?? [];
  const canQueueMore =
    session !== null &&
    session.subsUsed.a + pendingSubs.filter((s) => s.side === "a").length <
      battleBalance.substitution.maxSubs;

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
        {lastSubFailures.length > 0 && (
          <ul className="battle-sub-failures">
            {lastSubFailures.map((f, i) => (
              <li key={`${f.reason}-${i}`}>{t(`ui.battle.subFail.${f.reason}`)}</li>
            ))}
          </ul>
        )}
      </div>

      <BattleCanvas
        units={displayUnits}
        backdrop={backdrop}
        timeline={timeline}
        timeMs={timeMs}
        playing={phase === "playing"}
        pickMode={intervening}
        selectedCell={subTarget === null ? null : { side: subTarget.side, cell: subTarget.cell }}
        onPickCell={(side, cell) => {
          selectSubTarget(side, cell);
        }}
        onFrame={(dt) => {
          if (tick(dt)) {
            onSceneEnded();
          }
        }}
      />

      {intervening && session !== null && (
        <Win as="div" className="battle-intervene" title={t("ui.battle.interveneTitle")}>
          <p>{t("ui.battle.interveneHint")}</p>
          <p className="battle-intervene-step">
            {subTarget === null
              ? t("ui.battle.subPickTarget")
              : subTarget.outUnitId !== undefined
                ? t("ui.battle.subTargetOut", { cell: subTarget.cell })
                : t("ui.battle.subTargetEmpty", { cell: subTarget.cell })}
          </p>
          {subTarget !== null && (
            <div className="battle-intervene-section">
              <h4>{t("ui.battle.subPickReserve")}</h4>
              <div className="battle-intervene-actions">
                {reserves.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    disabled={!canQueueMore || pendingSubs.some((s) => s.inReserveId === r.id)}
                    onClick={() => {
                      queueReserveIn(r.id);
                    }}
                  >
                    {t("ui.battle.subIn", { troop: t(`troop.${r.troop}`) })}
                  </button>
                ))}
                <button type="button" onClick={clearSubTarget}>
                  {t("ui.battle.subRetarget")}
                </button>
              </div>
            </div>
          )}
          <div className="battle-intervene-section">
            <h4>{t("ui.battle.middleTitle")}</h4>
            <div className="battle-intervene-actions">
              {middleUnits.map((u) =>
                MIDDLE_DIRECTIVES.map((d) => (
                  <button
                    key={`${u.id}-${d}`}
                    type="button"
                    className={pendingMiddle[u.cell] === d ? "active" : undefined}
                    onClick={() => {
                      queueMiddle(u.cell, d);
                    }}
                  >
                    {t(`ui.battle.middle.${d}`, { cell: u.cell })}
                  </button>
                )),
              )}
            </div>
          </div>
          <button type="button" onClick={closeIntervene}>
            {t("ui.battle.interveneClose")}
          </button>
        </Win>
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
