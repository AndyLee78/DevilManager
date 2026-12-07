import { useState } from "react";
import { nameText, t } from "@content/text";
import type { StatId } from "@engine/battle/types";
import { awayOnExpedition } from "@game/expeditionRoster";
import {
  barracksCapacity,
  buildCost,
  buildError,
  CONSTRUCTION_KINDS,
  foundAbility,
  foundCost,
} from "@game/facilities";
import { drillLimit, jointActive } from "@game/season";
import type { DrillPolicy, GameState, UnitState } from "@game/types";
import { activeGenerals } from "@game/generals";
import { generalAbility, unitAbility } from "@game/units";
import { Portrait } from "@ui/theme/Portrait";
import { MenuItem, Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";

/**
 * 병영(2단계 T22): 부대 목록, 8능력, 훈련 방침, 장군 배속. 부대 창설은 3단계 T30.
 * 3단계 T34: 시설 건설(큰 결정 1회)과 정원을 이 화면에 모은다.
 */

const STATS: readonly StatId[] = ["hp", "def", "thr", "atk", "crit", "mind", "spd", "sup"];
const POLICIES: readonly DrillPolicy[] = ["front", "middle", "back", "formation", "joint"];
/** 방침마다 오르는 능력(기획서 8.1절 표). season.ts와 같은 표다. */
const DRILL_STATS: Record<DrillPolicy, readonly StatId[]> = {
  front: ["hp", "def", "thr"],
  middle: ["mind", "sup"],
  back: ["atk", "crit"],
  formation: [],
  joint: [],
};
/** 8능력 막대의 끝. 표시용 구조 상수. */
const STAT_BAR_MAX = 100;

function isAway(game: GameState, unitId: string): boolean {
  return awayOnExpedition(game, unitId);
}

function drillHint(policy: DrillPolicy): string {
  const g = campaignContent().campaign.growth;
  if (policy === "formation") return t("ui.barracks.drillCoh", { c: g.formationCohPerWeek });
  if (policy === "joint") {
    return t("ui.barracks.drillJoint", { c: g.jointCohPerWeek, s: g.jointStatPerWeek });
  }
  return t("ui.barracks.drillStat", {
    stats: DRILL_STATS[policy].map((s) => t(`stat.${s}`)).join("·"),
    s: g.drillStatPerWeek,
    c: g.drillCohPerWeek,
  });
}

function UnitDetail({ game, unit }: { game: GameState; unit: UnitState }) {
  const setDrill = useCampaignStore((s) => s.setDrill);
  const assignGeneral = useCampaignStore((s) => s.assignGeneral);
  const content = campaignContent();
  const cap = unit.foundStat + content.campaign.growth.capOverFound;
  const mains = new Set(content.troops.find((x) => x.id === unit.troop)!.mainStats);
  const used = game.player.units.filter((u) => u.drill !== null).length;
  const max = drillLimit(game, content);
  const full = unit.drill === null && used >= max;
  const away = isAway(game, unit.id);
  return (
    <Win title={nameText(unit.name)} className="barracks-detail">
      <div className="small barracks-meta">
        <div>
          {t(`troop.${unit.troop}`)} ·{" "}
          {t("ui.barracks.found", { found: Math.round(unit.foundStat), cap: Math.round(cap) })}
        </div>
        <div>
          {t("ui.barracks.display", {
            n: Math.round(unitAbility(unit, content)),
            c: Math.round(unit.cohesion),
          })}
        </div>
        {away && <div className="red">{t("ui.barracks.away")}</div>}
      </div>
      <table className="table stat-table">
        <tbody>
          {STATS.map((s) => (
            <tr key={s}>
              <td className={mains.has(s) ? "gold" : ""}>
                {t(`stat.${s}`)}
                {mains.has(s) ? " ◆" : ""}
              </td>
              <td>
                <span className="statbar">
                  <i
                    className={mains.has(s) ? "main" : ""}
                    style={{ width: `${Math.min(100, (unit.stats[s] / STAT_BAR_MAX) * 100)}%` }}
                  />
                </span>
              </td>
              <td className="num">{Math.round(unit.stats[s] * 10) / 10}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="tiny dim">{t("ui.barracks.mainNote")}</div>

      <h3 className="win-sub-title">{t("ui.barracks.drill")}</h3>
      <div className="menu barracks-menu">
        {POLICIES.map((p) => (
          <MenuItem
            key={p}
            selected={unit.drill === p}
            disabled={full}
            onClick={() => {
              setDrill(unit.id, p);
            }}
          >
            {t(`drill.${p}`)} <span className="tiny dim">{drillHint(p)}</span>
          </MenuItem>
        ))}
        <MenuItem
          selected={unit.drill === null}
          onClick={() => {
            setDrill(unit.id, null);
          }}
        >
          {t("drill.none")} <span className="tiny dim">{t("ui.barracks.drillNone")}</span>
        </MenuItem>
      </div>
      {full && <div className="tiny red">{t("ui.barracks.drillFull")}</div>}
      {unit.drill === "joint" && !jointActive(game).has(unit.id) && (
        <div className="tiny red">{t("ui.barracks.jointAlone")}</div>
      )}

      <h3 className="win-sub-title">{t("ui.barracks.general")}</h3>
      <div className="menu barracks-menu">
        {activeGenerals(game.player.generals).map((g) => {
          const holder = game.player.units.find((u) => u.generalId === g.id);
          return (
            <MenuItem
              key={g.id}
              selected={unit.generalId === g.id}
              disabled={away || (holder !== undefined && isAway(game, holder.id))}
              onClick={() => {
                assignGeneral(unit.id, g.id);
              }}
            >
              <Portrait id={g.portraitId} />
              {t("ui.barracks.generalOption", {
                name: g.name,
                ability: Math.round(generalAbility(g, content)),
              })}
              {holder !== undefined && holder.id !== unit.id && (
                <span className="tiny dim">
                  {" "}
                  · {t("ui.barracks.onUnit", { unit: holder.name })}
                </span>
              )}
            </MenuItem>
          );
        })}
        <MenuItem
          selected={unit.generalId === undefined}
          disabled={away}
          onClick={() => {
            assignGeneral(unit.id, null);
          }}
        >
          {t("ui.barracks.generalNone")}
        </MenuItem>
      </div>
      <div className="tiny dim">
        {t("ui.barracks.generalWarn", { n: content.campaign.roster.assignGeneralCoh })}
      </div>
      <SortieSwap game={game} unit={unit} />
    </Win>
  );
}

/** 출전 편성(5단계 T59): 편성 밖·예비대 부대를 출전 칸의 부대와 맞바꾼다. 칸 배치는 배치 화면에서 고친다. */
function SortieSwap({ game, unit }: { game: GameState; unit: UnitState }) {
  const swap = useCampaignStore((s) => s.swapSortie);
  const [out, setOut] = useState("");
  const f = game.player.formation;
  const fielded = Object.values(f.cells).filter((id): id is string => id !== undefined);
  const where = fielded.includes(unit.id)
    ? "fielded"
    : f.reserves.includes(unit.id)
      ? "reserve"
      : "bench";
  const options = game.player.units.filter(
    (u) => fielded.includes(u.id) && !isAway(game, u.id) && u.id !== unit.id,
  );
  return (
    <>
      <h3 className="win-sub-title">{t("ui.barracks.sortie")}</h3>
      <div className="small">{t(`ui.barracks.sortie.${where}`)}</div>
      {where !== "fielded" && !isAway(game, unit.id) && (
        <div className="small barracks-swap">
          <select
            value={out}
            onChange={(e) => {
              setOut(e.target.value);
            }}
          >
            <option value="">{t("ui.barracks.swapPick")}</option>
            {options.map((u) => (
              <option key={u.id} value={u.id}>
                {nameText(u.name)}
              </option>
            ))}
          </select>{" "}
          <button
            type="button"
            disabled={out === ""}
            onClick={() => {
              if (swap(unit.id, out)) setOut("");
            }}
          >
            {t("ui.barracks.swap")}
          </button>
        </div>
      )}
    </>
  );
}

/** 시설 건설(3단계 T30·T34). 큰 결정 1회, 다음 계절 완공. */
function FacilityPanel({ game }: { game: GameState }) {
  const build = useCampaignStore((s) => s.build);
  const content = campaignContent();
  const none = game.decisionsLeft <= 0;
  return (
    <>
      <h3 className="win-sub-title">
        {t("ui.barracks.facilities")}{" "}
        <span className="tiny dim">{t("ui.barracks.facilitiesSub")}</span>
      </h3>
      {game.construction !== null && (
        <div className="tiny gold">
          {t("ui.hq.waitBuild", { facility: t(`facility.${game.construction.kind}`) })}
        </div>
      )}
      <div className="menu barracks-menu">
        {CONSTRUCTION_KINDS.map((kind) => {
          const error = buildError(game, kind, content);
          return (
            <MenuItem
              key={kind}
              disabled={none || error !== undefined}
              onClick={() => {
                build(kind);
              }}
            >
              {t(`facility.${kind}`)}{" "}
              <span className="tiny dim">
                ·{" "}
                {t("ui.hq.buildHint", {
                  now: game.player.facilities[kind],
                  cost: buildCost(game, kind, content),
                })}
                {error !== undefined && error !== "notEnoughTribute" && ` · ${t(`error.${error}`)}`}
              </span>
            </MenuItem>
          );
        })}
      </div>
    </>
  );
}

/** 부대 창설(3단계 T30). 큰 결정이 아니다. */
function FoundPanel({ game }: { game: GameState }) {
  const found = useCampaignStore((s) => s.found);
  const content = campaignContent();
  const cap = barracksCapacity(game, content);
  const cost = foundCost(game, content);
  const full = game.player.units.length >= cap;
  const poor = game.tribute < cost;
  return (
    <>
      <h3 className="win-sub-title">
        {t("ui.barracks.foundTitle")}{" "}
        <span className="tiny dim">
          {t("ui.barracks.capacity", {
            n: game.player.units.length,
            cap,
            level: game.player.facilities.barracks,
          })}
        </span>
      </h3>
      <div className="tiny dim">
        {t("ui.barracks.foundHint", {
          cost,
          ability: foundAbility(game, content),
          c: content.campaign.facilities.foundCohesion,
        })}
      </div>
      <div className="menu barracks-menu">
        {content.troops.map((troop) => (
          <MenuItem
            key={troop.id}
            disabled={full || poor}
            onClick={() => {
              found(troop.id);
            }}
          >
            {t(`troop.${troop.id}`)}
          </MenuItem>
        ))}
      </div>
      {full && <div className="tiny red">{t("error.barracksFull")}</div>}
      {!full && poor && <div className="tiny red">{t("error.notEnoughTribute")}</div>}
    </>
  );
}

export function BarracksScreen({ game }: { game: GameState }) {
  const content = campaignContent();
  const [selected, setSelected] = useState<string>(game.player.units[0]?.id ?? "");
  const unit = game.player.units.find((u) => u.id === selected);
  const used = game.player.units.filter((u) => u.drill !== null).length;
  const generalName = (id: string | undefined) =>
    id === undefined ? undefined : nameText(game.player.generals.find((g) => g.id === id)?.name);
  return (
    <div className="barracks">
      <Win
        title={t("ui.barracks.units")}
        sub={t("ui.barracks.slots", { used, max: drillLimit(game, content) })}
        className="barracks-list"
      >
        <table className="table">
          <thead>
            <tr>
              <th>{t("ui.barracks.col.unit")}</th>
              <th>{t("ui.barracks.col.troop")}</th>
              <th>{t("ui.barracks.col.ability")}</th>
              <th>{t("ui.barracks.col.cap")}</th>
              <th>{t("ui.barracks.col.cohesion")}</th>
              <th>{t("ui.barracks.col.drill")}</th>
              <th>{t("ui.barracks.col.general")}</th>
            </tr>
          </thead>
          <tbody>
            {game.player.units.map((u) => (
              <tr key={u.id} className={u.id === selected ? "sel" : ""}>
                <td>
                  <button
                    type="button"
                    className="link-button"
                    aria-pressed={u.id === selected}
                    onClick={() => {
                      setSelected(u.id);
                    }}
                  >
                    {nameText(u.name)}
                  </button>
                  {isAway(game, u.id) && (
                    <span className="tiny red"> · {t("ui.barracks.away")}</span>
                  )}
                </td>
                <td>
                  <span
                    className="swatch"
                    style={{ background: `var(--${u.troop}, var(--bone))` }}
                  />
                  {t(`troop.${u.troop}`)}
                </td>
                <td>{Math.round(unitAbility(u, content))}</td>
                <td className="dim">
                  {Math.round(u.foundStat + content.campaign.growth.capOverFound)}
                </td>
                <td>{Math.round(u.cohesion)}</td>
                <td className={u.drill === null ? "faint" : "gold"}>
                  {u.drill === null ? "—" : t(`drill.${u.drill}`)}
                </td>
                <td>
                  {generalName(u.generalId) === undefined ? (
                    <span className="faint">—</span>
                  ) : (
                    <span className="gold">{generalName(u.generalId)}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <FoundPanel game={game} />
        <FacilityPanel game={game} />
      </Win>
      {unit === undefined ? (
        <Win className="barracks-detail">{t("ui.barracks.select")}</Win>
      ) : (
        <UnitDetail game={game} unit={unit} />
      )}
    </div>
  );
}
