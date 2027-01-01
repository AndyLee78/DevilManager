import { useMemo, useState } from "react";
import { nameText, t } from "@content/text";
import type { CellId, Side } from "@engine/battle/types";
import { deployView, type DeployView } from "@game/deployView";
import { duelForecast } from "@game/duelForecast";
import { isFinale } from "@game/finale";
import { assignFormation, TACTIC_IDS } from "@game/formation";
import { recommendFormation, type Recommendation } from "@game/recommendFormation";
import { expeditionOdds } from "@game/odds";
import { planHint } from "@game/planHint";
import { tacticAdvice, type TacticAdvice } from "@game/tacticAdvice";
import { deceptionReady, unlockedPowers } from "@game/powers";
import type { GameState, TacticId } from "@game/types";
import { FormationCanvas, type CanvasUnit } from "@render/formation/FormationCanvas";
import { moveFocus } from "@render/layout";
import { NationSwatch, NationTags } from "@ui/theme/NationTags";
import { playSound } from "@ui/audio/audio";
import { Win } from "@ui/theme/Win";
import { battleBackdrop, enemyCoat } from "./battleBackdrop";
import { campaignContent, useCampaignStore } from "./campaignStore";
import {
  cellOf,
  DEPLOY_TABS,
  ENEMY_PREFIX,
  enemySummary,
  enemyUnits,
  knownBossCell,
  place,
  sameShape,
  type Cells,
  type DeployTab,
  type Draft,
} from "./deployPanel";
import { abilityText, placeName } from "./format";
import { coatsOf, nationsOf } from "./nations";
import { relicName, relicShortText } from "./relic";
import { traditionName, traditionShortText } from "./tradition";
import { DuelStrip } from "./DuelStrip";
import type { ShownDuel } from "./duelPair";
import { HeroRoster } from "./HeroesPanels";
import { FinaleBanner } from "./FinaleBanner";
import { isTrial, trialOutlook } from "@game/trial";
import { BloodMark } from "./BloodMark";
import { TrialNote } from "./TrialNote";
import { FormationKeep } from "./FormationKeep";
import { PowerLoad } from "./PowerLoad";
import { RecommendNote } from "./RecommendNote";
import { PlanStep, TacticAdviceLines, TacticPanel, type TacticOption } from "./TacticPanel";
import { WordText } from "./Words";

/**
 * 원정 배치(2단계 T22). 우리 편 21칸만 고친다. 적 쪽은 deployView가 리포트에서 만든 것만 그린다:
 * 등급 3 이상은 실루엣, 아니면 안개.
 * 전장이 화면을 거의 다 쓰고, 아래 띠에 출전 수·적 요약·탭·전투 시작을 둔다. 탭(부대, 적 정보, 전술)은
 * 누를 때만 전장 오른쪽 적 진영 위에 겹쳐 연다. 우리 편 칸은 가리지 않는다.
 */

function EnemyInfo({
  game,
  view,
  fielded,
  advice,
}: {
  game: GameState;
  view: DeployView;
  /** 지금 칸에 세운 부대. 시련 던전(T147)의 판정은 이 부대들을 본다. */
  fielded: readonly string[];
  advice: TacticAdvice;
}) {
  const e = view.enemy;
  const nations = nationsOf(view.members ?? []);
  if (view.targetKind === "dungeon") {
    return (
      <>
        <div className="tiny dim">{t("ui.exp.dungeonNote")}</div>
        {isTrial(view.targetId, campaignContent()) && <TrialNote game={game} unitIds={fielded} />}
      </>
    );
  }
  const siege =
    view.targetKind === "prologue" ? (
      <div className="small gold">
        {t("ui.deploy.prologue")}
        <div className="tiny">{t("ui.deploy.prologueBoss")}</div>
      </div>
    ) : view.targetKind === "vanguard" ? (
      <div className="small gold">
        {t("ui.deploy.vanguard", { kingdom: placeName(view.targetId) })}
      </div>
    ) : view.targetKind === "coalition" && view.siege !== undefined ? (
      <div className="small gold">
        {t("ui.deploy.coalition", {
          kingdom: placeName(view.targetId),
          gate: view.siege.gateHp,
          wall: view.siege.wall,
        })}
        <NationTags nations={nations} />
        <div className="tiny dim">{t("ui.deploy.coalitionNote")}</div>
      </div>
    ) : view.targetKind === "heroes" && view.siege !== undefined ? (
      <div className="small gold">
        {t("ui.deploy.heroes", { gate: view.siege.gateHp, wall: view.siege.wall })}
        <div className="tiny dim">{t("ui.deploy.coalitionNote")}</div>
      </div>
    ) : view.targetKind === "rebellion" ? (
      <div className="small red">
        {t("ui.deploy.rebellion")}
        {view.rebels !== undefined && (
          <div className="tiny">
            {t("ui.deploy.rebels", {
              n: view.rebels.units,
              unrest: Math.round(view.rebels.unrest),
            })}
          </div>
        )}
      </div>
    ) : view.siege === undefined ? null : (
      <div className="small gold">
        {t("ui.deploy.siege", { gate: view.siege.gateHp, wall: view.siege.wall })}
        <div className="tiny dim">{t("ui.deploy.siegeNote")}</div>
      </div>
    );
  if (view.heroes !== undefined) {
    const known = e.kind === "silhouette" ? Object.values(e.cells).length : 0;
    return (
      <div className="small">
        {siege}
        <HeroRoster ids={view.heroes} />
        <div className={known > 0 ? "gold" : "dim"}>
          {known > 0 ? t("ui.heroes.cells", { n: e.level }) : t("ui.heroes.sumFog", { n: e.level })}
        </div>
        <div>{t("ui.heroes.tipText")}</div>
      </div>
    );
  }
  if (e.kind === "silhouette") {
    return (
      <div className="small">
        {siege}
        <div className="gold">
          <WordText text={t("ui.deploy.silhouette", { n: e.level })} words={["silhouette"]} />
        </div>
        <div>{t("ui.deploy.reserveCount", { n: e.reserveCount })}</div>
        {e.stale && <div className="tiny red">{t("ui.deploy.stale")}</div>}
      </div>
    );
  }
  return (
    <div className="small">
      {siege}
      <div className="dim">
        <WordText text={t("ui.deploy.fog", { n: e.level })} words={["fog", "intel"]} />
      </div>
      {e.usualTactic !== undefined && <TacticAdviceLines advice={advice} />}
      {e.list !== undefined && (
        <>
          <div className="tiny dim">{t("ui.deploy.list")}</div>
          <ul className="deploy-enemy-list tiny">
            {e.list.map((u, i) => (
              <li key={i}>
                {nations
                  .filter((n) => n.id === u.origin)
                  .map((n) => (
                    <span key={n.id}>
                      <NationSwatch coat={n.coat} />
                      {n.name} ·{" "}
                    </span>
                  ))}
                {t(`troop.${u.troop}`)}
                {u.name === "" ? "" : ` · ${nameText(u.name)}`}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** 휴대폰 세로 화면. campaign.css의 같은 조건과 함께 바꾼다. */
const PORTRAIT = "(max-width: 600px) and (min-height: 521px)";

function DeployBody({ game, view }: { game: GameState; view: DeployView }) {
  const fight = useCampaignStore((s) => s.fight);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const backdrop = battleBackdrop(view);
  const content = campaignContent();
  const coat = enemyCoat(view, content);
  const maxReserves = view.maxReserves;
  // 최종전(T109)은 작전을 고르는 첫 창이 떠 있는 동안 마지막 왕국의 깃발을 크게 보인다.
  const finale = view.targetKind === "kingdom" && isFinale(game, view.targetId, content);
  // 원정 없이 싸우는 전투는 원정 화면이 아니라 거점으로 돌아간다.
  const atHome =
    view.targetKind === "rebellion" ||
    view.targetKind === "vanguard" ||
    view.targetKind === "coalition" ||
    view.targetKind === "heroes";
  // 편성의 이력. 마지막이 지금 편성이고 첫째가 화면을 연 때의 편성이다(되돌리기, T63).
  const [history, setHistory] = useState<Draft[]>([
    { cells: view.formation.cells, reserves: view.formation.reserves },
  ]);
  const { cells, reserves } = history[history.length - 1]!;
  const change = (next: Draft) => {
    setHistory((h) => [...h, { cells: next.cells, reserves: next.reserves }]);
    setSelected(null);
    setNote(null);
  };
  const undo = () => {
    setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h));
    setSelected(null);
    setNote(null);
  };
  /** 방금 누른 추천 배치가 한 일(T95). 편성을 고치면 사라진다. */
  const [note, setNote] = useState<Recommendation | null>(null);
  const kept = useCampaignStore((s) => s.keptFormation);
  const keep = useCampaignStore((s) => s.keepFormation);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{ side: Side; cell: CellId } | null>(null);
  /** 결투 줄이 설명하는 칸: 마지막으로 가리키거나 누르거나 방향키로 간 칸. */
  const [look, setLook] = useState<CellId | undefined>(undefined);
  const [focus, setFocus] = useState<{ side: Side; cell: CellId }>({ side: "a", cell: "F4" });
  const [tab, setTab] = useState<DeployTab | "plan" | null>(
    // 작전부터 고른다(T92). 탈환전은 가진 부대가 적고 배치를 처음 배우는 싸움이라 건너뛴다.
    // 왕국 공성은 방금 야전에서 고른 작전을 잇는다(T152). 최종전은 깃발을 보이려고 그대로 연다.
    view.targetKind === "prologue" ||
      (view.targetKind === "kingdom" && view.siege !== undefined && !finale)
      ? null
      : "plan",
  );

  const [opening, setOpening] = useState(true);
  if (opening && tab !== "plan") setOpening(false);

  const byId = useMemo(() => new Map(view.pool.map((u) => [u.id, u])), [view.pool]);
  const fielded = Object.keys(cells).length;
  const ready = fielded === view.fieldSize && reserves.length <= maxReserves;

  const canvasUnits = useMemo(() => {
    const mine: CanvasUnit[] = (Object.keys(cells) as CellId[]).map((cell) => {
      const u = byId.get(cells[cell]!)!;
      return {
        id: u.id,
        side: "a",
        troop: u.troop,
        cell,
        hasGeneral: u.generalId !== undefined,
      };
    });
    const coats = view.members === undefined ? undefined : coatsOf(nationsOf(view.members));
    return [...mine, ...enemyUnits(view.enemy, coats)];
  }, [cells, byId, view.enemy, view.members]);

  const duels = useMemo(
    () => duelForecast(game, view, cells, content),
    [game, view, cells, content],
  );
  /** 「기만」으로 고른 칸(T126). 부대를 옮겨 겹침이 풀리거나 장전에서 빼면 듣지 않는다. */
  const [deceive, setDeceive] = useState<CellId | undefined>(undefined);
  const deceived =
    deceptionReady(game, content) && duels.some((d) => d.cell === deceive) ? deceive : undefined;
  const shownDuels = useMemo(
    () => duels.map((d): ShownDuel => (d.cell === deceived ? { ...d, mark: "deceived" } : d)),
    [duels, deceived],
  );
  const duelCells = useMemo(() => new Map(shownDuels.map((d) => [d.cell, d.mark])), [shownDuels]);
  const bossCell = knownBossCell(view);
  const seesCells = view.enemy.kind === "silhouette";
  const pointed = look ?? (selected === null ? undefined : cellOf(cells, selected));
  /** 이유 줄은 결투 줄 자리에 선다. 칸을 가리키면 그 칸의 결투가 먼저다. */
  const noted = note !== null && tab === null && pointed === undefined;
  /** 부대를 옮긴다. 겹침 칸이 늘면 겹침 소리가 놓는 소리를 대신한다(T86). */
  const move = (id: string, cell: CellId) => {
    const next = place(cells, reserves, id, cell);
    const more = duelForecast(game, view, next.cells, content).length > duels.length;
    playSound(more ? "sfx.deploy.overlap" : "sfx.deploy.drop");
    change(next);
  };

  const placeAt = (side: Side, cell: CellId) => {
    setFocus({ side, cell });
    setLook(cell);
    if (side !== "a") return;
    if (selected === null) {
      const occupant = cells[cell];
      if (occupant !== undefined) {
        setSelected(occupant);
        playSound("sfx.deploy.pick");
      }
      return;
    }
    move(selected, cell);
  };

  const toReserve = () => {
    if (selected === null || reserves.includes(selected)) return;
    if (reserves.length >= maxReserves) return;
    const next: Cells = { ...cells };
    const from = cellOf(next, selected);
    if (from !== undefined) delete next[from];
    change({ cells: next, reserves: [...reserves, selected] });
  };

  /** 이 편성으로 시련을 이기면 피가 깨어날 수 있는 장군(T147). */
  const trialReady = useMemo(
    () =>
      new Set<string | undefined>(
        view.targetKind === "dungeon" && isTrial(view.targetId, content)
          ? trialOutlook(game, Object.values(cells), content).ready.map((g) => g.id)
          : [],
      ),
    [game, view, cells, content],
  );
  const advice = useMemo(() => tacticAdvice(view, content), [view, content]);
  const hint = useMemo(() => planHint(view, cells, content), [view, cells, content]);
  // 원정의 야전에서만 본다. 공성과 방어전은 남은 부대와 성벽이 승부를 가른다.
  const odds = useMemo(
    () =>
      view.siege === undefined && (view.targetKind === "kingdom" || view.targetKind === "dungeon")
        ? expeditionOdds(
            game,
            { kind: view.targetKind, id: view.targetId },
            Object.values(cells),
            content,
          )
        : undefined,
    [game, view, cells, content],
  );
  const options = useMemo((): TacticOption[] => {
    // 전술을 보여 주는 서랍이 열렸을 때만 셈한다.
    if (tab !== "plan" && tab !== "tactic") return [];
    const units = game.player.units.filter((u) => byId.has(u.id));
    if (units.length < view.fieldSize) return [];
    return TACTIC_IDS.map((tactic) => {
      const f = assignFormation(units, tactic, content, { allowShort: true });
      return {
        tactic,
        cells: f.cells,
        current: sameShape(f.cells, cells),
        ...(seesCells ? { duels: duelForecast(game, view, f.cells, content) } : {}),
      };
    });
  }, [tab, game, view, content, byId, cells, seesCells]);

  // 권능 탭은 첫 권능이 열린 뒤에만 있다(T122).
  const tabs = DEPLOY_TABS.filter(
    (id) => id !== "power" || unlockedPowers(game, content).length > 0,
  );

  const applyTactic = (tactic: TacticId) => {
    const units = game.player.units.filter((u) => byId.has(u.id));
    if (units.length < view.fieldSize) return;
    change(assignFormation(units, tactic, content, { allowShort: true }));
  };

  const recommend = () => {
    const r = recommendFormation(game, view, cells, content);
    if (r === undefined) return;
    if (r.moved > 0) change(r.formation);
    setNote(r);
    setLook(undefined);
    setTab(null);
  };

  const where = (id: string): string => {
    const cell = cellOf(cells, id);
    if (cell !== undefined) return cell;
    if (reserves.includes(id)) return t("ui.deploy.reserves");
    return t("ui.deploy.bench");
  };
  const generalName = (id: string | undefined) =>
    id === undefined ? undefined : nameText(view.generals.find((g) => g.id === id)?.name);

  const fieldedText = t("ui.deploy.count", {
    n: fielded,
    max: view.fieldSize,
    r: reserves.length,
    rmax: maxReserves,
  });
  const canReserve =
    selected !== null && !reserves.includes(selected) && reserves.length < maxReserves;
  const selectedName = selected === null ? undefined : byId.get(selected)?.name;

  return (
    <div
      className="deploy-screen"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Escape" && tab !== null) {
          e.preventDefault();
          setTab(null);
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
            setLook(next);
          }
          return;
        }
        if (e.key === "Enter" && e.target === e.currentTarget) {
          e.preventDefault();
          placeAt(focus.side, focus.cell);
        }
      }}
    >
      <div className="deploy-stage">
        <FormationCanvas
          units={canvasUnits}
          backdrop={backdrop}
          enemyCoat={coat}
          hideEnemy
          {...(bossCell === undefined ? {} : { bossCell })}
          {...(view.enemy.kind === "fog" ? { fogSide: "b" as Side } : {})}
          interactive
          selectedId={selected}
          hover={hover}
          focus={focus}
          duelCells={duelCells}
          {...(view.targetKind === "heroes"
            ? { heroDuel: content.campaign.heroRaid.duelDamage }
            : {})}
          onHover={(at) => {
            setHover(at);
            setLook(at?.cell);
          }}
          onSelectUnit={(id) => {
            // 적 부대를 누르면 고르지는 않고 그 칸의 결투만 보인다.
            if (id.startsWith(ENEMY_PREFIX)) {
              setLook(id.slice(ENEMY_PREFIX.length) as CellId);
              return;
            }
            setLook(cellOf(cells, id));
            setSelected(id);
            playSound("sfx.deploy.pick");
          }}
          onPlace={placeAt}
          onDragDrop={(id, side, cell) => {
            if (id.startsWith(ENEMY_PREFIX) || side !== "a") return;
            move(id, cell);
            setFocus({ side, cell });
            setLook(cell);
          }}
        />
        {finale && opening && (
          <div className="deploy-finale">
            <FinaleBanner kingdomId={view.targetId} />
          </div>
        )}
        {noted && (
          <RecommendNote
            rec={note}
            stale={view.enemy.kind === "silhouette" && view.enemy.stale}
            onUndo={undo}
          />
        )}
        {seesCells && !noted && (
          <DuelStrip
            duels={shownDuels}
            cell={pointed}
            unitName={(id) => byId.get(id)?.name}
            stale={view.enemy.kind === "silhouette" && view.enemy.stale}
            {...(view.targetKind === "heroes"
              ? { heroDuel: content.campaign.heroRaid.duelDamage }
              : {})}
          />
        )}
        {tab !== null && (
          <Win as="aside" important title={t(`ui.deploy.tab.${tab}`)} className="deploy-drawer">
            <button
              type="button"
              className="deploy-drawer-close"
              onClick={() => {
                setTab(null);
              }}
            >
              {t("ui.drawer.close")}
            </button>
            {tab === "plan" && (
              <PlanStep
                advice={advice}
                hint={hint}
                odds={odds}
                options={options}
                onApply={(tactic) => {
                  applyTactic(tactic);
                  setTab(null);
                }}
                onSkip={() => {
                  setTab(null);
                }}
              />
            )}
            {tab === "units" && (
              <>
                <div className="tiny dim deploy-units-hint">{t("ui.deploy.hint")}</div>
                <div className="deploy-units">
                  {view.pool.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      className={selected === u.id ? "deploy-unit sel" : "deploy-unit"}
                      aria-pressed={selected === u.id}
                      onClick={() => {
                        const picked = selected !== u.id;
                        setSelected(picked ? u.id : null);
                        // 세로 화면은 서랍을 닫아야 전장의 칸이 커진다(T165). 이어서 칸을 누른다.
                        if (picked && window.matchMedia(PORTRAIT).matches) setTab(null);
                      }}
                    >
                      <span className="deploy-where">{where(u.id)}</span>
                      <span className="deploy-unit-name">{nameText(u.name)}</span>
                      <span className="tiny dim deploy-unit-stats">
                        {t(`troop.${u.troop}`)} · {abilityText(u.ability, u.gear)} ·{" "}
                        {Math.round(u.cohesion)}
                        {generalName(u.generalId) !== undefined && (
                          <span className="gold"> · {generalName(u.generalId)}</span>
                        )}
                      </span>
                      {u.traditions?.map((id, i) => (
                        <span
                          key={i}
                          className={`tiny deploy-unit-stats ${id === "grudge" ? "red" : "gold"}`}
                        >
                          {traditionName(id)} {traditionShortText(id, content)}
                        </span>
                      ))}
                      {u.blood !== undefined && (
                        <span className="tiny deploy-unit-stats">
                          <BloodMark trait={u.blood} effect />
                        </span>
                      )}
                      {trialReady.has(u.generalId) && (
                        <span className="tiny deploy-unit-stats blood-line">
                          <i className="blood-mark" aria-hidden="true" />{" "}
                          {t("ui.trial.card", {
                            p: Math.round(content.campaign.bloodline.chance * 100),
                          })}
                        </span>
                      )}
                      {u.relic !== undefined && (
                        <span className="tiny deploy-unit-stats relic-line">
                          <i className="relic-mark" aria-hidden="true" /> {relicName(u.relic)}{" "}
                          {relicShortText(u.relic, content)}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                <button type="button" disabled={!canReserve} onClick={toReserve}>
                  {t("ui.deploy.toReserve")}
                </button>
              </>
            )}
            {tab === "power" && (
              <PowerLoad
                game={game}
                deceive={{
                  duels: shownDuels,
                  seesCells,
                  chosen: deceived,
                  unitName: (id) => byId.get(id)?.name,
                  onChoose: setDeceive,
                }}
              />
            )}
            {tab === "enemy" && (
              <EnemyInfo game={game} view={view} fielded={Object.values(cells)} advice={advice} />
            )}
            {tab === "tactic" && (
              <>
                <FormationKeep
                  view={view}
                  draft={{ cells, reserves }}
                  kept={kept}
                  canUndo={history.length > 1}
                  onKeep={keep}
                  onLoad={change}
                  onUndo={undo}
                  onReset={() => {
                    change(history[0]!);
                  }}
                />
                <TacticPanel advice={advice} options={options} onApply={applyTactic} />
              </>
            )}
          </Win>
        )}
      </div>
      <div className="deploy-bar">
        <div className="deploy-bar-info">
          <div className="small">
            <span className="deploy-bar-title">
              {t(
                finale
                  ? "ui.finale.title"
                  : view.targetKind === "coalition"
                    ? "ui.coalition.defense"
                    : view.targetKind === "heroes"
                      ? "ui.heroes.defense"
                      : "ui.deploy.title",
              )}{" "}
              · {placeName(view.targetId)}
            </span>
            <span className={ready ? "" : "red"}>
              {fieldedText}
              {!ready && <span className="deploy-need"> · {t("ui.deploy.need")}</span>}
            </span>
          </div>
          <div className="small deploy-bar-enemy">
            {t("ui.deploy.enemy")}:{" "}
            <WordText text={enemySummary(view)} words={["fog", "silhouette"]} />
          </div>
        </div>
        <div className="deploy-bar-selected small">
          {selectedName === undefined ? (
            <span className="dim deploy-bar-hint">{t("ui.deploy.hintShort")}</span>
          ) : (
            <>
              <span className="gold">{t("ui.deploy.selected", { name: selectedName })}</span>
              <button type="button" disabled={!canReserve} onClick={toReserve}>
                {t("ui.deploy.toReserveShort")}
              </button>
            </>
          )}
        </div>
        <div className="deploy-bar-tabs" role="group">
          <button
            type="button"
            className="deploy-recommend"
            disabled={view.pool.length < view.fieldSize}
            onClick={recommend}
          >
            {t("ui.deploy.recommend")}
          </button>
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              className={tab === id ? "active" : ""}
              aria-pressed={tab === id}
              data-sfx="sfx.ui.tab"
              onClick={() => {
                setTab(tab === id ? null : id);
              }}
            >
              {t(`ui.deploy.tab.${id}`)}
            </button>
          ))}
        </div>
        <div className="deploy-bar-actions">
          {/* 탈환전(T49)은 이기기 전에 돌아갈 곳이 없다. */}
          {view.targetKind !== "prologue" && (
            <button
              type="button"
              onClick={() => {
                setScreen(atHome ? "keep" : "expedition");
              }}
            >
              {t(atHome ? "ui.deploy.backHq" : "ui.deploy.back")}
            </button>
          )}
          <button
            type="button"
            className="active deploy-fight"
            data-sfx="sfx.ui.confirm"
            disabled={!ready}
            onClick={() => {
              fight(cells, reserves, deceived);
            }}
          >
            {t("ui.deploy.fight")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DeployScreen({ game }: { game: GameState }) {
  const view = deployView(game, campaignContent());
  if (view === undefined) {
    return <div className="small dim">{t("ui.exp.none")}</div>;
  }
  return <DeployBody game={game} view={view} />;
}
