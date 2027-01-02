import { useState } from "react";
import { nameText, t } from "@content/text";
import { awayOnExpedition } from "@game/expeditionRoster";
import { barracksCapacity } from "@game/facilities";
import {
  exilePrice,
  listingPrice,
  marketAbilityCap,
  marketOpen,
  mercenaryFee,
  sellPrice,
  soldierPrice,
} from "@game/market";
import type { GameState, MarketListing, UnitState } from "@game/types";
import { generalAbility, unitAbility } from "@game/units";
import { garrisonOf } from "@game/vassal";
import { HelpButton } from "@ui/theme/Help";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { money, placeName } from "./format";
import { Part, Parts } from "./Parts";

/**
 * 이적 시장(5단계 T59). 기획서 12장, 데이터 명세 11.4·11.5절.
 * 매물(부대·병사·용병·망명 장군), 가격과 그 까닭(가치 × 문화 수요 × 위협도), 팔기, 용병 계약과 연장.
 * 가격과 판정은 src/game/market.ts가 계산하고, 화면은 그 값을 보인다.
 */

function round(n: number): number {
  return Math.round(n);
}

function factor(n: number): string {
  return `×${Math.round(n * 100) / 100}`;
}

function sourceLabel(l: MarketListing): string {
  if (l.rare === true) return t("ui.market.source.rare");
  if (l.contract !== undefined) return t("ui.market.source.mercenary");
  return t(`ui.market.source.${l.source}`);
}

function ListingRow({ game, l, why }: { game: GameState; l: MarketListing; why: boolean }) {
  const content = campaignContent();
  const buy = useCampaignStore((s) => s.buyUnit);
  const soldiers = useCampaignStore((s) => s.buySoldiers);
  const hire = useCampaignStore((s) => s.hireMercenary);
  const p = listingPrice(game, l, content);
  const merc = l.contract !== undefined;
  return (
    <tr className={l.rare === true ? "market-rare" : undefined}>
      <td>
        {nameText(l.unit.name)}
        <div className="tiny dim">
          {t(`troop.${l.unit.troop}`)} · {placeName(l.kingdomId)} · {t(`culture.${l.culture}`)}
          {game.alliance?.kingdomId === l.kingdomId && (
            <span className="green"> · {t("ui.pill.alliance")}</span>
          )}
        </div>
      </td>
      <td className="small">{sourceLabel(l)}</td>
      <td className="num" data-label={t("ui.market.col.ability")}>
        {round(unitAbility(l.unit, content))}
      </td>
      <td className="num" data-label={t("ui.market.col.cohesion")}>
        {round(l.unit.cohesion)}
      </td>
      <td className="num">
        {merc ? (
          <>
            {t("ui.market.fee", { n: money(mercenaryFee(l, content)) })}
            <div className="tiny dim">{t("ui.market.seasons", { n: l.contract!.seasons })}</div>
          </>
        ) : (
          <>
            <span className="gold">{money(p.price)}</span>
            {why && (
              <div className="market-why dim">
                {t("ui.market.why", {
                  value: money(p.value),
                  demand: factor(p.demand),
                  threat: factor(p.threat),
                })}
              </div>
            )}
          </>
        )}
      </td>
      <td className="market-actions">
        {merc ? (
          <button
            type="button"
            onClick={() => {
              hire(l.id);
            }}
          >
            {t("ui.market.hire")}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                buy(l.id);
              }}
            >
              {t("ui.market.buy")}
            </button>
            <button
              type="button"
              className="tiny"
              title={t("ui.market.soldiersNote", {
                c: content.campaign.market.soldierCohesion,
              })}
              onClick={() => {
                soldiers(l.id);
              }}
            >
              {t("ui.market.soldiers", { n: money(soldierPrice(game, l, content)) })}
            </button>
          </>
        )}
      </td>
    </tr>
  );
}

function Listings({ game }: { game: GameState }) {
  const content = campaignContent();
  const ls = game.market.listings;
  const [why, setWhy] = useState(false);
  return (
    <Win
      title={t("ui.market.listings")}
      sub={t("ui.market.capacity", {
        n: game.player.units.length,
        max: barracksCapacity(game, content),
      })}
      help={t("ui.market.keepNote", {
        n: Math.round(content.campaign.market.cohesionKeep * 100),
      })}
      className="market-listings"
    >
      {ls.length === 0 ? (
        <div className="small dim">{t("ui.market.noListings")}</div>
      ) : (
        <table className="table small">
          <thead>
            <tr>
              <th>{t("ui.market.col.unit")}</th>
              <th>{t("ui.market.col.source")}</th>
              <th className="num">{t("ui.market.col.ability")}</th>
              <th className="num">{t("ui.market.col.cohesion")}</th>
              <th className="num">
                {t("ui.market.col.price")}{" "}
                <HelpButton
                  open={why}
                  label={t("ui.market.whyShow")}
                  onToggle={() => {
                    setWhy(!why);
                  }}
                />
              </th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ls.map((l) => (
              <ListingRow key={l.id} game={game} l={l} why={why} />
            ))}
          </tbody>
        </table>
      )}
    </Win>
  );
}

function Exiles({ game }: { game: GameState }) {
  const content = campaignContent();
  const buy = useCampaignStore((s) => s.buyExile);
  if (game.market.exiles.length === 0) return null;
  return (
    <Win title={t("ui.market.exiles")} className="market-exiles">
      {game.market.exiles.map((x) => (
        <div key={x.id} className="market-exile small">
          <b>{nameText(x.general.name)}</b> · {placeName(x.kingdomId)} ·{" "}
          {t("ui.market.exileStats", {
            ability: round(generalAbility(x.general, content)),
            age: x.general.age,
            loyalty: x.general.loyalty ?? 0,
          })}{" "}
          <span className="gold">{money(exilePrice(game, x, content))}</span>{" "}
          <button
            type="button"
            onClick={() => {
              buy(x.id);
            }}
          >
            {t("ui.market.recruit")}
          </button>
        </div>
      ))}
    </Win>
  );
}

function sellBlock(game: GameState, u: UnitState): string | undefined {
  if (u.mercenary !== undefined) return "mercenary";
  if (awayOnExpedition(game, u.id)) return "unitAway";
  if (garrisonOf(game, u.id) !== undefined) return "garrisoned";
  return undefined;
}

function OwnUnits({ game }: { game: GameState }) {
  const content = campaignContent();
  const sell = useCampaignStore((s) => s.sellUnit);
  const extend = useCampaignStore((s) => s.extendMercenary);
  const mercs = game.player.units.filter((u) => u.mercenary !== undefined);
  const own = game.player.units.filter((u) => u.mercenary === undefined);
  return (
    <>
      <Win title={t("ui.market.contracts")} className="market-contracts">
        {mercs.length === 0 && <div className="small dim">{t("ui.market.noContracts")}</div>}
        {mercs.map((u) => (
          <div key={u.id} className="small market-contract">
            <b>{nameText(u.name)}</b> · {t(`troop.${u.troop}`)} ·{" "}
            {t("ui.market.contract", {
              fee: money(u.mercenary!.fee),
              left: u.mercenary!.seasonsLeft,
              seasons: u.mercenary!.seasons,
              kingdom: placeName(u.mercenary!.kingdomId),
            })}{" "}
            <button
              type="button"
              disabled={u.mercenary!.seasonsLeft !== 1}
              title={t("error.contractNotEnding")}
              onClick={() => {
                extend(u.id);
              }}
            >
              {t("ui.market.extend")}
            </button>
          </div>
        ))}
      </Win>
      <Win title={t("ui.market.sell")} sub={t("ui.market.sellNote")} className="market-sell">
        <table className="table small">
          <tbody>
            {own.map((u) => {
              const block = sellBlock(game, u);
              return (
                <tr key={u.id}>
                  <td>
                    {nameText(u.name)} <span className="tiny dim">{t(`troop.${u.troop}`)}</span>
                  </td>
                  <td className="num">{round(unitAbility(u, content))}</td>
                  <td className="num">{round(u.cohesion)}</td>
                  <td className="num gold">{money(sellPrice(u, content))}</td>
                  <td>
                    <button
                      type="button"
                      disabled={block !== undefined}
                      title={block === undefined ? undefined : t(`error.${block}`)}
                      onClick={() => {
                        sell(u.id);
                      }}
                    >
                      {t("ui.market.sellOne")}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Win>
    </>
  );
}

export function MarketScreen({ game }: { game: GameState }) {
  const content = campaignContent();
  if (!marketOpen(game, content)) {
    return (
      <div className="market">
        <Win title={t("ui.market.title")}>
          <div className="small dim">{t("error.rankNoMarket")}</div>
        </Win>
      </div>
    );
  }
  return (
    <Parts
      className="market"
      tabs={[
        { id: "buy", label: t("ui.part.buy") },
        { id: "own", label: t("ui.part.own") },
      ]}
    >
      <div className="small market-head">
        {t("ui.market.head", {
          cap: marketAbilityCap(game, content) ?? 0,
          threat: round(game.lord.threat),
        })}
      </div>
      <Part id="buy">
        <Listings game={game} />
        <Exiles game={game} />
      </Part>
      <Part id="own">
        <OwnUnits game={game} />
      </Part>
    </Parts>
  );
}
