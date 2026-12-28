import { t } from "@content/text";
import { perkReady } from "@game/council";
import {
  deceptionReady,
  loadedPowers,
  powersSealedUntil,
  powerSlots,
  powerUses,
  unlockedPowers,
} from "@game/powers";
import { powerUnlocks } from "@game/levels";
import type { CellId } from "@engine/battle/types";
import type { GameState } from "@game/types";
import { powerEffectText } from "@ui/battle/powerMenu";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { duelPairText, type ShownDuel } from "./duelPair";
import { MarkText } from "./DuelStrip";
import { seasonText } from "./format";

export interface DeceiveChoice {
  /** 겹친 칸의 결투. 적의 칸을 모르면 비어 있다. */
  duels: readonly ShownDuel[];
  seesCells: boolean;
  chosen: CellId | undefined;
  unitName: (id: string) => string | undefined;
  onChoose: (cell: CellId | undefined) => void;
}

function DeceivePick({ duels, seesCells, chosen, unitName, onChoose }: DeceiveChoice) {
  return (
    <section className="deceive-pick">
      <h4 className="power-name deception">{t("ui.deceive.title")}</h4>
      {duels.length === 0 ? (
        <p className="small dim">{t(seesCells ? "ui.deceive.noDuel" : "ui.deceive.noIntel")}</p>
      ) : (
        <>
          <p className="small">{t("ui.deceive.note")}</p>
          <div className="power-targets">
            {duels.map((d) => (
              <button
                key={d.cell}
                type="button"
                aria-pressed={d.cell === chosen}
                className={d.cell === chosen ? "active" : undefined}
                onClick={() => {
                  onChoose(d.cell === chosen ? undefined : d.cell);
                }}
              >
                <span>{duelPairText(d, unitName)}</span>
                <span className="tiny">
                  <MarkText mark={d.mark} />
                </span>
              </button>
            ))}
            {chosen !== undefined && (
              <button
                type="button"
                onClick={() => {
                  onChoose(undefined);
                }}
              >
                {t("ui.deceive.clear")}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** 배치 화면의 권능 탭(T122): 다음 전투에 가져갈 권능을 고른다. 고른 것은 다음에도 그대로다. */
export function PowerLoad({
  game,
  deceive,
}: {
  game: GameState;
  /** 「기만」으로 고를 결투(T126). 배치 화면이 넘긴다. */
  deceive?: DeceiveChoice;
}) {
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
      {/* 싸우기 전에만 고를 수 있어 권능 목록보다 위에 둔다. */}
      {deceive !== undefined && deceptionReady(game, content) && <DeceivePick {...deceive} />}
      <ul className="power-list">
        {powerUnlocks(game.lord.lineage, content).map(({ id, rank }) => {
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
