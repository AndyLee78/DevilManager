import { t } from "@content/text";
import { perkReady } from "@game/council";
import {
  loadedPowers,
  powersSealedUntil,
  powerSlots,
  powerUses,
  unlockedPowers,
} from "@game/powers";
import type { GameState } from "@game/types";
import { powerEffectText } from "@ui/battle/powerMenu";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { seasonText } from "./format";

/** 배치 화면의 권능 탭(T122): 다음 전투에 가져갈 권능을 고른다. 고른 것은 다음에도 그대로다. */
export function PowerLoad({ game }: { game: GameState }) {
  const setPowers = useCampaignStore((s) => s.setPowers);
  const content = campaignContent();
  const open = unlockedPowers(game, content);
  const loaded = loadedPowers(game, content);
  const sealed = powersSealedUntil(game);
  const slots = powerSlots(game, content);
  return (
    <div className="power-load">
      {sealed !== undefined ? (
        <div className="small red">{t("ui.power.sealed", { when: seasonText(sealed) })}</div>
      ) : (
        <div className="small">
          {t("ui.power.loadNote", { s: slots, n: powerUses(game, content) })}
        </div>
      )}
      {perkReady(game, "extraPower") && <div className="tiny gold">{t("ui.power.perk")}</div>}
      <ul className="power-list">
        {content.campaign.powers.unlock.map(({ id, rank }) => {
          const on = loaded.includes(id);
          const locked = !open.includes(id);
          return (
            <li key={id}>
              <button
                type="button"
                className={on ? "power-card active" : "power-card"}
                aria-pressed={on}
                disabled={locked}
                onClick={() => {
                  // 칸은 늘 가득 찬다. 새로 고르면 가장 먼저 고른 것이 빠진다.
                  if (!on) setPowers([...loaded.slice(1), id]);
                }}
              >
                <b className={`power-name ${id}`}>{t(`power.${id}`)}</b>
                <span className="tiny">{powerEffectText(id, content.balance)}</span>
                {(on || locked) && (
                  <span className={on ? "tiny gold" : "tiny dim"}>
                    {on ? t("ui.power.loaded") : t("ui.power.locked", { rank: t(`rank.${rank}`) })}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {open.length > slots && <div className="tiny dim">{t("ui.power.swapNote")}</div>}
    </div>
  );
}
