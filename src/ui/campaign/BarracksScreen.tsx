import { useRef, useState } from "react";
import { nameText, t } from "@content/text";
import type { StatId, TroopId } from "@engine/battle/types";
import { awayOnExpedition } from "@game/expeditionRoster";
import {
  barracksCapacity,
  CONSTRUCTION_KINDS,
  foundAbility,
  foundCost,
  drillLimit,
} from "@game/facilities";
import { jointActive } from "@game/season";
import type { DrillPolicy, GameState, UnitState } from "@game/types";
import { activeGenerals, canLead, isSlacking, troopRow } from "@game/generals";
import { assignCohesion } from "@game/traditions";
import { unitNeeds } from "@game/unitNeeds";
import { generalAbility, unitAbility } from "@game/units";
import { gearBonus } from "@game/workshop";
import { Portrait } from "@ui/theme/Portrait";
import { MenuItem, Win } from "@ui/theme/Win";
import { relicName } from "./relic";
import { RelicPicker } from "./RelicPicker";
import { AssignSleepNote, TraditionList } from "./TraditionList";
import { UnitHistoryView } from "./UnitHistoryView";
import { chronicleUnitNo } from "@game/chronicle";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { abilityText, money, placeName } from "./format";
import { BuildMenu } from "./BuildMenu";
import { SpendConfirm } from "./SpendConfirm";
import { WorkshopPanel } from "./WorkshopPanel";
import { Part, Parts } from "./Parts";
import { Word, WordText } from "./Words";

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
  const gear = gearBonus(game, unit.troop, content);
  const row = troopRow(unit, content);
  return (
    <Win title={nameText(unit.name)} className="barracks-detail">
      <div className="small barracks-meta">
        <div>
          {t(`troop.${unit.troop}`)} ·{" "}
          {t("ui.barracks.found", { found: Math.round(unit.foundStat), cap: Math.round(cap) })}
        </div>
        <div>
          <WordText
            text={t("ui.barracks.display", {
              n: abilityText(unitAbility(unit, content), gear),
              c: Math.round(unit.cohesion),
            })}
            words={["ability", "cohesion"]}
          />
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
              <td className="num">
                {Math.round(unit.stats[s] * 10) / 10}
                {gear > 0 && mains.has(s) && <span className="gold"> +{gear}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="tiny dim">
        {t("ui.barracks.mainNote")}
        {gear > 0 && ` · ${t("ui.barracks.gearNote", { n: gear })}`}
      </div>

      <RelicPicker game={game} unit={unit} />

      {unit.mercenary === undefined && (
        <>
          <h3 className="win-sub-title">{t("ui.tradition.title")}</h3>
          <TraditionList game={game} unit={unit} />
          <div className="tiny dim">
            {t("ui.tradition.note", { list: content.campaign.traditions.wake.join("·") })}
          </div>
        </>
      )}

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
      <div className="small">{t("ui.barracks.generalRow", { row: t(`row.${row}`) })}</div>
      <AssignSleepNote unit={unit} />
      <div className="menu barracks-menu">
        {activeGenerals(game.player.generals).map((g) => {
          const holder = game.player.units.find((u) => u.generalId === g.id);
          return (
            <MenuItem
              key={g.id}
              selected={unit.generalId === g.id}
              disabled={
                away || !canLead(g, content) || (holder !== undefined && isAway(game, holder.id))
              }
              onClick={() => {
                assignGeneral(unit.id, g.id);
              }}
            >
              <Portrait id={g.portraitId} />
              {t("ui.barracks.generalOption", {
                name: g.name,
                ability: Math.round(generalAbility(g, content)),
              })}
              <span className={g.naturalRow === row ? "tiny gold" : "tiny dim"}>
                {" "}
                ·{" "}
                {t(g.naturalRow === row ? "ui.barracks.rowFits" : "ui.barracks.rowDiffers", {
                  row: t(`row.${g.naturalRow}`),
                })}
              </span>
              {holder !== undefined && holder.id !== unit.id && (
                <span className="tiny dim">
                  {" "}
                  · {t("ui.barracks.onUnit", { unit: holder.name })}
                </span>
              )}
              {!canLead(g, content) && (
                <span className="tiny dim">
                  {" "}
                  · {t("ui.roster.hostage", { n: content.campaign.prince.hostageLeadAbove })}
                </span>
              )}
              {isSlacking(g, content) && (
                <span className="tiny red"> · {t("ui.roster.slacking")}</span>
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
        {t("ui.barracks.generalWarn", { n: assignCohesion(unit, content) })}
      </div>
      <SortieSwap game={game} unit={unit} />
      <details>
        <summary className="win-sub-title">{t("ui.history.title")}</summary>
        <UnitHistoryView chronicle={game.chronicle} no={chronicleUnitNo(game.chronicle, unit)} />
      </details>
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
      <BuildMenu game={game} kinds={CONSTRUCTION_KINDS} level={(k) => game.player.facilities[k]} />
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
  const reserves = game.player.formation.reserves;
  const poor = game.tribute < cost;
  const [asking, setAsking] = useState<TroopId | null>(null);
  const [made, setMade] = useState<{ troop: TroopId; cost: number; id: string } | null>(null);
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
      <div className="menu boxed barracks-menu">
        {content.troops.map((troop) => (
          <MenuItem
            key={troop.id}
            disabled={full || poor}
            onClick={() => {
              setMade(null);
              setAsking(troop.id);
            }}
          >
            {t(`troop.${troop.id}`)}
          </MenuItem>
        ))}
      </div>
      {asking !== null && (
        <SpendConfirm
          key={asking}
          summary={t("ui.barracks.foundAsk", { troop: t(`troop.${asking}`), cost })}
          note={t("ui.barracks.foundAfter", {
            now: money(game.tribute),
            left: money(game.tribute - cost),
          })}
          yes={t("ui.barracks.foundYes")}
          onYes={() => {
            if (found(asking)) {
              const id = useCampaignStore.getState().game?.player.units.at(-1)?.id ?? "";
              setMade({ troop: asking, cost, id });
            }
            setAsking(null);
          }}
          onNo={() => {
            setAsking(null);
          }}
        />
      )}
      {made !== null && (
        <div className="small gold" role="status">
          {t("ui.barracks.foundDone", { troop: t(`troop.${made.troop}`), cost: made.cost })}{" "}
          {reserves.includes(made.id)
            ? t("ui.barracks.foundReserve")
            : reserves.length >= content.balance.substitution.maxReserves &&
              t("ui.barracks.foundBench")}
        </div>
      )}
      {full && <div className="tiny red">{t("error.barracksFull")}</div>}
      {!full && poor && <div className="tiny red">{t("error.notEnoughTribute")}</div>}
    </>
  );
}

/** 부대 목록(T65): 이름, 병종, 연대, 장군, 상태. 능력과 한계, 훈련 효과는 상세 창에 있다. */
function UnitList({
  game,
  selected,
  onSelect,
}: {
  game: GameState;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const content = campaignContent();
  const [needOnly, setNeedOnly] = useState(false);
  // 주둔 부대는 원정에 나갈 수 없다. 목록에서 바로 보이게 한다(T152).
  const posted = new Map(
    Object.values(game.territories).flatMap((x) => x.garrison.map((id) => [id, x.kingdomId])),
  );
  const needs = unitNeeds(game, content);
  const needy = game.player.units.filter(
    (u) => needs.noGeneral.has(u.id) || needs.idleDrill.has(u.id),
  );
  const shown = needOnly ? needy : game.player.units;
  const used = game.player.units.filter((u) => u.drill !== null).length;
  const generalName = (id: string | undefined) =>
    id === undefined ? undefined : nameText(game.player.generals.find((g) => g.id === id)?.name);
  return (
    <Win
      title={t("ui.barracks.units")}
      sub={t("ui.barracks.slots", { used, max: drillLimit(game, content) })}
      className="barracks-list"
    >
      <div className="barracks-filter small">
        <button
          type="button"
          className={needOnly ? "active" : ""}
          aria-pressed={needOnly}
          onClick={() => {
            setNeedOnly(!needOnly);
          }}
        >
          {t("ui.barracks.needOnly", { n: needy.length })}
        </button>
        {needy.length > 0 && (
          <span className="tiny dim">
            {t("ui.barracks.needNote", {
              g: Math.min(needs.noGeneral.size, needs.freeGenerals),
              d: Math.min(needs.idleDrill.size, needs.freeDrills),
            })}
          </span>
        )}
      </div>
      {shown.length === 0 ? (
        <div className="small dim">{t("ui.barracks.needNone")}</div>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>{t("ui.barracks.col.unit")}</th>
              <th>{t("ui.barracks.col.troop")}</th>
              <th>
                <Word id="cohesion">{t("ui.barracks.col.cohesion")}</Word>
              </th>
              <th>{t("ui.barracks.col.general")}</th>
              <th>{t("ui.barracks.col.state")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => (
              <tr key={u.id} className={u.id === selected ? "sel" : ""}>
                <td>
                  <button
                    type="button"
                    className="link-button"
                    aria-pressed={u.id === selected}
                    onClick={() => {
                      onSelect(u.id);
                    }}
                  >
                    {nameText(u.name)}
                  </button>
                  {u.relic !== undefined && (
                    <div className="tiny relic-line">
                      <i className="relic-mark" aria-hidden="true" /> {relicName(u.relic)}
                    </div>
                  )}
                </td>
                <td>
                  <span
                    className="swatch"
                    style={{ background: `var(--${u.troop}, var(--bone))` }}
                  />
                  {t(`troop.${u.troop}`)}
                </td>
                <td>{Math.round(u.cohesion)}</td>
                <td>
                  {generalName(u.generalId) === undefined ? (
                    <span className="faint">—</span>
                  ) : (
                    <span className="gold">{generalName(u.generalId)}</span>
                  )}
                </td>
                <td className="tiny barracks-state">
                  {isAway(game, u.id) && <div className="red">{t("ui.barracks.away")}</div>}
                  {posted.has(u.id) && (
                    <div className="red">
                      {t("ui.barracks.garrison", { kingdom: placeName(posted.get(u.id)!) })}
                    </div>
                  )}
                  {u.drill !== null && <div className="gold">{t(`drill.${u.drill}`)}</div>}
                  {needs.noGeneral.has(u.id) && (
                    <div className="dim">{t("ui.barracks.need.noGeneral")}</div>
                  )}
                  {needs.idleDrill.has(u.id) && (
                    <div className="dim">{t("ui.barracks.need.idleDrill")}</div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Win>
  );
}

export function BarracksScreen({ game }: { game: GameState }) {
  const [selected, setSelected] = useState<string>(game.player.units[0]?.id ?? "");
  const root = useRef<HTMLDivElement>(null);
  // 휴대폰에서는 목록과 상세가 다른 탭이라 부대를 고르면 상세로 옮긴다.
  // 「시설과 창설」을 보다 나갔으면 다시 올 때도 거기부터 연다(T152).
  const [part, setOwn] = useState<string>(useCampaignStore.getState().barracksPart);
  const setPart = (id: string) => {
    setOwn(id);
    useCampaignStore.setState({ barracksPart: id === "build" ? "build" : "units" });
  };
  const unit = game.player.units.find((u) => u.id === selected);
  const select = (id: string) => {
    setSelected(id);
    setPart("detail");
    // 휴대폰은 탭 줄로, 900px 이하의 태블릿 폭은 목록 아래의 상세로 옮긴다.
    requestAnimationFrame(() => {
      const list = root.current?.querySelector<HTMLElement>(".barracks-list");
      const detail = root.current?.querySelector<HTMLElement>(".barracks-detail");
      if (list?.offsetParent === null) {
        root.current?.querySelector(".parts-tabs")?.scrollIntoView({ block: "start" });
      } else if (list && detail && detail.offsetTop > list.offsetTop) {
        detail.scrollIntoView({ block: "start" });
      }
    });
  };
  return (
    <div ref={root}>
      <Parts
        className="barracks"
        value={part}
        onChange={setPart}
        tabs={[
          { id: "units", label: t("ui.part.units") },
          { id: "detail", label: t("ui.part.detail") },
          { id: "build", label: t("ui.part.build") },
        ]}
      >
        <Part id="units">
          <UnitList game={game} selected={selected} onSelect={select} />
        </Part>
        <Part id="detail">
          {unit === undefined ? (
            <Win className="barracks-detail">{t("ui.barracks.select")}</Win>
          ) : (
            <UnitDetail game={game} unit={unit} />
          )}
        </Part>
        <Part id="build">
          <Win title={t("ui.barracks.buildTitle")} className="barracks-build">
            <FoundPanel game={game} />
            <FacilityPanel game={game} />
          </Win>
          <WorkshopPanel game={game} />
        </Part>
      </Parts>
    </div>
  );
}
