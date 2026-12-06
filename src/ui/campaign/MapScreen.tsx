import { useState } from "react";
import { t } from "@content/text";
import { mapView, type MapNodeView } from "@game/forecast";
import { detectChance, type ScoutMode } from "@game/intel";
import { scoutLimit } from "@game/levels";
import { awayOnExpedition } from "@game/expeditionRoster";
import { dungeonDef } from "@game/territory";
import type { GameState } from "@game/types";
import { garrisonOf, unrestFactors } from "@game/vassal";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { placeName } from "./format";
import { GradeBoxes } from "./ReportPanel";

/** 지도(2단계 T21): 노드와 길(주수), 고른 노드의 요약과 정찰·원정 버튼. */

type Pending = { kind: "scout"; mode: ScoutMode } | { kind: "declare" } | null;

function NodeButton({
  node,
  selected,
  onSelect,
}: {
  node: MapNodeView;
  selected: boolean;
  onSelect: () => void;
}) {
  const level = node.report?.level;
  return (
    <button
      type="button"
      className={`map-node map-node-${node.kind}${selected ? " active" : ""}${
        node.territory === undefined ? "" : ` map-node-${node.territory}`
      }`}
      style={{ left: `${node.x}%`, top: `${node.y}%` }}
      onClick={onSelect}
      aria-pressed={selected}
    >
      <span className="map-node-name">{placeName(node.id)}</span>
      {node.territory !== undefined && (
        <span className="map-node-territory tiny">{t(`territory.${node.territory}`)}</span>
      )}
      {node.kind === "kingdom" && node.territory !== "ruined" && (
        <span className="map-node-grade">
          <GradeBoxes level={level ?? 0} taken={node.report?.takenLevel} />
        </span>
      )}
      {node.pending !== undefined && <span className="map-node-flag">◎</span>}
    </button>
  );
}

function ScoutConfirm({ id, mode, onDone }: { id: string; mode: ScoutMode; onDone: () => void }) {
  const scout = useCampaignStore((s) => s.scout);
  const content = campaignContent();
  const spec = content.campaign.intel[mode];
  const result =
    mode === "scout"
      ? t("ui.scout.resultGain", {
          n: content.campaign.intel.scout.levelGain,
          max: content.campaign.intel.scout.maxLevel,
        })
      : t("ui.scout.resultSet", { n: content.campaign.intel.force.setLevel });
  return (
    <div className="confirm-box small">
      <div className="gold">
        {t("ui.scout.summary", {
          target: placeName(id),
          mode: t(`scout.mode.${mode}`),
          cost: spec.cost,
        })}
      </div>
      <div>
        {t("ui.scout.arrive", { a: spec.arriveWeeks[0], b: spec.arriveWeeks[1] })} · {result} ·{" "}
        <span className="red">
          {t("ui.scout.detect", { n: Math.round(detectChance(spec.detect, id, content) * 100) })}
        </span>
      </div>
      <div className="tiny dim">{t("ui.scout.note")}</div>
      <div className="confirm-actions">
        <button
          type="button"
          autoFocus
          onClick={() => {
            if (scout(id, mode)) onDone();
          }}
        >
          {t("ui.scout.confirm")}
        </button>
        <button type="button" onClick={onDone}>
          {t("ui.scout.cancel")}
        </button>
      </div>
    </div>
  );
}

function DeclareConfirm({
  node,
  game,
  onDone,
}: {
  node: MapNodeView;
  game: GameState;
  onDone: () => void;
}) {
  const declare = useCampaignStore((s) => s.declare);
  const content = campaignContent();
  const units = Object.keys(game.player.formation.cells).length;
  const reserves = game.player.formation.reserves.length;
  return (
    <div className="confirm-box small">
      <div className="gold">
        {t("ui.declare.summary", { target: placeName(node.id), n: units, r: reserves })}
      </div>
      <div>
        {t("ui.declare.route", {
          weeks: node.weeks,
          cost: content.campaign.economy.expeditionPerUnitWeek * units,
        })}
      </div>
      {node.kind === "kingdom" && (
        <div className="red">
          {t("ui.declare.reform", {
            p: Math.round(content.campaign.kingdomAi.reformOnDeclare * 100),
          })}
        </div>
      )}
      <div className="tiny dim">{t("ui.declare.sortie")}</div>
      <div className="confirm-actions">
        <button
          type="button"
          autoFocus
          onClick={() => {
            if (node.kind === "home") return;
            if (declare(node.kind, node.id)) onDone();
          }}
        >
          {t("ui.declare.confirm")}
        </button>
        <button type="button" onClick={onDone}>
          {t("ui.declare.cancel")}
        </button>
      </div>
    </div>
  );
}

/**
 * 속국의 불만과 주둔(3단계 T33). 주둔은 계절 방침이라 큰 결정을 쓰지 않는다.
 * 불만 요인 내역과 반란 확률까지 보이는 영지 화면은 T34.
 */
function GarrisonPanel({ kingdomId, game }: { kingdomId: string; game: GameState }) {
  const setGarrison = useCampaignStore((s) => s.setGarrison);
  const content = campaignContent();
  const t0 = game.territories[kingdomId]!;
  const max = content.campaign.conquest.maxGarrison;
  const [picked, setPicked] = useState<string[]>(t0.garrison);
  const unrest = t0.unrest ?? 0;
  const factors = unrestFactors(game, kingdomId, content);
  const elsewhere = (id: string) => {
    const w = garrisonOf(game, id);
    return w !== undefined && w !== kingdomId;
  };
  const changed =
    picked.length !== t0.garrison.length || picked.some((id) => !t0.garrison.includes(id));
  return (
    <div className="garrison-panel small">
      <div>
        {t("ui.map.unrest")} <span className={unrest >= 70 ? "red" : "gold"}>{unrest}</span> / 100 ·{" "}
        <span className="tiny dim">
          {t("ui.map.unrestNext", {
            n: factors.reduce((a, f) => a + f.amount, 0),
          })}
        </span>
      </div>
      <div className="unrest-bar">
        <span style={{ width: `${unrest}%` }} />
      </div>
      <div>
        {t("ui.map.garrison", { n: picked.length, max })}{" "}
        <span className="tiny dim">{t("ui.map.garrisonNote")}</span>
      </div>
      <div className="garrison-list">
        {game.player.units.map((u) => {
          const on = picked.includes(u.id);
          const blocked = awayOnExpedition(game, u.id) || elsewhere(u.id);
          return (
            <label key={u.id} className={blocked ? "dim" : undefined}>
              <input
                type="checkbox"
                checked={on}
                disabled={blocked || (!on && picked.length >= max)}
                onChange={() => {
                  setPicked(on ? picked.filter((x) => x !== u.id) : [...picked, u.id]);
                }}
              />{" "}
              {u.name}
            </label>
          );
        })}
      </div>
      <button
        type="button"
        disabled={!changed}
        onClick={() => {
          setGarrison(kingdomId, picked);
        }}
      >
        {t("ui.map.garrisonApply")}
      </button>
    </div>
  );
}

function Detail({ node, game }: { node: MapNodeView; game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const [pending, setPending] = useState<Pending>(null);
  const content = campaignContent();
  const noDecision = game.decisionsLeft <= 0;
  const expOpen = game.expedition !== null && game.expedition.phase !== "done";
  const scoutBusy = game.pendingScouts.length >= scoutLimit(game, content);
  const done = () => {
    setPending(null);
  };

  if (node.kind === "home") {
    return <div className="small dim">{t("ui.map.home")}</div>;
  }

  const kdef = content.kingdoms.find((k) => k.id === node.id);
  const ddef = dungeonDef(node.id, content);
  return (
    <div className="map-detail">
      <div className="map-detail-head">
        <span className="gold">{placeName(node.id)}</span>{" "}
        <span className="tiny dim">
          {kdef !== undefined &&
            `${t(`size.${kdef.size}`)} · ${kdef.cultures.map((c) => t(`culture.${c}`)).join("·")}`}
          {ddef !== undefined && t(`dungeon.kind.${ddef.kind}`)}
        </span>
      </div>
      <div className="small">{t("ui.map.route", { n: node.weeks })}</div>
      {ddef !== undefined && (
        <div className="small dim">
          {ddef.reward.tribute > 0 && t("dungeon.reward", { n: ddef.reward.tribute })}
          {ddef.targetKingdom !== undefined &&
            t("dungeon.supplyTarget", { kingdom: placeName(ddef.targetKingdom) })}
        </div>
      )}
      {node.kind === "kingdom" && (
        <div className="small">
          {t("ui.report.nowLevel")}{" "}
          <GradeBoxes level={node.report?.level ?? 0} taken={node.report?.takenLevel} />{" "}
          <span className="gold">{node.report?.level ?? 0}</span>
        </div>
      )}
      {node.pending !== undefined && (
        <div className="small gold">
          {t("ui.map.pending", { week: node.pending.arriveWeek + 1 })}
        </div>
      )}
      {node.foughtThisSeason && <div className="small red">{t("ui.map.fought")}</div>}
      {node.rewardedThisSeason && <div className="small dim">{t("ui.map.rewarded")}</div>}
      {node.locked !== undefined && <div className="small red">{t(`error.${node.locked}`)}</div>}
      {node.territory !== undefined && (
        <div className="small gold">{t(`ui.map.territory.${node.territory}`)}</div>
      )}
      {node.territory === "vassal" && (
        <GarrisonPanel key={node.id} kingdomId={node.id} game={game} />
      )}
      {node.territory === "ruined" && game.territories[node.id]?.remnantDungeonId !== undefined && (
        <div className="small red">{t("ui.map.remnantRisen")}</div>
      )}

      {pending === null && (
        <div className="map-actions">
          {node.kind === "kingdom" && (
            <>
              <button
                type="button"
                disabled={noDecision || scoutBusy || node.territory === "ruined"}
                onClick={() => {
                  setPending({ kind: "scout", mode: "scout" });
                }}
              >
                {t("scout.mode.scout")}
              </button>
              <button
                type="button"
                disabled={noDecision || scoutBusy || node.territory === "ruined"}
                onClick={() => {
                  setPending({ kind: "scout", mode: "force" });
                }}
              >
                {t("scout.mode.force")}
              </button>
            </>
          )}
          <button
            type="button"
            disabled={
              noDecision ||
              expOpen ||
              node.foughtThisSeason ||
              node.locked !== undefined ||
              node.territory !== undefined
            }
            onClick={() => {
              setPending({ kind: "declare" });
            }}
          >
            {t("ui.declare.title")}
          </button>
          {node.kind === "kingdom" && (
            <button
              type="button"
              onClick={() => {
                setScreen("report");
              }}
            >
              {t("ui.map.openReport")}
            </button>
          )}
        </div>
      )}
      {pending?.kind === "scout" && <ScoutConfirm id={node.id} mode={pending.mode} onDone={done} />}
      {pending?.kind === "declare" && <DeclareConfirm node={node} game={game} onDone={done} />}
    </div>
  );
}

export function MapScreen({ game }: { game: GameState }) {
  const selected = useCampaignStore((s) => s.selected);
  const select = useCampaignStore((s) => s.select);
  const view = mapView(game, campaignContent());
  const byId = new Map(view.nodes.map((n) => [n.id, n]));
  const node = selected === null ? undefined : byId.get(selected);
  return (
    <div className="map-screen">
      <Win title={t("ui.map.title")} className="map-win">
        <div className="map-field">
          <svg
            className="map-edges"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {view.edges.map((e) => {
              const a = byId.get(e.a)!;
              const b = byId.get(e.b)!;
              return <line key={`${e.a}-${e.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
            })}
          </svg>
          {view.edges.map((e) => {
            const a = byId.get(e.a)!;
            const b = byId.get(e.b)!;
            return (
              <span
                key={`w-${e.a}-${e.b}`}
                className="map-weeks tiny"
                style={{ left: `${(a.x + b.x) / 2}%`, top: `${(a.y + b.y) / 2}%` }}
              >
                {t("ui.map.weeks", { n: e.weeks })}
              </span>
            );
          })}
          {view.nodes.map((n) => (
            <NodeButton
              key={n.id}
              node={n}
              selected={n.id === selected}
              onSelect={() => {
                select(n.id);
              }}
            />
          ))}
        </div>
      </Win>
      <Win
        title={node === undefined ? t("ui.map.select") : placeName(node.id)}
        className="map-side"
      >
        {node !== undefined && <Detail key={node.id} node={node} game={game} />}
      </Win>
    </div>
  );
}
