import { t } from "@content/text";
import { buildCost, buildError } from "@game/facilities";
import type { GameState } from "@game/types";
import { gearRows, type GearRow } from "@game/workshop";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { money } from "./format";

/** 공방(T129, 기획서 9.1절). 병종 넷을 한 줄씩 보이고, 고르는 것은 단추 하나다. */

function effect(row: GearRow, bonus: number): string {
  const mains = campaignContent().troops.find((x) => x.id === row.troop)!.mainStats;
  return t("ui.workshop.effect", { stats: mains.map((s) => t(`stat.${s}`)).join("·"), n: bonus });
}

/** 벼릴 수 없는 까닭. 등급이 모자라면 어느 등급부터인지 적는다. */
function reason(row: GearRow): string {
  return row.error === "gearRank"
    ? t("ui.workshop.fromRank", { rank: t(`rank.${row.next!.rank}`) })
    : t(`error.${row.error}`);
}

function GearLine({ row }: { row: GearRow }) {
  const forge = useCampaignStore((s) => s.forge);
  const troop = t(`troop.${row.troop}`);
  return (
    <li className="gear-row" tabIndex={-1}>
      <div className="gear-text">
        <div>
          <span className="swatch" style={{ background: `var(--${row.troop}, var(--bone))` }} />
          <b>{troop}</b> <span className="dim">{t("ui.workshop.units", { n: row.units })}</span>
        </div>
        <div className="small">
          {t(`gear.step.${row.step}`)}
          {row.bonus > 0 && <span className="gold"> · {effect(row, row.bonus)}</span>}
        </div>
        {row.next !== undefined && (
          <div className="small dim">
            {t("ui.workshop.next", {
              gear: t(`gear.step.${row.next.step}`),
              effect: effect(row, row.next.bonus),
              cost: money(row.next.cost),
            })}
          </div>
        )}
      </div>
      <div className="gear-act">
        {row.doneAt !== undefined ? (
          <span className="small gold">{t("ui.workshop.forging")}</span>
        ) : (
          <>
            {row.next !== undefined && (
              <button
                type="button"
                disabled={row.error !== undefined}
                aria-label={t("ui.workshop.forgeTroop", { troop })}
                onClick={(e) => {
                  // 단추가 사라지므로 키보드의 자리를 줄에 남긴다.
                  e.currentTarget.closest("li")?.focus();
                  forge(row.troop);
                }}
              >
                {t("ui.workshop.forge")}
              </button>
            )}
            {/* 다른 것을 벼리는 중이라는 말은 위에 한 번만 적는다. */}
            {row.error !== undefined && row.error !== "forgeBusy" && (
              <span className="tiny dim">{reason(row)}</span>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/** 아직 공방이 없을 때: 무엇인지와 짓는 단추. */
function BuildWorkshop({ game }: { game: GameState }) {
  const build = useCampaignStore((s) => s.build);
  const content = campaignContent();
  if (game.construction?.kind === "workshop") {
    return (
      <div className="small gold">{t("ui.hq.waitBuild", { facility: t("facility.workshop") })}</div>
    );
  }
  const error =
    buildError(game, "workshop", content) ??
    (game.decisionsLeft <= 0 ? "noDecisionsLeft" : undefined);
  return (
    <div className="workshop-build">
      <button
        type="button"
        disabled={error !== undefined}
        onClick={() => {
          build("workshop");
        }}
      >
        {t("ui.workshop.build")}
      </button>
      <span className="small dim">
        {t("ui.workshop.buildHint", { cost: buildCost(game, "workshop", content) })}
      </span>
      {error !== undefined && <div className="small dim">{t(`error.${error}`)}</div>}
    </div>
  );
}

export function WorkshopPanel({ game }: { game: GameState }) {
  const shop = game.player.workshop;
  return (
    <Win title={t("facility.workshop")} className="barracks-workshop">
      <div className="small dim">{t("ui.workshop.lead")}</div>
      {shop === undefined ? (
        <BuildWorkshop game={game} />
      ) : (
        <>
          <div className={shop.forging === undefined ? "small dim" : "small gold"}>
            {shop.forging === undefined
              ? t("ui.workshop.rule")
              : t("ui.hq.waitForge", { troop: t(`troop.${shop.forging.troop}`) })}
          </div>
          <ul className="gear-list">
            {gearRows(game, campaignContent()).map((row) => (
              <GearLine key={row.troop} row={row} />
            ))}
          </ul>
        </>
      )}
    </Win>
  );
}
