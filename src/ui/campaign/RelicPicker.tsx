import { nameText, t } from "@content/text";
import { awayOnExpedition } from "@game/expeditionRoster";
import type { GameState, UnitState } from "@game/types";
import { MenuItem } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { relicEffectText, relicName } from "./relic";

/** 병영의 유물 칸(T132): 얻은 유물을 이 부대에 붙이고 옮긴다. 유물이 없거나 용병이면 보이지 않는다. */
export function RelicPicker({ game, unit }: { game: GameState; unit: UnitState }) {
  const assign = useCampaignStore((s) => s.assignRelic);
  const content = campaignContent();
  const owned = game.player.relics ?? [];
  if (owned.length === 0 || unit.mercenary !== undefined) return null;
  const away = awayOnExpedition(game, unit.id);
  const held = unit.relic;
  return (
    <>
      <h3 className="win-sub-title">{t("ui.relic.title")}</h3>
      <div className="menu barracks-menu relic-menu">
        {owned.map((id) => {
          const holder = game.player.units.find((u) => u.relic === id);
          const holderAway = holder !== undefined && awayOnExpedition(game, holder.id);
          return (
            <MenuItem
              key={id}
              selected={held === id}
              disabled={away || holderAway}
              onClick={() => {
                assign(id, unit.id);
              }}
            >
              <i className="relic-mark" aria-hidden="true" /> {relicName(id)}{" "}
              <span className="tiny dim">
                {relicEffectText(id, content)}
                {holder?.id !== unit.id && (
                  <>
                    {" · "}
                    {holder === undefined
                      ? t("ui.relic.stored")
                      : t(holderAway ? "ui.relic.onAway" : "ui.relic.on", {
                          unit: nameText(holder.name),
                        })}
                  </>
                )}
              </span>
            </MenuItem>
          );
        })}
        <MenuItem
          selected={held === undefined}
          disabled={away}
          onClick={() => {
            if (held !== undefined) assign(held, null);
          }}
        >
          {t("ui.relic.none")}
        </MenuItem>
      </div>
      <div className="tiny dim">{t(away ? "ui.relic.away" : "ui.relic.note")}</div>
    </>
  );
}
