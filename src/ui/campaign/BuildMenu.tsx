import { useState } from "react";
import { t } from "@content/text";
import { buildCost, buildError } from "@game/facilities";
import type { ConstructionKind, GameState } from "@game/types";
import { MenuItem } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { money } from "./format";
import { SpendConfirm } from "./SpendConfirm";

/** 시설 짓기 메뉴. 병영과 가문이 함께 쓴다. 고르면 쓰는 것을 보이고 한 번 묻는다(T167). */
export function BuildMenu<K extends ConstructionKind>({
  game,
  kinds,
  level,
}: {
  game: GameState;
  kinds: readonly K[];
  level: (kind: K) => number;
}) {
  const build = useCampaignStore((s) => s.build);
  const content = campaignContent();
  const [asking, setAsking] = useState<K | null>(null);
  return (
    <>
      <div className="menu boxed barracks-menu">
        {kinds.map((kind) => {
          const error = buildError(game, kind, content);
          return (
            <MenuItem
              key={kind}
              disabled={game.decisionsLeft <= 0 || error !== undefined}
              onClick={() => {
                setAsking(kind);
              }}
            >
              {t(`facility.${kind}`)}{" "}
              <span className="tiny dim">
                ·{" "}
                {t("ui.hq.buildHint", {
                  now: level(kind),
                  cost: buildCost(game, kind, content),
                })}
                {error !== undefined && error !== "notEnoughTribute" && ` · ${t(`error.${error}`)}`}
              </span>
            </MenuItem>
          );
        })}
      </div>
      {asking !== null && (
        <SpendConfirm
          key={asking}
          summary={t("ui.barracks.buildAsk", {
            facility: t(`facility.${asking}`),
            cost: buildCost(game, asking, content),
          })}
          note={t("ui.barracks.buildAfter", {
            now: money(game.tribute),
            left: money(game.tribute - buildCost(game, asking, content)),
            n: game.decisionsLeft,
          })}
          yes={t("ui.barracks.buildYes")}
          onYes={() => {
            build(asking);
            setAsking(null);
          }}
          onNo={() => {
            setAsking(null);
          }}
        />
      )}
    </>
  );
}
