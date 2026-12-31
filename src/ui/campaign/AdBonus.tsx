import { useState } from "react";
import { t } from "@content/text";
import { bonusOffer } from "@game/bonus";
import type { BonusKind, GameState } from "@game/types";
import { rewardedAds, type AdOutcome } from "@platform/ads";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { money } from "./format";

/**
 * 광고를 보고 덤을 받는 자리(T154, Q-088). 광고라는 것과 받을 양을 누르기 전에 적는다.
 * 광고가 없는 플랫폼이거나 받을 덤이 없으면 아무것도 그리지 않는다.
 */
export function AdBonus({ game, kind }: { game: GameState; kind: BonusKind }) {
  const watch = useCampaignStore((s) => s.watchForBonus);
  const [busy, setBusy] = useState(false);
  /** 방금 본 광고의 결과. 그 뒤 판이 바뀌면 보이지 않는다. */
  const [last, setLast] = useState<{ outcome: AdOutcome; n: number; game: GameState } | null>(null);
  if (!rewardedAds().available()) return null;
  const offer = bonusOffer(game, kind, campaignContent());
  const note = last !== null && last.game === game ? last : null;
  if (offer === undefined && note === null) return null;
  return (
    <div className="ad-bonus small">
      {note !== null && (
        <div className={note.outcome === "rewarded" ? "gold" : "dim"} role="status">
          {t(`ui.ad.${note.outcome}`, { n: money(note.n) })}
        </div>
      )}
      {offer !== undefined && (
        <>
          {note === null && <span>{t(`ui.ad.${kind}`, { n: offer.left })}</span>}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void watch(kind).then((outcome) => {
                setBusy(false);
                const now = useCampaignStore.getState().game;
                if (now !== null) setLast({ outcome, n: offer.amount, game: now });
              });
            }}
          >
            {t("ui.ad.watch", { n: money(offer.amount) })}
          </button>
        </>
      )}
    </div>
  );
}
