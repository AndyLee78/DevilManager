import type { ReactNode } from "react";
import { nameText, t } from "@content/text";
import { reportDiff, type ListDiff, type Maybe, type Unknown } from "@game/reportDiff";
import type { Band, IntelReport } from "@game/types";
import { Win } from "@ui/theme/Win";
import { clockText } from "./format";

/** 지난 리포트와의 비교(T64). 리포트 두 장만 받는다. 왕국의 실제 상태는 받지 않는다. */

function UnknownText({ u }: { u: Unknown }) {
  return <span className="faint">{t(`ui.compare.unknown.${u.only}`)}</span>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="compare-row">
      <span className="dim">{label}</span> {children}
    </div>
  );
}

function Same() {
  return <span className="dim">{t("ui.compare.same")}</span>;
}

/** 알 수 없음, 변화 없음, 변화 목록 가운데 하나를 그린다. */
function Field<T>({
  label,
  field,
  empty,
  children,
}: {
  label: string;
  field: Maybe<T>;
  empty: (v: T) => boolean;
  children: (v: T) => ReactNode;
}) {
  return (
    <Row label={label}>
      {!field.known ? (
        <UnknownText u={field} />
      ) : empty(field.value) ? (
        <Same />
      ) : (
        children(field.value)
      )}
    </Row>
  );
}

const range = (b: Band) => t("ui.report.range", { lo: b[0], hi: b[1] - 1 });

const names = (list: readonly string[]) => list.map((n) => nameText(n)).join(", ");

function ListChanges({ d }: { d: ListDiff }) {
  return (
    <ul>
      {d.seen.length > 0 && <li>{t("ui.compare.seen", { list: names(d.seen) })}</li>}
      {d.unseen.length > 0 && <li>{t("ui.compare.unseen", { list: names(d.unseen) })}</li>}
      {d.trends.map((x, i) => (
        <li key={`${x.name}-${i}`}>
          {nameText(x.name)} {range(x.from)} →{" "}
          <span className={x.up ? "red" : "gold"}>{range(x.to)}</span>
        </li>
      ))}
    </ul>
  );
}

const noList = (d: ListDiff) =>
  d.seen.length === 0 && d.unseen.length === 0 && d.trends.length === 0;

export function ReportCompare({
  prev,
  report,
  past,
}: {
  prev: IntelReport | undefined;
  report: IntelReport;
  /** 지난 리포트의 자세한 내용. 펼쳐서 본다. */
  past?: ReactNode;
}) {
  if (prev === undefined) {
    return (
      <Win title={t("ui.compare.title")} className="report-compare">
        <div className="small dim">{t("ui.compare.first")}</div>
      </Win>
    );
  }
  const d = reportDiff(prev, report);
  return (
    <Win title={t("ui.compare.title")} className="report-compare">
      <div className="small">
        <div>
          {t("ui.compare.taken", { when: clockText(prev.takenAt), level: prev.takenLevel })} →{" "}
          <span className="gold">
            {t("ui.compare.taken", { when: clockText(report.takenAt), level: report.takenLevel })}
          </span>
        </div>
        {report.detected && <div className="red">{t("ui.compare.detected")}</div>}
        <Row label={t("ui.report.power")}>
          {d.power.changed ? (
            <span>
              {d.power.from} → <b>{d.power.to}</b>
            </span>
          ) : d.power.noisy ? (
            <span className="dim">{t("ui.compare.withinNoise")}</span>
          ) : (
            <Same />
          )}
        </Row>
        <Field label={t("ui.compare.troops")} field={d.troops} empty={(v) => v.length === 0}>
          {(v) =>
            v.map((x) => `${t(`troop.${x.troop}`)} ${String(x.from)} → ${String(x.to)}`).join(", ")
          }
        </Field>
        <Field label={t("ui.report.usualTactic")} field={d.tactic} empty={(v) => v.from === v.to}>
          {(v) => `${t(`tactic.${v.from}`)} → ${t(`tactic.${v.to}`)}`}
        </Field>
        <Field label={t("ui.compare.units")} field={d.units} empty={noList}>
          {(v) => <ListChanges d={v} />}
        </Field>
        <Field label={t("ui.compare.generals")} field={d.generals} empty={noList}>
          {(v) => <ListChanges d={v} />}
        </Field>
        <Field label={t("ui.compare.cells")} field={d.cells} empty={(v) => v.length === 0}>
          {(v) => v.join(", ")}
        </Field>
      </div>
      {past !== undefined && (
        <details className="small">
          <summary>{t("ui.compare.past")}</summary>
          {past}
        </details>
      )}
    </Win>
  );
}
