import { useEffect, type CSSProperties } from "react";
import { t } from "@content/text";
import type { Gains, LevelUp } from "@game/gains";
import { useCampaignStore } from "./campaignStore";
import { money } from "./format";

/** 방금 얻은 것과 레벨업(T158). 누를 것을 늘리지 않는다. 값은 gains.ts가 만든 것만 그린다. */

/** 알림이 떠 있는 시간(ms). 눌러서 먼저 닫을 수 있다. */
const TOAST_MS = 7000;

const percent = (n: number, need: number) => `${Math.max(0, Math.min(1, n / need)) * 100}%`;

export function GainsPanel({ gains }: { gains: Gains }) {
  const { tribute, xp, bar, level, rank, bonded } = gains;
  const style = {
    "--xp-from": percent(bar.from, bar.need),
    "--xp-to": percent(bar.to, bar.need),
  } as CSSProperties;
  return (
    <div className="gains" role="status">
      <div className="gains-row">
        <span className="pill">{t("ui.gains.title")}</span>
        {tribute > 0 && <b className="gains-pop">{t("ui.gains.tribute", { n: money(tribute) })}</b>}
        {xp > 0 && <b className="gains-pop gains-late">{t("ui.gains.xp", { n: money(xp) })}</b>}
        {bonded > 0 && <span className="small">{t("ui.gains.bonded", { n: bonded })}</span>}
      </div>
      {xp > 0 && (
        <>
          <div className="bar gains-bar" style={style}>
            <i />
          </div>
          <div className="tiny">
            <span className="dim">
              {t("ui.hq.xp", { into: Math.round(bar.to), need: bar.need })}
            </span>
            {level !== undefined && (
              <b className="gold">
                {" · "}
                {rank === undefined
                  ? t("ui.gains.level", { n: level })
                  : t("ui.gains.rank", { rank: t(`rank.${rank}`) })}
              </b>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function LevelUpNote({ up }: { up: LevelUp }) {
  return (
    <div className="levelup" role="status">
      <span className="gold">{t("ui.levelup.title")}</span>
      <span className="levelup-step">
        {up.from} <i aria-hidden="true">▶</i> <b className="gold gains-pop">{up.to}</b>
      </span>
      {up.next !== undefined && (
        <span className="small">
          {t("ui.levelup.next", { rank: t(`rank.${up.next.rank}`), n: up.next.left })}
        </span>
      )}
    </div>
  );
}

/**
 * 화면 아래에 잠깐 떴다 사라지는 알림. 레벨업과, 원정 화면이 아닌 곳에서 끝난 싸움(선발대, 용사)의 보상.
 * 의식이나 결과 창이 떠 있으면 닫힐 때까지 기다린다.
 */
export function MomentToast({ gainsHere }: { gainsHere: boolean }) {
  const levelUp = useCampaignStore((s) => s.levelUp);
  const gains = useCampaignStore((s) => s.gains);
  const clear = useCampaignStore((s) => s.clearMoments);
  const busy = useCampaignStore(
    (s) =>
      s.rankUp !== null ||
      s.ceremonies.length > 0 ||
      s.awakenings.length > 0 ||
      s.coalitionNotice !== null ||
      s.heroesNotice !== null,
  );
  const shown = levelUp ?? (gainsHere ? gains : null);
  const visible = shown !== null && !busy;
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(clear, TOAST_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [visible, shown, clear]);
  if (!visible) return null;
  return (
    <button type="button" className="moment-toast" onClick={clear}>
      {levelUp !== null ? <LevelUpNote up={levelUp} /> : <GainsPanel gains={gains!} />}
    </button>
  );
}
