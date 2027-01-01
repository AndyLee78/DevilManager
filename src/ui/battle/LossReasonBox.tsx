import { useEffect, useState } from "react";
import { t } from "@content/text";
import type { BattleSession, Side } from "@engine/battle/types";
import { lossReason, type LossReason } from "@game/lossReason";
import { WordText } from "@ui/campaign/Words";

/** 진 까닭 하나와 다음에 할 일 하나(T175). 셈은 game/lossReason이 하고, 여기서는 그 갈래만 적는다. */

function keyOf(r: LossReason): string {
  return r.kind === "power" ? (r.lack ?? "power") : r.kind;
}

export function LossReasonLines({ reason }: { reason: LossReason | null }) {
  const params =
    reason?.kind === "formation" ? { tactic: t(`tactic.${reason.tactic}`) } : undefined;
  return (
    <div className="loss-reason">
      <h3 className="win-sub-title">{t("ui.loss.title")}</h3>
      {reason === null ? (
        <p className="small dim">{t("ui.loss.wait")}</p>
      ) : (
        <>
          <p>
            <WordText text={t(`ui.loss.why.${keyOf(reason)}`, params)} words={["cohesion"]} />
          </p>
          <p className="gold">{t(`ui.loss.next.${keyOf(reason)}`, params)}</p>
        </>
      )}
    </div>
  );
}

/** 결과 창을 먼저 그린 뒤에 셈한다. 느린 휴대폰에서도 「패배」가 늦게 뜨지 않는다. */
export function LossReasonBox({ session, side }: { session: BattleSession; side: Side }) {
  const [reason, setReason] = useState<LossReason | null>(null);
  useEffect(() => {
    const timer = setTimeout(
      () => setReason(lossReason(session.input, side, session.content)),
      SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [session, side]);
  return <LossReasonLines reason={reason} />;
}

/** 결과 창이 한 번 그려질 틈. */
const SETTLE_MS = 50;
