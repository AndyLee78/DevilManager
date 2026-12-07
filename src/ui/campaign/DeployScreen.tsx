import { useMemo, useState } from "react";
import { nameText, t } from "@content/text";
import type { CellId, Side } from "@engine/battle/types";
import { deployView, type DeployView } from "@game/deployView";
import { assignFormation } from "@game/formation";
import type { GameState, TacticId } from "@game/types";
import { FormationCanvas, type CanvasUnit } from "@render/formation/FormationCanvas";
import { moveFocus } from "@render/layout";
import { useSettings } from "@ui/theme/settings";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { placeName } from "./format";

/**
 * 원정 배치(2단계 T22). 우리 편 21칸만 고친다. 적 쪽은 deployView가 리포트에서 만든 것만 그린다:
 * 등급 3 이상은 실루엣, 아니면 안개.
 */

type Cells = Partial<Record<CellId, string>>;

const ENEMY_PREFIX = "enemy-";
/** 출전 부대 수(구조 상수, AGENTS 규칙 4). */
function cellOf(cells: Cells, id: string): CellId | undefined {
  return (Object.keys(cells) as CellId[]).find((c) => cells[c] === id);
}

/** id를 cell에 둔다. 자리에 있던 부대는 id가 있던 자리(칸이나 예비, 또는 빠짐)로 바꿔 보낸다. */
function place(
  cells: Cells,
  reserves: string[],
  id: string,
  cell: CellId,
): { cells: Cells; reserves: string[] } {
  const next: Cells = { ...cells };
  let nextReserves = [...reserves];
  const from = cellOf(next, id);
  const occupant = next[cell];
  if (from !== undefined) delete next[from];
  const reserveAt = nextReserves.indexOf(id);
  if (reserveAt >= 0) nextReserves.splice(reserveAt, 1);
  next[cell] = id;
  if (occupant !== undefined && occupant !== id) {
    if (from !== undefined) next[from] = occupant;
    else if (reserveAt >= 0) nextReserves.splice(reserveAt, 0, occupant);
    else nextReserves = [...nextReserves, occupant];
  }
  return { cells: next, reserves: nextReserves };
}

function EnemyInfo({ view }: { view: DeployView }) {
  const e = view.enemy;
  if (view.targetKind === "dungeon") {
    return <div className="tiny dim">{t("ui.exp.dungeonNote")}</div>;
  }
  const siege =
    view.targetKind === "prologue" ? (
      <div className="small gold">
        {t("ui.deploy.prologue")}
        <div className="tiny">
          {t("ui.deploy.prologueBoss", {
            cell: campaignContent().campaign.prologue.army.bossCell,
          })}
        </div>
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
  if (e.kind === "silhouette") {
    return (
      <div className="small">
        {siege}
        <div className="gold">{t("ui.deploy.silhouette", { n: e.level })}</div>
        <div>{t("ui.deploy.reserveCount", { n: e.reserveCount })}</div>
        {e.stale && <div className="tiny red">{t("ui.deploy.stale")}</div>}
      </div>
    );
  }
  return (
    <div className="small">
      {siege}
      <div className="dim">{t("ui.deploy.fog", { n: e.level })}</div>
      {e.usualTactic !== undefined && (
        <div>{t("ui.deploy.usual", { tactic: t(`tactic.${e.usualTactic}`) })}</div>
      )}
      {e.list !== undefined && (
        <>
          <div className="tiny dim">{t("ui.deploy.list")}</div>
          <ul className="deploy-enemy-list tiny">
            {e.list.map((u, i) => (
              <li key={i}>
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

function DeployBody({ game, view }: { game: GameState; view: DeployView }) {
  const fight = useCampaignStore((s) => s.fight);
  const setScreen = useCampaignStore((s) => s.setScreen);
  const backdrop = useSettings((s) => s.backdrop);
  const content = campaignContent();
  const maxReserves = view.maxReserves;
  const [cells, setCells] = useState<Cells>(view.formation.cells);
  const [reserves, setReserves] = useState<string[]>(view.formation.reserves);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{ side: Side; cell: CellId } | null>(null);
  const [focus, setFocus] = useState<{ side: Side; cell: CellId }>({ side: "a", cell: "F4" });
  const [drawerOpen, setDrawerOpen] = useState(false);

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
    const e = view.enemy;
    const enemy: CanvasUnit[] =
      e.kind === "silhouette"
        ? (Object.keys(e.cells) as CellId[]).map((cell) => ({
            id: `${ENEMY_PREFIX}${cell}`,
            side: "b",
            troop: e.cells[cell]!.troop,
            cell,
            hasGeneral: false,
          }))
        : [];
    return [...mine, ...enemy];
  }, [cells, byId, view.enemy]);

  const placeAt = (side: Side, cell: CellId) => {
    setFocus({ side, cell });
    if (side !== "a") return;
    if (selected === null) {
      const occupant = cells[cell];
      if (occupant !== undefined) setSelected(occupant);
      return;
    }
    const r = place(cells, reserves, selected, cell);
    setCells(r.cells);
    setReserves(r.reserves);
    setSelected(null);
  };

  const toReserve = () => {
    if (selected === null || reserves.includes(selected)) return;
    if (reserves.length >= maxReserves) return;
    const next: Cells = { ...cells };
    const from = cellOf(next, selected);
    if (from !== undefined) delete next[from];
    setCells(next);
    setReserves([...reserves, selected]);
    setSelected(null);
  };

  const applyTactic = (tactic: TacticId) => {
    const units = game.player.units.filter((u) => byId.has(u.id));
    if (units.length < view.fieldSize) return;
    const f = assignFormation(units, tactic, content, { allowShort: true });
    setCells(f.cells);
    setReserves(f.reserves);
    setSelected(null);
  };

  const where = (id: string): string => {
    const cell = cellOf(cells, id);
    if (cell !== undefined) return cell;
    if (reserves.includes(id)) return t("ui.deploy.reserves");
    return t("ui.deploy.bench");
  };
  const generalName = (id: string | undefined) =>
    id === undefined ? undefined : nameText(view.generals.find((g) => g.id === id)?.name);

  return (
    <div
      className={
        drawerOpen ? "formation-screen deploy-screen drawer-open" : "formation-screen deploy-screen"
      }
      tabIndex={0}
      onKeyDown={(e) => {
        if (
          e.key === "ArrowLeft" ||
          e.key === "ArrowRight" ||
          e.key === "ArrowUp" ||
          e.key === "ArrowDown"
        ) {
          e.preventDefault();
          const next = moveFocus(focus.side, focus.cell, e.key);
          if (next !== null) setFocus({ side: focus.side, cell: next });
          return;
        }
        if (e.key === "Enter" && e.target === e.currentTarget) {
          e.preventDefault();
          placeAt(focus.side, focus.cell);
        }
      }}
    >
      <FormationCanvas
        units={canvasUnits}
        backdrop={backdrop}
        hideEnemy
        {...(view.enemy.kind === "fog" ? { fogSide: "b" as Side } : {})}
        interactive
        selectedId={selected}
        hover={hover}
        focus={focus}
        duelCells={new Set<CellId>()}
        onHover={setHover}
        onSelectUnit={(id) => {
          if (!id.startsWith(ENEMY_PREFIX)) setSelected(id);
        }}
        onPlace={placeAt}
        onDragDrop={(id, side, cell) => {
          if (id.startsWith(ENEMY_PREFIX) || side !== "a") return;
          const r = place(cells, reserves, id, cell);
          setCells(r.cells);
          setReserves(r.reserves);
          setSelected(null);
          setFocus({ side, cell });
        }}
      />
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
      <Win
        as="aside"
        title={`${t("ui.deploy.title")} · ${placeName(view.targetId)}`}
        className="formation-panel deploy-panel"
      >
        <div className="tiny dim">{t("ui.deploy.hint")}</div>
        <h3 className="win-sub-title">{t("ui.deploy.tactic")}</h3>
        <div className="deploy-tactics">
          {(Object.keys(content.tactics) as TacticId[]).map((tac) => (
            <button
              key={tac}
              type="button"
              onClick={() => {
                applyTactic(tac);
              }}
            >
              {t(`tactic.${tac}`)}
            </button>
          ))}
        </div>
        <h3 className="win-sub-title">
          {t("ui.exp.sortie")} {fielded} / {view.fieldSize} · {t("ui.deploy.reserves")}{" "}
          {reserves.length} / {maxReserves}
        </h3>
        <div className="menu deploy-units">
          {view.pool.map((u) => (
            <button
              key={u.id}
              type="button"
              className={selected === u.id ? "menu-item sel" : "menu-item"}
              aria-pressed={selected === u.id}
              onClick={() => {
                setSelected(selected === u.id ? null : u.id);
              }}
            >
              <span className="deploy-where">{where(u.id)}</span> {nameText(u.name)}{" "}
              <span className="tiny dim">
                {t(`troop.${u.troop}`)} · {Math.round(u.ability)} · {Math.round(u.cohesion)}
                {generalName(u.generalId) !== undefined && (
                  <span className="gold"> · {generalName(u.generalId)}</span>
                )}
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={
            selected === null || reserves.includes(selected) || reserves.length >= maxReserves
          }
          onClick={toReserve}
        >
          {t("ui.deploy.toReserve")}
        </button>
        <h3 className="win-sub-title">{t("ui.deploy.enemy")}</h3>
        <EnemyInfo view={view} />
        {!ready && <div className="tiny red">{t("ui.deploy.need")}</div>}
        <div className="confirm-actions">
          <button
            type="button"
            className="active"
            disabled={!ready}
            onClick={() => {
              fight(cells, reserves);
            }}
          >
            {t("ui.deploy.fight")}
          </button>
          {/* 탈환전(T49)은 이기기 전에 돌아갈 곳이 없다. */}
          {view.targetKind !== "prologue" && (
            <button
              type="button"
              onClick={() => {
                setScreen(view.targetKind === "rebellion" ? "hq" : "expedition");
              }}
            >
              {t(view.targetKind === "rebellion" ? "ui.deploy.backHq" : "ui.deploy.back")}
            </button>
          )}
        </div>
      </Win>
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
