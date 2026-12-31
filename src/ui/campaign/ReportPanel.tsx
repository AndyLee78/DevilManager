import type { ReactNode } from "react";
import { nameText, t } from "@content/text";
import type { CellId, TroopId } from "@engine/battle/types";
import type {
  Band,
  IntelReport,
  ReportL1,
  ReportL2,
  ReportL3,
  ReportL4,
  ReportView,
} from "@game/types";
import { HEROES_ID } from "@game/heroParty";
import { COALITION_ID } from "@game/muster";
import { NationSwatch } from "@ui/theme/NationTags";
import { Portrait } from "@ui/theme/Portrait";
import { Win } from "@ui/theme/Win";
import { clockText } from "./format";
import { heroBands, heroJobText } from "./heroLook";
import { HeroRoster } from "./HeroesPanels";
import { nationsOf } from "./nations";
import { ReportCompare } from "./ReportCompare";
import { Part } from "./Parts";
import { Word } from "./Words";

/**
 * 리포트(2단계 T21). IntelReport(찍은 사진과 표시 등급)만 받아 등급별로 그린다(기획서 11.2절 표).
 * 왕국의 실제 상태(KingdomState)는 받지 않는다.
 */

const LANES = [1, 2, 3, 4, 5, 6, 7] as const;
const ROWS = ["F", "M", "B"] as const;
const MAX_LEVEL = 4;
const GAUGE_MAX = 10;

/** 숫자 비교로는 합 타입이 좁혀지지 않아 등급 가드를 둔다. */
type AtLeast2 = ReportL2 | ReportL3 | ReportL4;
type AtLeast3 = ReportL3 | ReportL4;

function hasL1(v: ReportView | undefined): v is ReportL1 | ReportL2 | ReportL3 | ReportL4 {
  return v !== undefined && v.level >= 1;
}

function hasL2(v: ReportView | undefined): v is ReportL2 | ReportL3 | ReportL4 {
  return v !== undefined && v.level >= 2;
}

function hasL3(v: ReportView | undefined): v is ReportL3 | ReportL4 {
  return v !== undefined && v.level >= 3;
}

function troopColor(troop: TroopId): string {
  return `var(--${troop}, var(--bone))`;
}

function Swatch({ troop }: { troop: TroopId }) {
  return <span className="swatch" style={{ background: troopColor(troop) }} />;
}

/** 등급 칸 4개. level까지 켜고, level 위로 taken까지는 낡은 빗금. */
export function GradeBoxes({ level, taken }: { level: number; taken?: number }) {
  const top = taken ?? level;
  return (
    <span className="grade" aria-label={String(level)}>
      {Array.from({ length: MAX_LEVEL }, (_, i) => {
        const n = i + 1;
        const cls = n <= level ? "on" : n <= top ? "stale" : "";
        return <i key={n} className={cls} />;
      })}
    </span>
  );
}

function PowerMeter({ gauge, noisy }: { gauge: number; noisy: boolean }) {
  const lo = Math.max(1, gauge - 1);
  const hi = Math.min(GAUGE_MAX, gauge + 1);
  return (
    <>
      <div className="meter">
        {Array.from({ length: GAUGE_MAX }, (_, i) => {
          const n = i + 1;
          const cls = noisy ? (n < lo ? "on" : n <= hi ? "maybe" : "") : n <= gauge ? "on" : "";
          return <i key={n} className={cls} />;
        })}
      </div>
      <div className="tiny dim">
        {noisy ? t("ui.report.powerNoisy", { lo, hi }) : t("ui.report.powerExact", { n: gauge })}
      </div>
    </>
  );
}

function range(b: Band): string {
  return t("ui.report.range", { lo: b[0], hi: b[1] - 1 });
}

/** 왼쪽: 등급 0~2 요약. */
function Summary({ view }: { view: ReportView | undefined }) {
  return (
    <>
      <div className="report-block">
        <div className="tiny dim">
          <Word id="power">{t("ui.report.power")}</Word>
        </div>
        {view === undefined ? (
          <div className="faint small">{t("ui.report.none")}</div>
        ) : (
          <PowerMeter gauge={view.powerGauge} noisy={view.level === 0} />
        )}
      </div>
      <div className="report-block small">
        {hasL1(view) ? (
          <>
            <div className="tiny dim">{t("ui.report.g1")}</div>
            <div>
              {(Object.entries(view.troopCounts) as [TroopId, number][]).map(([troop, n]) => (
                <span key={troop} className="troop-count">
                  <Swatch troop={troop} />
                  {t(`troop.${troop}`)}{" "}
                  {view.level === 1
                    ? t("ui.report.range", { lo: Math.max(0, n - 1), hi: n + 1 })
                    : n}
                </span>
              ))}
            </div>
            <div>
              {t("ui.report.treasury")}{" "}
              <span className="gold">{t(`treasury.${view.treasury}`)}</span>
            </div>
          </>
        ) : (
          <div className="faint">{t("ui.report.g1Locked")}</div>
        )}
      </div>
      <div className="report-block small">
        {hasL2(view) ? (
          <>
            <div className="tiny dim">{t("ui.report.g2")}</div>
            {t("ui.report.usualTactic")}{" "}
            <span className="gold">{t(`tactic.${view.usualTactic}`)}</span>
          </>
        ) : (
          <div className="faint">{t("ui.report.g2Locked")}</div>
        )}
      </div>
    </>
  );
}

/** 옆모습 대치 격자. 아군 쪽은 비우고, 적 쪽은 안개(등급 0~1). */
function FogGrid({ view, note }: { view: ReportView | undefined; note?: string }) {
  const counts = view !== undefined && view.level === 1 ? view.troopCounts : undefined;
  return (
    <div className="fog-wrap">
      <div className="fog-grid" aria-hidden="true">
        {LANES.map((lane) => (
          <div key={lane} className="fog-lane">
            <span className="fog-lane-no">{lane}</span>
            <span className="fog-ours" />
            <span className="fog-enemy" />
          </div>
        ))}
        <div className="fog-label">{t("ui.report.fog")}</div>
        {counts !== undefined && (
          <div className="fog-counts small">
            {Object.entries(counts).map(([troop, n]) => (
              <div key={troop}>
                <Swatch troop={troop as TroopId} />
                {t(`troop.${troop}`)} {t("ui.report.range", { lo: Math.max(0, n - 1), hi: n + 1 })}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="small dim center">
        {note ?? t(counts === undefined ? "ui.report.fog0" : "ui.report.fog1")}
      </div>
    </div>
  );
}

/** 연합군(T115)의 부대 앞에 붙는 나라 이름과 색. 왕국의 리포트에는 없다. */
function NationName({ id }: { id: string | undefined }) {
  if (id === undefined) return null;
  const n = nationsOf([id])[0]!;
  return (
    <span className="nation-tag tiny">
      <NationSwatch coat={n.coat} />
      {n.name}{" "}
    </span>
  );
}

function UnitTable({ view, cellOf }: { view: AtLeast2; cellOf?: Map<string, CellId> }) {
  return (
    <table className="table report-table">
      <thead>
        <tr>
          <th>{t("ui.report.col.cell")}</th>
          <th>{t("ui.report.col.troop")}</th>
          <th>{t("ui.report.col.unit")}</th>
          <th>{t("ui.report.col.cohesion")}</th>
        </tr>
      </thead>
      <tbody>
        {view.units.map((u, i) => (
          <tr key={`${u.name}-${i}`}>
            <td>{cellOf?.get(u.name) ?? <span className="faint">?</span>}</td>
            <td>
              <Swatch troop={u.troop} />
              {t(`troop.${u.troop}`)}
            </td>
            <td>
              <NationName id={u.origin} />
              {nameText(u.name)}
            </td>
            <td>{range(u.cohesionBand)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function GeneralList({ view }: { view: AtLeast2 }) {
  if (view.generals.length === 0) return null;
  return (
    <div className="small report-generals">
      <span className="dim">{t("ui.report.generals")}</span>{" "}
      {view.generals.map((g) => (
        <span key={g.name} className="general-chip">
          <Portrait id={g.portraitId} />
          <span className="gold">{nameText(g.name)}</span>{" "}
          <span className="tiny dim">{range(g.abilityBand)}</span>
        </span>
      ))}
    </div>
  );
}

/** 왕족(4단계 T38, 왕자는 T144): 등급 2~3은 성년 공주와 왕자의 나이와 성년 전 왕족의 예상 성년 해, 등급 4는 신상. */
function RoyalList({ view, takenYear }: { view: AtLeast2; takenYear: number }) {
  const minors = view.minorRoyals.map((n) => t("ui.report.minorYear", { year: takenYear + n }));
  return (
    <div className="small report-royals">
      <div>
        <span className="dim">{t("ui.report.princesses")}</span>{" "}
        {view.adultPrincesses.length === 0 && (
          <span className="dim">{t("ui.report.princessNone")}</span>
        )}
        {view.level === 4
          ? view.adultPrincesses.map((p) => (
              <span key={p.royalId} className="general-chip">
                <Portrait id={p.portraitId} />
                <span className="gold">{nameText(p.name)}</span>{" "}
                <span className="tiny">
                  {t("ui.report.princessAge", { n: p.age })} ·{" "}
                  {p.traits.map((x) => t(`trait.${x}`)).join("·")} · {t(`aura.${p.aura}`)} ·{" "}
                  {range(p.abilityBand)}
                </span>
              </span>
            ))
          : view.adultPrincesses.map((p) => (
              <span key={p.royalId} className="general-chip">
                {t("ui.report.princessAge", { n: p.age })}
              </span>
            ))}
      </div>
      {view.adultPrinces !== undefined && (
        <div>
          <span className="dim">{t("ui.report.princes")}</span>{" "}
          {view.adultPrinces.length === 0 && (
            <span className="dim">{t("ui.report.princessNone")}</span>
          )}
          {view.adultPrinces.map((p) => (
            <span key={p.royalId} className="general-chip">
              {"name" in p ? (
                <>
                  <Portrait id={p.portraitId} />
                  <span className="gold">{nameText(p.name)}</span>{" "}
                  <span className="tiny">
                    {t("ui.report.princessAge", { n: p.age })} ·{" "}
                    {p.traits.map((x) => t(`trait.${x}`)).join("·")} · {range(p.abilityBand)}
                  </span>
                </>
              ) : (
                t("ui.report.princessAge", { n: p.age })
              )}
            </span>
          ))}
        </div>
      )}
      {minors.length > 0 && (
        <div className="tiny dim">
          {t("ui.report.minors", { n: minors.length, list: minors.join(", ") })}
        </div>
      )}
    </div>
  );
}

/** 등급 3: 적 쪽 21칸의 실루엣 배치. 용사(T118)는 한 사람이라 한 명만 세우고 이름을 적는다. */
function SilhouetteGrid({ view, heroes = false }: { view: AtLeast3; heroes?: boolean }) {
  return (
    <div
      className={`silo-grid${heroes ? " silo-heroes" : ""}`}
      role="img"
      aria-label={t("ui.report.formationGrid")}
    >
      <div className="silo-head" />
      {ROWS.map((r) => (
        <div key={r} className="silo-head">
          {r}
        </div>
      ))}
      {LANES.map((lane) => (
        <SiloLane key={lane} lane={lane} view={view} heroes={heroes} />
      ))}
    </div>
  );
}

function SiloLane({ lane, view, heroes }: { lane: number; view: AtLeast3; heroes: boolean }) {
  return (
    <>
      <div className="silo-lane-no">{lane}</div>
      {ROWS.map((r) => {
        const cell = `${r}${lane}` as CellId;
        const c = view.cells[cell];
        return (
          <div key={cell} className={c?.hasGeneral === true ? "silo-cell general" : "silo-cell"}>
            {c !== undefined && (
              <>
                <span className="silo-figs">
                  {(heroes ? [0] : [0, 1, 2]).map((k) => (
                    <i key={k} style={{ borderBottomColor: troopColor(c.troop) }} />
                  ))}
                </span>
                {c.origin !== undefined && <NationSwatch coat={nationsOf([c.origin])[0]!.coat} />}
                <span className="silo-name tiny">{heroes ? nameText(c.unitName) : cell}</span>
              </>
            )}
          </div>
        );
      })}
    </>
  );
}

function Formation({
  report,
  past = false,
}: {
  report: IntelReport | undefined;
  /** 지난 리포트다. 늘 지금과 다를 수 있다고 적는다. */
  past?: boolean;
}) {
  const view = report?.snapshot;
  const shown = report?.level ?? 0;
  const royals = report?.kingdomId !== COALITION_ID;
  if (!hasL2(view)) {
    return (
      <Win title={t("ui.report.formation")} className="report-right">
        <FogGrid view={view} />
      </Win>
    );
  }
  if (!hasL3(view)) {
    return (
      <Win title={t("ui.report.formationList")} className="report-right">
        <UnitTable view={view} />
        <GeneralList view={view} />
        {royals && <RoyalList view={view} takenYear={report!.takenAt.year} />}
        <div className="small dim">{t("ui.report.listNote")}</div>
      </Win>
    );
  }
  const cellOf = new Map<string, CellId>();
  for (const [cell, c] of Object.entries(view.cells) as [CellId, { unitName: string }][]) {
    cellOf.set(c.unitName, cell);
  }
  const stale = past || shown < view.level || report?.detected === true;
  return (
    <Win title={t("ui.report.formationGrid")} className="report-right">
      <div className="report-grid-row">
        <SilhouetteGrid view={view} />
        <div className="report-grid-list">
          <UnitTable view={view} cellOf={cellOf} />
          <GeneralList view={view} />
          {royals && <RoyalList view={view} takenYear={report!.takenAt.year} />}
        </div>
      </div>
      <div className="small dim">
        {t("ui.report.gridNote", { n: view.reserveCount })} ·{" "}
        {stale ? <span className="red">{t("ui.report.gridStale")}</span> : t("ui.report.gridFresh")}
      </div>
      {view.level === 4 && <div className="small gold">{t("ui.report.exact")}</div>}
    </Win>
  );
}

/** 용사 파티의 칸(T118). 등급 3이 아니면 안개다. 누가 오는지는 왼쪽에 있다. */
function HeroCells({ report }: { report: IntelReport | undefined }) {
  const view = report?.snapshot;
  if (report === undefined || report.level < 3 || !hasL3(view)) {
    return (
      <Win title={t("ui.report.formation")} className="report-right">
        <FogGrid view={undefined} note={t("ui.heroes.fog")} />
      </Win>
    );
  }
  return (
    <Win title={t("ui.report.formationGrid")} className="report-right">
      <SilhouetteGrid view={view} heroes />
      <ul className="hero-cells small">
        {(Object.entries(view.cells) as [CellId, { unitName: string }][]).map(([cell, c]) => (
          <li key={cell}>
            <span className="gold">{cell}</span> {nameText(c.unitName)}{" "}
            <span className="dim">{heroJobText(c.unitName)}</span>
          </li>
        ))}
      </ul>
      <div className="small dim">{t("ui.report.gridFresh")}</div>
    </Win>
  );
}

export function ReportPanel({
  title,
  report,
  prev,
  actions,
  heroes,
}: {
  title: string;
  report: IntelReport | undefined;
  /** 같은 왕국의 바로 앞 리포트(T64). */
  prev?: IntelReport;
  actions?: ReactNode;
  /** 용사 파티의 리포트(T118)일 때 오는 용사의 id. */
  heroes?: readonly string[];
}) {
  const shown = report?.level ?? 0;
  return (
    <div className="report">
      <Part id="photo">
        <Win title={`${t("ui.report.photo")} · ${title}`} className="report-left">
          {report === undefined ? (
            <div className="small dim">{t("ui.report.none")}</div>
          ) : (
            <div className="small report-meta">
              <div>
                {t("ui.report.takenAt")} <span className="gold">{clockText(report.takenAt)}</span>
              </div>
              <div>
                {t("ui.report.takenLevel")} <GradeBoxes level={report.takenLevel} />{" "}
                <span className="gold">{report.takenLevel}</span>
              </div>
              <div>
                <Word id="intel">{t("ui.report.nowLevel")}</Word>{" "}
                <GradeBoxes level={shown} taken={report.takenLevel} />{" "}
                <span className="gold">{shown}</span>
              </div>
              {report.detected ? (
                <div className="tiny red">
                  {t(
                    report.kingdomId === COALITION_ID || report.kingdomId === HEROES_ID
                      ? "ui.coalition.detectedNote"
                      : "ui.report.detectedNote",
                  )}
                </div>
              ) : shown < report.takenLevel ? (
                <div className="tiny dim">{t("ui.report.stale")}</div>
              ) : null}
              {report.detected && <div className="stamp">{t("ui.report.detected")}</div>}
            </div>
          )}
          {heroes === undefined ? (
            <Summary view={report?.snapshot} />
          ) : (
            <div className="report-block">
              <HeroRoster ids={heroes} bands={heroBands(report)} />
              <div className="tiny dim">{t("ui.heroes.reportNote")}</div>
            </div>
          )}
          {actions}
        </Win>
      </Part>
      <Part id="formation">
        {heroes === undefined ? <Formation report={report} /> : <HeroCells report={report} />}
      </Part>
      {report !== undefined && heroes === undefined && (
        <Part id="compare">
          <ReportCompare
            prev={prev}
            report={report}
            {...(prev === undefined ? {} : { past: <Formation report={prev} past /> })}
          />
        </Part>
      )}
    </div>
  );
}
