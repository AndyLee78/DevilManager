import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "@content/text";
import { isFinale } from "@game/finale";
import { mapView, type MapNodeView, type MapView } from "@game/forecast";
import type { ScoutMode } from "@game/intel";
import { defaultSortie } from "@game/expedition";
import { openExpeditions } from "@game/expeditionRoster";
import { frontLimit, frontierOpen, scoutLimit } from "@game/levels";
import { lordAway, neglectStreak } from "@game/family";
import { expeditionOdds } from "@game/odds";
import { dungeonDef } from "@game/territory";
import type { GameState } from "@game/types";
import {
  MAP_H,
  MAP_W,
  PLAYER_FLAG,
  bakeMapTerrain,
  drawMapIcons,
  roadMidpoint,
  type MapIcon,
} from "@render/art/mapTerrain";
import type { Raster } from "@render/art/raster";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { CoalitionDetail } from "./CoalitionPanels";
import { HeroesDetail } from "./HeroesPanels";
import { declareBlock } from "./declareBlock";
import { placeName } from "./format";
import { FinaleBanner } from "./FinaleBanner";
import { GradeBoxes } from "./ReportPanel";
import { TrialNote } from "./TrialNote";
import { OddsLines } from "./OddsLine";
import { ScoutConfirm } from "./ScoutConfirm";

/**
 * 지도(2단계 T21): 노드와 길(주수), 고른 노드의 요약과 정찰·원정 버튼.
 * 3단계 T34: 도트 지형 위의 노드 그래프(기획서 24.1.1절, docs/style/retro-mockup.html 1장).
 * 지형과 노드 그림은 render/art/mapTerrain이 캔버스에 굽고, 이름표·주 수·불만 막대·선택은 DOM이다.
 */

type Pending = { kind: "scout"; mode: ScoutMode } | { kind: "declare" } | null;

function NodeButton({
  node,
  selected,
  front,
  onSelect,
}: {
  node: MapNodeView;
  selected: boolean;
  /** 이 노드로 나간 원정(전선)이 있다(5단계 T59). */
  front: boolean;
  onSelect: () => void;
}) {
  const level = node.report?.level;
  const ruled = node.territory !== undefined;
  return (
    <button
      type="button"
      className={`map-node map-node-${node.kind}${selected ? " active" : ""}${
        ruled ? ` map-node-${node.territory}` : ""
      }${node.locked !== undefined ? " locked" : ""}${node.remnantOf !== undefined ? " map-node-remnant" : ""}`}
      style={{ left: `${node.x}%`, top: `calc(${node.y}% - 3.4cqw)` }}
      onClick={onSelect}
      aria-pressed={selected}
    >
      <span className="map-node-hit" aria-hidden="true" />
      <span className="map-node-tag">
        {ruled && <i className="map-node-swatch" />}
        <span className="map-node-name">{placeName(node.id)}</span>
        {ruled && (
          <span className="map-node-territory">
            {" "}
            · {t(`territory.${node.puppet === true ? "puppet" : node.territory}`)}
          </span>
        )}
        {node.holder !== undefined && (
          <span className="map-node-territory">
            {" "}
            · {t("ui.map.holder", { kingdom: placeName(node.holder) })}
          </span>
        )}
        {node.ally === true && <span className="map-node-ally"> · {t("ui.pill.alliance")}</span>}
        {node.coalitionTarget === true && (
          <span className="map-node-war" title={t("ui.map.coalitionTarget")}>
            {" "}
            ⚑ {t("ui.pill.coalition")}
          </span>
        )}
        {node.heroTarget === true && (
          <span className="map-node-war" title={t("ui.heroes.mapTarget")}>
            {" "}
            ⚑ {t("ui.pill.heroes")}
          </span>
        )}
        {node.pending !== undefined && <span className="map-node-flag"> ◎</span>}
        {front && (
          <span className="map-node-front" title={t("ui.map.front")}>
            {" "}
            ⚔
          </span>
        )}
      </span>
      {node.kind === "kingdom" && !ruled && node.holder === undefined && (
        <span className="map-node-grade">
          <GradeBoxes level={level ?? 0} taken={node.report?.takenLevel} />
        </span>
      )}
      {node.unrest !== undefined && (
        <span className="unrest-bar map-node-unrest">
          <span style={{ width: `${node.unrest}%` }} />
        </span>
      )}
    </button>
  );
}

/** 지형은 노드·길이 바뀌지 않으니 한 번만 굽는다. */
let terrain: Raster | null = null;
function baseTerrain(): Raster {
  if (terrain === null) {
    const c = campaignContent();
    terrain = bakeMapTerrain(c.map.nodes, c.map.edges);
  }
  return terrain;
}

/** 노드 그림: 영지는 보라 깃발, 왕국은 소속색 깃발(T83), 정보 등급 0은 안개. */
function iconsOf(view: MapView): MapIcon[] {
  const content = campaignContent();
  const colors = new Map(content.kingdoms.map((k) => [k.id, k.colors]));
  const frontier = content.dungeons.filter((d) => d.kind === "frontier").map((d) => d.id);
  return view.nodes.map((n): MapIcon => {
    const at = { id: n.id, x: n.x, y: n.y };
    if (n.kind === "home") return { ...at, icon: "home" };
    if (n.kind === "kingdom") {
      if (n.territory === "ruined") return { ...at, icon: "ruined", flag: PLAYER_FLAG };
      if (n.territory === "vassal") return { ...at, icon: "castle", flag: PLAYER_FLAG };
      // 빼앗긴 땅에는 쥔 나라의 깃발이 선다(T114).
      if (n.holder !== undefined) return { ...at, icon: "ruined", flag: colors.get(n.holder)! };
      const flag = colors.get(n.id)!;
      return { ...at, icon: "castle", flag, fog: (n.report?.level ?? 0) === 0 };
    }
    if (n.remnantOf !== undefined) return { ...at, icon: "camp" };
    const def = dungeonDef(n.id, content);
    if (def?.kind === "supply") return { ...at, icon: "canal" };
    if (def?.kind === "trial") return { ...at, icon: "tomb" };
    return { ...at, icon: frontier.indexOf(n.id) % 2 === 0 ? "watch" : "cave" };
  });
}

function MapCanvas({ view }: { view: MapView }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const icons = iconsOf(view);
  const key = JSON.stringify(icons);
  const raster = useMemo(() => drawMapIcons(baseTerrain(), icons), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx == null) return;
    const img = ctx.createImageData(raster.width, raster.height);
    img.data.set(raster.data);
    ctx.putImageData(img, 0, 0);
  }, [raster]);
  return (
    <canvas ref={ref} className="map-canvas" width={MAP_W} height={MAP_H} aria-hidden="true" />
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
  const sortie = defaultSortie(game, content);
  const units = sortie?.units.length ?? 0;
  const reserves = sortie?.reserves.length ?? 0;
  const second = openExpeditions(game).length > 0;
  return (
    <div className="confirm-box small">
      {isFinale(game, node.id, content) && <FinaleBanner kingdomId={node.id} />}
      <div className="gold">
        {t("ui.declare.summary", { target: placeName(node.id), n: units, r: reserves })}
      </div>
      <div>
        {t("ui.declare.route", {
          weeks: node.weeks,
          cost: content.campaign.economy.expeditionPerUnitWeek * units,
        })}
      </div>
      {node.kind !== "home" && (
        <OddsLines
          odds={expeditionOdds(
            game,
            { kind: node.kind, id: node.id },
            sortie?.units ?? [],
            content,
          )}
          frontier={frontierOpen(game) && dungeonDef(node.id, content)?.kind !== "frontier"}
        />
      )}
      {node.kind === "kingdom" && (
        <div className="dim">
          {t("ui.declare.reform", {
            p: Math.round(content.campaign.kingdomAi.reformOnDeclare * 100),
          })}
        </div>
      )}
      {!lordAway(game) && neglectStreak(game, content, true) !== undefined && (
        <div className="red">
          {t("ui.declare.neglect", { drop: Math.abs(content.campaign.family.neglect) })}
        </div>
      )}
      <div className="tiny dim">{t(second ? "ui.declare.secondFront" : "ui.declare.sortie")}</div>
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
        <button
          type="button"
          onClick={() => {
            if (node.kind === "home") return;
            if (declare(node.kind, node.id, true)) onDone();
          }}
        >
          {t("ui.declare.go")}
        </button>
        <button type="button" onClick={onDone}>
          {t("ui.declare.cancel")}
        </button>
      </div>
    </div>
  );
}

function Detail({ node, game }: { node: MapNodeView; game: GameState }) {
  const setScreen = useCampaignStore((s) => s.setScreen);
  const [pending, setPending] = useState<Pending>(null);
  const content = campaignContent();
  const noDecision = game.decisionsLeft <= 0;
  const block = declareBlock(game, node.id, content);
  const gone = node.territory === "ruined" || node.holder !== undefined;
  const scoutBusy = game.pendingScouts.length >= scoutLimit(game, content);
  const done = () => {
    setPending(null);
  };

  if (node.kind === "home") {
    return (
      <div className="map-detail">
        <div className="small dim">{t("ui.map.home")}</div>
        {node.heroTarget === true && <HeroesDetail game={game} />}
      </div>
    );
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
      {ddef?.kind === "trial" && (
        <TrialNote game={game} unitIds={defaultSortie(game, content)?.units ?? []} />
      )}
      {node.kind === "kingdom" && node.holder === undefined && (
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
      {node.holder !== undefined && (
        <div className="small gold">{t("ui.map.holder", { kingdom: placeName(node.holder) })}</div>
      )}
      {node.locked !== undefined && (
        <div className={`small ${node.ally === true ? "green" : "red"}`}>
          {t(`error.${node.locked}`)}
        </div>
      )}
      {node.territory !== undefined && (
        <div className="small gold">
          {t(`ui.map.territory.${node.puppet === true ? "puppet" : node.territory}`)}
        </div>
      )}
      {node.coalitionTarget === true && <CoalitionDetail game={game} />}
      {node.territory === "vassal" && (
        <div className="small">
          {t("ui.map.unrest")} <span className="gold">{node.unrest ?? 0}</span> / 100 ·{" "}
          {t("ui.map.garrison", {
            n: node.garrison ?? 0,
            max: content.campaign.conquest.maxGarrison,
          })}
          <div className="unrest-bar">
            <span style={{ width: `${node.unrest ?? 0}%` }} />
          </div>
        </div>
      )}
      {node.territory !== undefined && (
        <div className="map-actions">
          <button
            type="button"
            onClick={() => {
              setScreen("territory");
            }}
          >
            {t("ui.camp.nav.territory")}
          </button>
        </div>
      )}
      {node.territory === "ruined" && game.territories[node.id]?.remnantDungeonId !== undefined && (
        <div className="small red">{t("ui.map.remnantRisen")}</div>
      )}

      {pending === null &&
        block !== undefined &&
        node.locked === undefined &&
        node.territory === undefined &&
        !node.foughtThisSeason && <div className="small red">{t(block)}</div>}
      {pending === null && (
        <div className="map-actions">
          {node.kind === "kingdom" && (
            <>
              <button
                type="button"
                disabled={noDecision || scoutBusy || gone}
                onClick={() => {
                  setPending({ kind: "scout", mode: "scout" });
                }}
              >
                {t("scout.mode.scout")}
              </button>
              <button
                type="button"
                disabled={noDecision || scoutBusy || gone}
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
              block !== undefined ||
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
  const fronts = new Set(openExpeditions(game).map((e) => e.targetId));
  // 휴대폰 세로에서는 지도가 창보다 넓다(T101). 열 때 고른 곳, 없으면 본거지를 가운데 둔다.
  const scroller = useRef<HTMLDivElement>(null);
  const focusX = (node ?? view.nodes.find((n) => n.kind === "home"))?.x ?? 0;
  useEffect(() => {
    const el = scroller.current;
    if (el !== null) el.scrollLeft = (el.scrollWidth * focusX) / 100 - el.clientWidth / 2;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 창이 낮으면 설명이 지도 아래로 밀려나 있으므로 고르면 보이는 데까지 내린다(T101, T151).
  const showDetail = () => {
    requestAnimationFrame(() => {
      scroller.current
        ?.closest(".map-screen")
        ?.querySelector(".map-side")
        ?.scrollIntoView({ block: "nearest" });
    });
  };
  const jumped = useCampaignStore((s) => s.jumped);
  useEffect(() => {
    if (jumped && selected !== null) showDetail();
  }, [jumped, selected]);
  return (
    <div className="map-screen">
      <Win
        title={t("ui.map.title")}
        sub={t("ui.hq.fronts", { n: fronts.size, max: frontLimit(game, campaignContent()) })}
        className="map-win"
      >
        <div className="map-scroll" ref={scroller}>
          <div className="map-field">
            <MapCanvas view={view} />
            {view.edges.map((e) => {
              const a = byId.get(e.a)!;
              const b = byId.get(e.b)!;
              const m = roadMidpoint(a, b);
              return (
                <span
                  key={`w-${e.a}-${e.b}`}
                  className="map-weeks"
                  style={{ left: `${m.x}%`, top: `${m.y}%` }}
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
                front={fronts.has(n.id)}
                onSelect={() => {
                  select(n.id);
                  showDetail();
                }}
              />
            ))}
          </div>
        </div>
      </Win>
      <Win
        title={node === undefined ? t("ui.map.select") : placeName(node.id)}
        important
        className={node === undefined ? "map-side empty" : "map-side"}
      >
        {node !== undefined && <Detail key={node.id} node={node} game={game} />}
      </Win>
    </div>
  );
}
