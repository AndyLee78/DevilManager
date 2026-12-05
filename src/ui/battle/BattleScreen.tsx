import { useEffect, useMemo, useState } from "react";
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

export function BattleScreen({
  onBack,
  onTitle,
  backLabel,
  generalName,
}: {
  onBack: () => void;
  onTitle?: () => void;
  /** 결과 화면 첫 단추의 글. 없으면 「다시」(캠페인은 결과 반영). */
  backLabel?: string;
  /** 쓰러진 장군의 표시 이름. 없으면 id를 그대로 쓴다. */
  generalName?: (id: string) => string;
}) {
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
  const screenShake = useSettings((s) => s.screenShake);
  const setScreenShake = useSettings((s) => s.setScreenShake);
  const [hudOpen, setHudOpen] = useState(false);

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
    <div className={hudOpen ? "battle-screen drawer-open" : "battle-screen"}>
      <button
        type="button"
        className="drawer-toggle"
        aria-expanded={hudOpen}
        onClick={() => {
          setHudOpen((o) => !o);
        }}
      >
        {hudOpen ? t("ui.drawer.close") : t("ui.drawer.open")}
      </button>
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
          <label className="battle-shake-toggle">
            <input
              type="checkbox"
              checked={screenShake}
              onChange={(e) => {
                setScreenShake(e.target.checked);
              }}
            />
            {t("ui.settings.shake")}
          </label>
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
        screenShake={screenShake}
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
        <Win
          as="aside"
          className={battleResult.winner === "a" ? "battle-result victory" : "battle-result defeat"}
        >
          <h2 className="result-head">
            {battleResult.winner === "a" ? t("ui.result.victory") : t("ui.result.defeat")}
          </h2>
          <table className="table">
            <tbody>
              <tr>
                <th>{t("ui.result.reason")}</th>
                <td>{t(endReasonKey(battleResult.reason))}</td>
              </tr>
              <tr>
                <th>{t("ui.result.rounds")}</th>
                <td>
                  {t("ui.result.roundValue", { round: battleResult.endRound, max: maxRounds })}
                </td>
              </tr>
            </tbody>
          </table>
          <h3 className="win-sub-title">{t("ui.result.duels")}</h3>
          {battleResult.duels.length === 0 ? (
            <p className="dim">{t("ui.result.none")}</p>
          ) : (
            <table className="table">
              <tbody>
                {battleResult.duels.map((d) => (
                  <tr key={d.cell}>
                    <th>{d.cell}</th>
                    <td
                      className={d.result === "aWin" ? "gold" : d.result === "bWin" ? "red" : "dim"}
                    >
                      {t(`ui.battle.duel.${d.result}`)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h3 className="win-sub-title">{t("ui.result.fallen")}</h3>
          {battleResult.fallenGenerals.length === 0 ? (
            <p className="dim">{t("ui.result.none")}</p>
          ) : (
            <table className="table">
              <tbody>
                {battleResult.fallenGenerals.map((g) => (
                  <tr key={g.generalId}>
                    <th>{generalName?.(g.generalId) ?? g.generalId}</th>
                    <td className={g.side === "a" ? "red" : "gold"}>{t(sideKey(g.side))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="result-actions">
            <button type="button" className="active" onClick={onBack}>
              {backLabel ?? t("ui.result.again")}
            </button>
            {onTitle !== undefined && (
              <button type="button" onClick={onTitle}>
                {t("ui.result.toTitle")}
              </button>
            )}
          </div>
        </Win>
      )}
    </div>
  );
}
