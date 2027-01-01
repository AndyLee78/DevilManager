import { useEffect, useMemo, useState } from "react";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { BattleResult, CellId, EndReason, MiddleDirective, Side } from "@engine/battle/types";
import type { BackdropId } from "@render/art/backdrop";
import type { Coat } from "@render/art/flag";
import type { HeroLook } from "@render/art/hero";
import { BattleCanvas } from "@render/battle/BattleCanvas";
import { useWordStore } from "@ui/campaign/wordBook";
import { WordNote, WordText } from "@ui/campaign/Words";
import { useSettings } from "@ui/theme/settings";
import { NationTags } from "@ui/theme/NationTags";
import { Win } from "@ui/theme/Win";
import { duelAt, gateAt, unitsAt } from "@render/battle/timeline";
import { DuelStage } from "@render/duel/DuelStage";
import { battleAdvice } from "./battleAdvice";
import { BattleAdviceBar } from "./BattleAdviceBar";
import { BattleBoardPanel, JudgeRows } from "./BattleBoardPanel";
import { battleBoard } from "./battleBoard";
import { battleReview } from "./battleReview";
import { LossReasonBox } from "./LossReasonBox";
import { LostGenerals } from "./LostGenerals";
import { BattleReviewPanel } from "./BattleReviewPanel";
import { PowerPanel } from "./PowerPanel";
import { hasAim, powerOptions, powerOrderText, powersLeft, powerTarget } from "./powerMenu";
import { duelText } from "./duelText";
import { nextSpeed, useBattleStore, type PlaybackSpeed, type WatchMode } from "./battleStore";

const content = loadContent();
const MIDDLE_DIRECTIVES: MiddleDirective[] = ["auto", "heal", "attack"];

function endReasonKey(reason: EndReason): string {
  return `ui.battle.reason.${reason}`;
}

/** 엔진 진영을 화면 글(아군·적군)로. 공성(3단계 T31)에서는 플레이어가 b다. */
function sideKey(side: Side, playerSide: Side): string {
  return side === playerSide ? "ui.formation.side.a" : "ui.formation.side.b";
}

function parseCellRow(cell: CellId): string {
  return cell[0] ?? "";
}

const NO_CELLS: readonly { side: Side; cell: CellId }[] = [];
const NO_NATIONS: readonly { id: string; name: string; coat: Coat }[] = [];

export function BattleScreen({
  onBack,
  onTitle,
  backLabel,
  generalName,
  unitName,
  backdrop: place,
  enemyCoat,
  nations = NO_NATIONS,
  heroes,
  powerCost,
  newTraditions,
  lostGenerals,
}: {
  onBack: () => void;
  onTitle?: () => void;
  /** 결과 화면 첫 단추의 글. 없으면 「다시」(캠페인은 결과 반영). */
  backLabel?: string;
  /** 쓰러진 장군의 표시 이름. 없으면 id를 그대로 쓴다. */
  generalName?: (id: string) => string;
  /** 아군 부대의 표시 이름(전투 복기). 없으면 병종으로 부른다. */
  unitName?: (id: string) => string | undefined;
  /** 싸우는 곳의 배경. 없으면 연습 전투의 설정을 쓴다. */
  backdrop?: BackdropId;
  /** 적의 소속색. 없으면 기본 파랑. */
  enemyCoat?: Coat;
  /** 섞인 군대(연합군, T115)의 나라들. 부대마다 제 나라의 색을 입는다. */
  nations?: readonly { id: string; name: string; coat: Coat }[];
  /** 용사(T118): 부대 id → 생김새. */
  heroes?: Readonly<Record<string, HeroLook>>;
  /** 권능을 쓴 값(T121): 이겼을 때의 위협도와, 핏빛 계약을 받은 부대의 연대. 던전의 위협도는 0이다. */
  powerCost?: { threat: number; cohesion: number };
  /** 이 결과로 새로 생기는 전통(T125): 전통마다 한 줄. */
  newTraditions?: (result: BattleResult) => readonly { name: string; units: string }[];
  /** 이 결과로 전사할 우리 장군(T183): 장군마다 한 줄. */
  lostGenerals?: (result: BattleResult) => readonly { id: string; name: string; unit: string }[];
}) {
  const coats = useMemo(() => Object.fromEntries(nations.map((n) => [n.id, n.coat])), [nations]);
  const phase = useBattleStore((s) => s.phase);
  const session = useBattleStore((s) => s.session);
  const playerSide = useBattleStore((s) => s.playerSide);
  const enemySide: Side = playerSide === "a" ? "b" : "a";
  const displayUnits = useBattleStore((s) => s.displayUnits);
  const gateHp = useBattleStore((s) => s.gateHp);
  const timeline = useBattleStore((s) => s.timeline);
  const timeMs = useBattleStore((s) => s.timeMs);
  const watchMode = useBattleStore((s) => s.watchMode);
  const lastNotes = useBattleStore((s) => s.lastNotes);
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
  const pendingPowers = useBattleStore((s) => s.pendingPowers);
  const powerOpen = useBattleStore((s) => s.powerOpen);
  const powerPick = useBattleStore((s) => s.powerPick);
  const lastPowerFailures = useBattleStore((s) => s.lastPowerFailures);
  const openPowers = useBattleStore((s) => s.openPowers);
  const closePowers = useBattleStore((s) => s.closePowers);
  const pickPower = useBattleStore((s) => s.pickPower);
  const aimPower = useBattleStore((s) => s.aimPower);
  const aimPowerAt = useBattleStore((s) => s.aimPowerAt);
  const queuePower = useBattleStore((s) => s.queuePower);
  const cancelPower = useBattleStore((s) => s.cancelPower);
  const openIntervene = useBattleStore((s) => s.openIntervene);
  const closeIntervene = useBattleStore((s) => s.closeIntervene);
  const selectSubTarget = useBattleStore((s) => s.selectSubTarget);
  const clearSubTarget = useBattleStore((s) => s.clearSubTarget);
  const queueReserveIn = useBattleStore((s) => s.queueReserveIn);
  const queueMiddle = useBattleStore((s) => s.queueMiddle);
  const subsRemaining = useBattleStore((s) => s.subsRemaining);
  const result = useBattleStore((s) => s.result);
  const practice = useSettings((s) => s.backdrop);
  const backdrop = place ?? practice;
  const screenShake = useSettings((s) => s.screenShake);
  const reduceFlash = useSettings((s) => s.reduceFlash);
  const skipDuel = useBattleStore((s) => s.skipDuel);
  const setScreenShake = useSettings((s) => s.setScreenShake);
  const pauseOnAdvice = useSettings((s) => s.pauseOnAdvice);
  const dismissedAdvice = useBattleStore((s) => s.dismissedAdvice);
  const acceptAdvice = useBattleStore((s) => s.acceptAdvice);
  const dismissAdvice = useBattleStore((s) => s.dismissAdvice);
  const pauseForAdvice = useBattleStore((s) => s.pauseForAdvice);
  const advicePaused = useBattleStore((s) => s.advicePaused);
  /** 말의 풀이를 읽는 동안은 장면이 기다린다(T170). 멈춤 단추의 상태는 바꾸지 않는다. */
  const reading = useWordStore((s) => s.open !== null);
  const [hudOpen, setHudOpen] = useState(false);
  const [shownAdvice, setShownAdvice] = useState<string | undefined>(undefined);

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
  const bossId = session?.input[enemySide].bossUnitId;
  const battleResult = result();
  const earned = useMemo(
    () => (battleResult === undefined ? [] : (newTraditions?.(battleResult) ?? [])),
    [battleResult, newTraditions],
  );
  const lost = useMemo(
    () => (battleResult === undefined ? [] : (lostGenerals?.(battleResult) ?? [])),
    [battleResult, lostGenerals],
  );
  // 세션은 라운드마다 제자리에서 바뀌므로 끝난 뒤에만 읽는다.
  const review = useMemo(
    () => (finished && session !== null ? battleReview(session, playerSide) : null),
    [finished, session, playerSide],
  );
  // 재생된 순간까지만 센다. 세션은 이미 이 라운드의 끝이다.
  const shownUnits = unitsAt(displayUnits, timeline, timeMs);
  const board =
    session === null
      ? null
      : battleBoard({
          units: shownUnits,
          gateHp: gateAt(gateHp, timeline, timeMs),
          session,
          playerSide,
        });
  const advice =
    session === null || finished || intervening || powerOpen
      ? undefined
      : battleAdvice({
          session,
          playerSide,
          displayUnits,
          timeline,
          timeMs,
          pendingSubs,
          dismissed: dismissedAdvice,
          keep: shownAdvice,
        });
  const adviceId = advice?.fallenId;
  if (adviceId !== shownAdvice) {
    setShownAdvice(adviceId);
  }
  useEffect(() => {
    if (pauseOnAdvice && adviceId !== undefined) {
      pauseForAdvice(adviceId);
    }
  }, [pauseOnAdvice, adviceId, pauseForAdvice]);
  /** 전장에 선 위아래 순서대로. */
  const middleUnits = (
    session?.units.filter(
      (u) => u.side === playerSide && u.alive && parseCellRow(u.cell) === "M",
    ) ?? []
  ).sort((a, b) => a.cell.localeCompare(b.cell));
  const reserves = session?.reserves[playerSide] ?? [];
  const canQueueMore =
    session !== null &&
    session.subsUsed[playerSide] + pendingSubs.filter((s) => s.side === playerSide).length <
      battleBalance.substitution.maxSubs;
  /** 교체할 수 없는 까닭(T167). 없으면 고를 수 있다. */
  const noSwap = !reserves.some((r) => !pendingSubs.some((s) => s.inReserveId === r.id))
    ? "ui.battle.subNoReserve"
    : !canQueueMore
      ? "ui.battle.subFail.maxSubsExceeded"
      : undefined;
  /** 중열 지시의 줄 이름: 레인과 부대. */
  const middleName = (id: string, cell: CellId): string => {
    const unit = displayUnits.find((u) => u.id === id);
    return t("ui.battle.middleUnit", {
      lane: cell.slice(1),
      name: unitName?.(id) ?? (unit === undefined ? id : t(`troop.${unit.troop}`)),
    });
  };
  /** 예비대의 표시 이름. 이름이 있으면 병종을 곁들인다. */
  const reserveName = (id: string): string => {
    const troop = reserves.find((r) => r.id === id)?.troop;
    const troopText = troop === undefined ? id : t(`troop.${troop}`);
    const name = unitName?.(id);
    return name === undefined ? troopText : `${name} · ${troopText}`;
  };
  const powers = session === null ? [] : powerOptions(session, playerSide, pendingPowers);
  const usedPowers = battleResult?.powersUsed?.filter((p) => p.side === playerSide) ?? [];
  /** 권능을 받을 부대의 이름. 칸을 앞에 붙인다. */
  const powerUnitName = (id: string): string => {
    const unit = displayUnits.find((u) => u.id === id);
    const troop = unit === undefined ? id : t(`troop.${unit.troop}`);
    const name = unitName?.(id) ?? troop;
    return unit === undefined ? name : `${unit.cell} ${name}`;
  };
  const duel = duelAt(timeline, timeMs);
  const aimed =
    powerPick === null || session === null || !hasAim(powerPick)
      ? NO_CELLS
      : powerTarget(shownUnits, powerPick.power, powerPick, battleBalance).cells;
  /** 다음 라운드에 걸어 둔 것과 듣지 않은 까닭(T173). 메뉴를 접은 휴대폰에서도 단추 위에 보인다. */
  const orderNotes = [
    ...pendingPowers.map((p) => t("ui.power.pending", { order: powerOrderText(p, powerUnitName) })),
    ...(pendingSubs.length > 0
      ? [t("ui.battle.pendingSubs", { n: pendingSubs.length })]
      : Object.keys(pendingMiddle).length > 0
        ? [t("ui.battle.pendingMiddle")]
        : []),
  ];
  const orderFailures = [
    ...lastPowerFailures.map((f) =>
      t("ui.power.failed", {
        power: t(`power.${f.order.power}`),
        why: t(`ui.power.fail.${f.reason}`),
      }),
    ),
    ...lastSubFailures.map((f) => t(`ui.battle.subFail.${f.reason}`)),
  ];
  const won = battleResult?.winner === playerSide;
  const shownSide = (side: Side): Side => (playerSide === "a" ? side : side === "a" ? "b" : "a");

  return (
    <div className={hudOpen && !finished ? "battle-screen drawer-open" : "battle-screen"}>
      {/* 끝난 전투에는 고를 것이 없다. 결과 창을 덮지 않게 메뉴를 접는다(T162). */}
      {!finished && (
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
      )}
      {/* 휴대폰: 메뉴를 열지 않고 배속을 바꾼다(T162). 넓은 화면은 아래 단추 셋이 늘 보인다. */}
      {!finished && !intervening && !powerOpen && (
        <button
          type="button"
          className="battle-quick-speed"
          aria-label={t("ui.battle.speedNext", { n: speed })}
          onClick={() => {
            setSpeed(nextSpeed(speed));
          }}
        >
          {t("ui.battle.speed", { n: speed })}
        </button>
      )}
      <div className="battle-hud">
        <div className="battle-hud-row">
          <span>{t("ui.battle.round", { current: Math.max(1, round), max: maxRounds })}</span>
          <div className="battle-progress">
            <div className="battle-progress-fill" style={{ width: `${progress * 100}%` }} />
          </div>
          <span>{t(`ui.battle.mode.${watchMode}`)}</span>
        </div>
        {nations.length > 0 && (
          <div className="battle-hud-row battle-nations small">
            <span className="dim">{t("ui.battle.nations")}</span>
            <NationTags nations={nations} />
          </div>
        )}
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
          <button type="button" disabled={finished} onClick={togglePause}>
            {phase === "playing" ? t("ui.battle.pause") : t("ui.battle.resume")}
          </button>
          {(["full", "highlight"] as WatchMode[]).map((m) => (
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
          <button
            type="button"
            disabled={finished}
            onClick={() => {
              setWatchMode("result");
            }}
          >
            {t("ui.battle.toResult")}
          </button>
          <button
            type="button"
            aria-expanded={intervening}
            onClick={() => {
              // 휴대폰에서는 서랍을 닫아 창이 적 쪽에 서게 한다. 고를 우리 부대를 가리지 않는다(T151).
              setHudOpen(false);
              if (intervening) closeIntervene();
              else openIntervene();
            }}
          >
            {t("ui.battle.intervene")}
          </button>
          {powers.length > 0 && (
            <button type="button" disabled={finished} onClick={openPowers}>
              {t("ui.power.button", { n: powersLeft(session!, playerSide, pendingPowers) })}
            </button>
          )}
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
          <span className="battle-subs">
            {t("ui.battle.subsLeft", {
              a: Math.min(subsRemaining(playerSide), reserves.length),
              b: subsRemaining(enemySide),
            })}
          </span>
        </div>
        {(pendingSubs.length > 0 || Object.keys(pendingMiddle).length > 0) && (
          <p className="battle-pending">{t("ui.battle.pendingNext")}</p>
        )}
        {pendingPowers.map((p) => (
          <p key={p.power} className="battle-pending battle-pending-power">
            {t("ui.power.pending", { order: powerOrderText(p, powerUnitName) })}
            <button
              type="button"
              onClick={() => {
                cancelPower(p.power);
              }}
            >
              {t("ui.power.cancel")}
            </button>
          </p>
        ))}
        {lastPowerFailures.length > 0 && (
          <ul className="battle-sub-failures">
            {lastPowerFailures.map((f) => (
              <li key={f.order.power}>
                {t("ui.power.failed", {
                  power: t(`power.${f.order.power}`),
                  why: t(`ui.power.fail.${f.reason}`),
                })}
              </li>
            ))}
          </ul>
        )}
        {lastSubFailures.length > 0 && (
          <ul className="battle-sub-failures">
            {lastSubFailures.map((f, i) => (
              <li key={`${f.reason}-${i}`}>{t(`ui.battle.subFail.${f.reason}`)}</li>
            ))}
          </ul>
        )}
      </div>

      {board !== null && !finished && (
        <BattleBoardPanel board={board}>
          {advice !== undefined && (
            <BattleAdviceBar
              advice={advice}
              reserve={reserveName(advice.inReserveId)}
              subsLeft={
                subsRemaining(playerSide) - pendingSubs.filter((s) => s.side === playerSide).length
              }
              onAccept={() => {
                acceptAdvice(advice.cell, advice.inReserveId);
              }}
              onDismiss={() => {
                dismissAdvice(advice.fallenId);
              }}
            />
          )}
          {(orderNotes.length > 0 || orderFailures.length > 0) && (
            <p className="battle-quick-notes" role="status">
              {orderNotes.length > 0 && <span className="gold">{orderNotes.join(" / ")}</span>}
              {orderFailures.length > 0 && <span className="red">{orderFailures.join(" / ")}</span>}
            </p>
          )}
          {/* 휴대폰: 메뉴를 열지 않고 권능과 교체를 고른다(T173). 넓은 화면은 위의 단추 줄이 늘 보인다. */}
          <div className="battle-quick-orders">
            <button type="button" aria-expanded={intervening} onClick={openIntervene}>
              {t("ui.battle.intervene")}
            </button>
            {powers.length > 0 && (
              <button type="button" aria-expanded={powerOpen} onClick={openPowers}>
                {t("ui.power.button", { n: powersLeft(session!, playerSide, pendingPowers) })}
              </button>
            )}
          </div>
        </BattleBoardPanel>
      )}

      <BattleCanvas
        units={displayUnits}
        backdrop={backdrop}
        {...(enemyCoat === undefined ? {} : { enemyCoat })}
        coats={coats}
        {...(heroes === undefined ? {} : { heroes })}
        {...(bossId === undefined ? {} : { bossId })}
        screenShake={screenShake}
        reduceFlash={reduceFlash}
        timeline={timeline}
        timeMs={timeMs}
        playing={phase === "playing" && !reading}
        pickMode={intervening || powerPick !== null}
        aimedCells={aimed}
        selectedCell={
          subTarget !== null
            ? { side: shownSide(subTarget.side), cell: subTarget.cell }
            : advice !== undefined
              ? { side: "a", cell: advice.cell }
              : null
        }
        onPickCell={(side, cell) => {
          if (powerOpen) aimPowerAt(side, cell);
          else selectSubTarget(side, cell);
        }}
        onFrame={(dt) => {
          if (tick(dt)) {
            onSceneEnded();
          }
        }}
      >
        <DuelStage
          timeline={timeline}
          timeMs={timeMs}
          units={displayUnits}
          backdrop={backdrop}
          {...(enemyCoat === undefined ? {} : { enemyCoat })}
          coats={coats}
          {...(heroes === undefined ? {} : { heroes })}
          screenShake={screenShake}
          reduceFlash={reduceFlash}
          hidden={intervening || powerOpen}
          textFor={(cue) =>
            duelText(cue, displayUnits, battleBalance.duel, {
              ...(generalName === undefined ? {} : { general: generalName }),
              ...(unitName === undefined ? {} : { unit: unitName }),
            })
          }
        >
          <button
            type="button"
            onClick={() => {
              skipDuel(false);
            }}
          >
            {t("ui.duelStage.skip")}
          </button>
          {duel !== undefined && duel.left > 0 && (
            <button
              type="button"
              onClick={() => {
                skipDuel(true);
              }}
            >
              {t("ui.duelStage.skipAll")}
            </button>
          )}
        </DuelStage>
      </BattleCanvas>

      {/* 멈춰 있는 까닭과 다시 트는 단추를 전장 위에 둔다(T151). 참모의 제안으로 멈춘 때는 제안이, 메뉴를 열면 그 안의 「재생」이 그 일을 한다. */}
      {phase === "paused" && !advicePaused && !hudOpen && (
        <button type="button" className="battle-paused" onClick={togglePause}>
          {t("ui.battle.pausedPlay")}
        </button>
      )}

      {powerOpen && session !== null && (
        <PowerPanel
          options={powers}
          left={powersLeft(session, playerSide, pendingPowers)}
          pick={powerPick}
          units={shownUnits}
          balance={battleBalance}
          unitName={powerUnitName}
          onPick={pickPower}
          onAim={aimPower}
          onUse={queuePower}
          onCancel={cancelPower}
          onClose={closePowers}
        />
      )}
      {intervening && session !== null && (
        <Win as="div" important className="battle-intervene" title={t("ui.battle.interveneTitle")}>
          <p>{t("ui.battle.interveneHint")}</p>
          <p className="battle-intervene-step">
            {noSwap !== undefined
              ? t(noSwap)
              : subTarget === null
                ? t("ui.battle.subPickTarget")
                : subTarget.outUnitId !== undefined
                  ? t("ui.battle.subTargetOut", { cell: subTarget.cell })
                  : t("ui.battle.subTargetEmpty", { cell: subTarget.cell })}
          </p>
          {noSwap === undefined && subTarget !== null && (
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
                    {t("ui.battle.subIn", { troop: reserveName(r.id) })}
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
            <ul className="middle-orders">
              {middleUnits.map((u) => (
                <li key={u.id}>
                  <span className="middle-unit">{middleName(u.id, u.cell)}</span>
                  {MIDDLE_DIRECTIVES.map((d) => {
                    const on = (pendingMiddle[u.cell] ?? "auto") === d;
                    return (
                      <button
                        key={d}
                        type="button"
                        className={on ? "active" : undefined}
                        aria-pressed={on}
                        onClick={() => {
                          queueMiddle(u.cell, d);
                        }}
                      >
                        {t(`ui.battle.middle.${d}`)}
                      </button>
                    );
                  })}
                </li>
              ))}
            </ul>
          </div>
          <button type="button" className="intervene-close" onClick={closeIntervene}>
            {t("ui.battle.interveneClose")}
          </button>
        </Win>
      )}

      {finished && battleResult !== undefined && (
        <Win
          as="aside"
          important
          className={won ? "battle-result victory" : "battle-result defeat"}
        >
          <h2 className="result-head">{won ? t("ui.result.victory") : t("ui.result.defeat")}</h2>
          <LostGenerals lost={lost} />
          <table className="table">
            <tbody>
              <tr>
                <th>{t("ui.result.reason")}</th>
                <td>
                  <WordText
                    text={t(endReasonKey(battleResult.reason))}
                    words={["rout", "gate", "boss"]}
                  />
                </td>
              </tr>
              <tr>
                <th>{t("ui.result.rounds")}</th>
                <td>
                  {t("ui.result.roundValue", { round: battleResult.endRound, max: maxRounds })}
                </td>
              </tr>
              {usedPowers.length > 0 && (
                <tr>
                  <th>{t("ui.power.used")}</th>
                  <td>
                    {usedPowers.map((p) => (
                      <div key={p.power}>{powerOrderText(p, powerUnitName)}</div>
                    ))}
                    {powerCost !== undefined && usedPowers.some((p) => p.power === "bloodPact") && (
                      <div className="tiny red">
                        {t("ui.power.costCoh", { n: -powerCost.cohesion })}
                      </div>
                    )}
                    {powerCost !== undefined && won && powerCost.threat > 0 && (
                      <div className="tiny red">
                        {t("ui.power.costThreat", { n: powerCost.threat })}
                      </div>
                    )}
                  </td>
                </tr>
              )}
              {earned.length > 0 && (
                <tr className="result-traditions">
                  <th>{t("ui.tradition.earned")}</th>
                  <td>
                    {earned.map((x) => (
                      <div key={x.name}>
                        <b className="gold">{x.name}</b> <span className="tiny">{x.units}</span>
                      </div>
                    ))}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {!won && session !== null && <LossReasonBox session={session} side={playerSide} />}
          {board !== null && <JudgeRows board={board} reason={battleResult.reason} />}
          {review !== null && (
            <BattleReviewPanel
              review={review}
              previous={lastNotes}
              {...(unitName === undefined ? {} : { unitName })}
            />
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
                    <td className={g.side === playerSide ? "red" : "gold"}>
                      {t(sideKey(g.side, playerSide))}
                      {lost.some((x) => x.id === g.generalId) && ` · ${t("ui.result.died")}`}
                    </td>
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
      <WordNote />
    </div>
  );
}
