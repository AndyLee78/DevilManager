import { useState } from "react";
import type { Content } from "@content/schema";
import { t } from "@content/text";
import { lineageDef, type LineageDef } from "@game/lineage";
import type { LineageId } from "@game/types";
import { Win } from "@ui/theme/Win";
import "./lineage.css";

/**
 * 출신 선택(4단계 T37, 캠페인 도입 3절 1번). 네 혈족 카드에 시작 보정, 혈통 특성,
 * 「이 피를 나눈 땅」을 보인다. 기본 선택은 잿불(lineageDefault)이다.
 * 군주 초상과 도입 장면은 이후 작업이다.
 */

function startText(def: LineageDef): string[] {
  const s = def.start;
  const out: string[] = [];
  if (s.extraUnit !== undefined) {
    const troop = t(`troop.${s.extraUnit.troop}`);
    out.push(
      s.extraUnit.cohesion === undefined
        ? t("ui.lineage.extraUnit", { troop })
        : t("ui.lineage.extraUnitCohesion", { troop, n: s.extraUnit.cohesion }),
    );
  }
  if (s.barracks !== undefined) out.push(t("ui.lineage.barracks", { n: s.barracks }));
  if (s.freeFirstScout === true) out.push(t("ui.lineage.freeScout"));
  return out;
}

function profileText(def: LineageDef, content: Content): string {
  const troop = content.troops.find((x) => x.id === def.profileTroop);
  const mains = (troop?.mainStats ?? []).map((s) => t(`stat.${s}`));
  if (def.mainNeg) mains.push(t("ui.lineage.neg"));
  const p = content.campaign.lordProfile;
  return t("ui.lineage.profile", { stats: mains.join("·"), main: p.main, other: p.other });
}

function landsText(def: LineageDef, content: Content): string {
  const lands = content.kingdoms
    .filter((k) => k.cultures.includes(def.culture))
    .map((k) => t(`kingdom.${k.id}`));
  return lands.length === 0
    ? t("ui.lineage.landsNone")
    : t("ui.lineage.lands", { list: lands.join(", ") });
}

export function LineageScreen({
  content,
  onPick,
  onBack,
}: {
  content: Content;
  onPick: (lineage: LineageId) => void;
  onBack: () => void;
}) {
  const [sel, setSel] = useState<LineageId>(content.campaign.lineageDefault);
  const chosen = lineageDef(sel, content);
  return (
    <Win className="lineage" title={t("ui.lineage.title")}>
      <div className="small dim">{t("ui.lineage.lead")}</div>
      <div className="lineage-cards" role="radiogroup" aria-label={t("ui.lineage.title")}>
        {content.campaign.lineages.map((def) => (
          <button
            key={def.id}
            type="button"
            role="radio"
            aria-checked={def.id === sel}
            className={def.id === sel ? "lineage-card on" : "lineage-card"}
            onClick={() => {
              setSel(def.id);
            }}
          >
            <b className="gold">{t(`lineage.${def.id}`)}</b>
            <span className="tiny dim">{t(`lineage.${def.id}.lore`)}</span>
            <span className="small">
              {t("ui.lineage.start")}: {startText(def).join(" · ")}
            </span>
            <span className="small">
              {t("ui.lineage.trait")}: <span className="gold">{t(`trait.${def.trait}`)}</span>
            </span>
            <span className="tiny">{landsText(def, content)}</span>
            <span className="tiny dim">{profileText(def, content)}</span>
          </button>
        ))}
      </div>
      <div className="tiny dim">{t("ui.lineage.note")}</div>
      <div className="confirm-actions">
        <button
          type="button"
          autoFocus
          onClick={() => {
            onPick(chosen.id);
          }}
        >
          {t("ui.lineage.confirm", { name: t(`lineage.${chosen.id}`) })}
        </button>
        <button type="button" onClick={onBack}>
          {t("ui.lineage.back")}
        </button>
      </div>
    </Win>
  );
}
