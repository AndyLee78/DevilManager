import { useEffect } from "react";
import { t } from "@content/text";
import { rankUnlocks, type RankUnlock } from "@game/levels";
import { Portrait } from "@ui/theme/Portrait";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";

/**
 * 등급 상승 의식(3단계 T34): 짧은 의식 화면과 「새로 열린 것」 목록.
 * 계절 끝에 등급이 오르면 캠페인 화면 위에 뜨고, 받들면(Enter·Esc·버튼) 닫힌다.
 */

function unlockText(u: RankUnlock): string {
  if ("from" in u) return t(`unlock.${u.kind}`, { from: u.from, to: u.to });
  if (u.kind === "kingdomSize") return t("unlock.kingdomSize", { size: t(`size.${u.size}`) });
  if (u.kind === "power") return t("unlock.power", { power: t(`power.${u.power}`) });
  return t(`unlock.${u.kind}`);
}

export function RankUpCeremony() {
  const rankUp = useCampaignStore((s) => s.rankUp);
  const dismiss = useCampaignStore((s) => s.dismissRankUp);
  const lord = useCampaignStore((s) => s.game?.lord);
  useEffect(() => {
    if (rankUp === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [rankUp, dismiss]);
  if (rankUp === null || lord === undefined) return null;
  const list = rankUnlocks(rankUp.from, rankUp.to, lord.lineage, campaignContent());
  return (
    <div className="rankup-veil" role="dialog" aria-modal="true" aria-labelledby="rankup-title">
      <Win important className="rankup" title={<span id="rankup-title">{t("rankup.title")}</span>}>
        <div className="rankup-lord">
          <Portrait id={lord.portraitId} size="lg" />
        </div>
        <div className="rankup-sigil" aria-hidden="true">
          <span>{t(`rank.${rankUp.from}`)}</span>
          <b>▶</b>
          <span className="gold">{t(`rank.${rankUp.to}`)}</span>
        </div>
        <div className="rankup-lead">{t("rankup.lead", { rank: t(`rank.${rankUp.to}`) })}</div>
        <div className="tiny dim">{t("rankup.level", { n: rankUp.level })}</div>
        <h3 className="win-sub-title">{t("rankup.opened")}</h3>
        <ul className="rankup-list">
          {list.map((u) => (
            <li key={unlockText(u)} className={"from" in u ? undefined : "gold"}>
              {unlockText(u)}
            </li>
          ))}
        </ul>
        <div className="confirm-actions rankup-actions">
          <button type="button" autoFocus onClick={dismiss}>
            {t("rankup.ok")}
          </button>
        </div>
      </Win>
    </div>
  );
}
