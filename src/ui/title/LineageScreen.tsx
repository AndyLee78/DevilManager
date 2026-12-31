import { useRef, useState, type KeyboardEvent } from "react";
import type { Content } from "@content/schema";
import { t } from "@content/text";
import { lineageDef, type LineageDef } from "@game/lineage";
import { lordPortraits } from "@game/portraits";
import type { LineageId } from "@game/types";
import { Portrait } from "@ui/theme/Portrait";
import { Win } from "@ui/theme/Win";
import "./lineage.css";

/**
 * 출신 선택(4단계 T37, 캠페인 도입 3절 1번). 네 혈족 카드에 시작 보정, 혈통 특성,
 * 「이 피를 나눈 땅」을 보인다. 기본 선택은 잿불(lineageDefault)이다.
 * 아래에서 군주의 얼굴을 고른다(T84). 혈족마다 7장이고 첫 장이 골라져 있다. 능력에는 영향이 없다.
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

/** 시작 단추에 초점을 주되 화면은 맨 위에 둔다. */
function focusStart(el: HTMLButtonElement | null) {
  el?.focus({ preventScroll: true });
}

/** 방향키가 옮기는 칸 수. 얼굴 고르기는 한 줄이라 위아래도 앞뒤로 움직인다. */
const STEP: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/** 군주의 얼굴. 라디오 묶음이라 Tab은 고른 얼굴로 들어오고 방향키로 바꾼다. */
function FacePicker({
  faces,
  sel,
  onSelect,
}: {
  faces: readonly string[];
  sel: string;
  onSelect: (id: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const step = STEP[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const next = (faces.indexOf(sel) + step + faces.length) % faces.length;
    onSelect(faces[next]!);
    row.current?.querySelectorAll("button")[next]?.focus();
  };
  return (
    <div className="lineage-lord">
      <div className="lineage-lord-big">
        <Portrait id={sel} size="lg" />
      </div>
      <div className="lineage-lord-pick">
        <b className="gold">{t("ui.lineage.face")}</b>
        <div className="tiny dim">{t("ui.lineage.faceNote")}</div>
        <div
          ref={row}
          className="lineage-faces"
          role="radiogroup"
          aria-label={t("ui.lineage.face")}
          onKeyDown={onKeyDown}
        >
          {faces.map((id, i) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === sel}
              aria-label={t("ui.lineage.faceN", { n: i + 1 })}
              tabIndex={id === sel ? 0 : -1}
              className={id === sel ? "lineage-face on" : "lineage-face"}
              onClick={() => {
                onSelect(id);
              }}
            >
              <Portrait id={id} size="md" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function LineageScreen({
  content,
  onPick,
  onBack,
}: {
  content: Content;
  onPick: (lineage: LineageId, portraitId: string) => void;
  onBack: () => void;
}) {
  const [sel, setSel] = useState<LineageId>(content.campaign.lineageDefault);
  const chosen = lineageDef(sel, content);
  // 혈족을 오가도 혈족마다 고른 얼굴을 기억한다.
  const [picked, setPicked] = useState<Partial<Record<LineageId, string>>>({});
  const faces = lordPortraits(sel, content);
  const face = picked[sel] ?? faces[0]!;
  return (
    <Win important className="lineage" title={t("ui.lineage.title")}>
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
      <FacePicker
        faces={faces}
        sel={face}
        onSelect={(id) => {
          setPicked({ ...picked, [sel]: id });
        }}
      />
      <div className="confirm-actions">
        <button
          type="button"
          // 초점이 화면을 끌어내리면 혈족 카드를 못 보고 시작하게 된다(T151).
          ref={focusStart}
          data-sfx="sfx.ui.confirm"
          onClick={() => {
            onPick(chosen.id, face);
          }}
        >
          {t("ui.lineage.confirm", { name: t(`lineage.${chosen.id}`) })}
        </button>
        <button type="button" data-sfx="sfx.ui.cancel" onClick={onBack}>
          {t("ui.lineage.back")}
        </button>
      </div>
    </Win>
  );
}
