import { t } from "@content/text";
import { Word, WordText } from "@ui/campaign/Words";
import { powerOrderText } from "./powerMenu";
import {
  sameNote,
  type BattleReview,
  type DuelRecord,
  type OutRecord,
  type ReviewNote,
  type SubRecord,
} from "./battleReview";

/**
 * 결과 화면의 전투 복기(T61). 요약 줄을 누르면 근거 기록이 그 자리에서 펼쳐진다.
 * 값은 battleReview가 만든 것만 그린다.
 */

type UnitName = (id: string, fallback: string) => string;

const DUEL_CLASS = { won: "gold", lost: "red", draw: "dim" } as const;

function DuelRow({ d, name }: { d: DuelRecord; name: UnitName }) {
  return (
    <li>
      <b>{d.cell}</b>{" "}
      <span className={DUEL_CLASS[d.result]}>
        {t(`ui.review.duel.${d.result}`)}
        {d.rout && (
          <>
            {" · "}
            <Word id="duelRout">{t("ui.review.duel.rout")}</Word>
          </>
        )}
        {d.deceived && ` · ${t("power.deception")}`}
      </span>
      <div className="tiny dim">
        {t("ui.review.duelLine", {
          our: name(d.ourUnit, t(`troop.${d.ourTroop}`)),
          ourLeft: Math.round(d.ourLeft),
          enemy: t(`troop.${d.enemyTroop}`),
          enemyLeft: Math.round(d.enemyLeft),
        })}
      </div>
    </li>
  );
}

function outText(o: OutRecord, name: UnitName): string {
  const troop = t(`troop.${o.troop}`);
  return t(`ui.review.out.${o.cause}`, {
    cell: o.cell,
    unit: o.unitId === undefined ? troop : name(o.unitId, troop),
  });
}

function subText(s: SubRecord, name: UnitName): string {
  const troop = t(`troop.${s.inTroop}`);
  return t("ui.review.sub", {
    cell: s.cell,
    unit: s.inUnit === undefined ? troop : name(s.inUnit, troop),
  });
}

function sideText(ours: boolean): string {
  return t(ours ? "ui.formation.side.a" : "ui.formation.side.b");
}

function noteText(n: ReviewNote): string {
  switch (n.kind) {
    case "duelWing":
      return t("ui.review.note.duelWing", {
        wing: t(`ui.review.wing.${n.wing}`),
        lost: n.lost,
        total: n.total,
      });
    case "firstOut":
      return t("ui.review.note.firstOut", { cell: n.cell, round: n.round });
    case "openLane":
      return t("ui.review.note.openLane", { lane: n.lane, n: n.hits });
  }
}

export function BattleReviewPanel({
  review,
  previous = [],
  unitName,
}: {
  review: BattleReview;
  /** 바로 앞 전투의 확인할 곳. 같은 자리는 한 줄로 줄인다(T157). */
  previous?: readonly ReviewNote[];
  /** 아군 부대의 표시 이름. 없으면 병종으로 부른다. */
  unitName?: (id: string) => string | undefined;
}) {
  const name: UnitName = (id, fallback) => unitName?.(id) ?? fallback;
  const { wings, firstOut, rounds, notes } = review;
  const isAgain = (n: ReviewNote) => previous.some((p) => sameNote(p, n));
  const fresh = notes.filter((n) => !isAgain(n));
  const again = notes.filter(isAgain);
  return (
    <div className="battle-review">
      <h3 className="win-sub-title">{t("ui.review.title")}</h3>
      {wings.length === 0 && <p className="small dim">{t("ui.review.noDuels")}</p>}
      {wings.map((w) => (
        <details key={w.wing}>
          <summary>
            {t("ui.review.wing", {
              wing: t(`ui.review.wing.${w.wing}`),
              from: w.lanes[0],
              to: w.lanes[1],
              n: w.duels.length,
            })}{" "}
            <span className={w.lost > w.won ? "red" : w.won > w.lost ? "gold" : "dim"}>
              {t("ui.review.tally", { won: w.won, lost: w.lost, draw: w.draw })}
            </span>
          </summary>
          <ul>
            {w.duels.map((d) => (
              <DuelRow key={d.cell} d={d} name={name} />
            ))}
          </ul>
        </details>
      ))}
      <p className="small">
        {firstOut === undefined ? (
          <span className="dim">{t("ui.review.noOut")}</span>
        ) : (
          <>
            {t("ui.review.firstOut", { round: firstOut.round })}{" "}
            <span className="red">
              <WordText
                text={firstOut.units.map((o) => outText(o, name)).join(", ")}
                words={["morale"]}
              />
            </span>
          </>
        )}
      </p>
      {rounds.length > 0 && (
        <details>
          <summary>{t("ui.review.rounds")}</summary>
          <ol className="review-rounds">
            {rounds.map((r) => (
              <li key={r.round}>
                <b>{t("ui.review.round", { n: r.round })}</b>
                <ul>
                  {r.subs.map((s) => (
                    <li key={`sub-${String(s.ours)}-${s.cell}`}>
                      {sideText(s.ours)} {subText(s, name)}
                    </li>
                  ))}
                  {r.powers.map((p) => (
                    <li key={p.power} className="gold">
                      {t("ui.power.title")}: {powerOrderText(p, (id) => name(id, id))}
                    </li>
                  ))}
                  {r.bypassed > 0 && (
                    <li>
                      <WordText
                        text={t("ui.review.bypass", {
                          lanes: r.bypassLanes.join(", "),
                          n: r.bypassed,
                        })}
                        words={["bypass"]}
                      />
                    </li>
                  )}
                  {r.outs.map((o) => (
                    <li key={`out-${String(o.ours)}-${o.cell}`} className={o.ours ? "red" : ""}>
                      {sideText(o.ours)} {outText(o, name)}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </details>
      )}
      {notes.length > 0 && (
        <>
          <h3 className="win-sub-title">{t("ui.review.next")}</h3>
          <ul className="small">
            {fresh.map((n) => (
              <li key={n.kind}>
                <WordText text={noteText(n)} words={["bypass"]} />
              </li>
            ))}
            {again.length > 0 && (
              <li className="dim">
                {t("ui.review.again", {
                  places: again
                    .map((n) =>
                      n.kind === "duelWing"
                        ? t("ui.review.again.duelWing", { wing: t(`ui.review.wing.${n.wing}`) })
                        : n.kind === "firstOut"
                          ? t("ui.review.again.firstOut", { cell: n.cell })
                          : t("ui.review.again.openLane", { lane: n.lane }),
                    )
                    .join(", "),
                })}
              </li>
            )}
          </ul>
        </>
      )}
    </div>
  );
}
