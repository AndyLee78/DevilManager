import { useState } from "react";
import { t } from "@content/text";
import { AUTO_POLICIES, autoRun, type AutoPolicy, type AutoSeasonSummary } from "@game/autoplay";
import { parseSave, serializeGame } from "@game/save";
import type { GameState } from "@game/types";
import { Win } from "@ui/theme/Win";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { clockText, money, placeName } from "./format";

/**
 * 개발 도구(2단계 T23, 개발 빌드 전용). 세월 넘기기, 상태 보기, 시드와 저장.
 * 이 화면만은 왕국의 실제 상태를 보여 준다. 플레이어 화면이 아니다.
 */

const DEFAULT_SEASONS = 8;

function JsonNode({ name, value, depth }: { name: string; value: unknown; depth: number }) {
  if (value === null || typeof value !== "object") {
    return (
      <div className="json-leaf">
        <span className="dim">{name}</span>: <span className="gold">{JSON.stringify(value)}</span>
      </div>
    );
  }
  const entries = Array.isArray(value)
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  return (
    <details className="json-node" open={depth < 1}>
      <summary>
        <span className="dim">{name}</span>{" "}
        <span className="tiny faint">
          {Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`}
        </span>
      </summary>
      {entries.map(([k, v]) => (
        <JsonNode key={k} name={k} value={v} depth={depth + 1} />
      ))}
    </details>
  );
}

function AutoRunPanel({ game }: { game: GameState }) {
  const replaceGame = useCampaignStore((s) => s.replaceGame);
  const [seasons, setSeasons] = useState(DEFAULT_SEASONS);
  const [policy, setPolicy] = useState<AutoPolicy>("scoutWeakest");
  const [rows, setRows] = useState<AutoSeasonSummary[]>([]);
  const [ms, setMs] = useState<number | null>(null);
  const run = () => {
    const t0 = performance.now();
    const r = autoRun(game, seasons, policy, campaignContent());
    setMs(Math.round(performance.now() - t0));
    setRows(r.seasons);
    replaceGame(r.state);
  };
  const kingdomIds = rows[0]?.kingdoms.map((k) => k.id) ?? [];
  return (
    <Win title={t("ui.dev.autoRun")} className="dev-run">
      <div className="dev-row small">
        <label>
          {t("ui.dev.seasons")}{" "}
          <input
            type="number"
            min={1}
            value={seasons}
            onChange={(e) => {
              setSeasons(Math.max(1, Math.floor(Number(e.target.value) || 1)));
            }}
          />
        </label>
        <label>
          {t("ui.dev.policy")}{" "}
          <select
            value={policy}
            onChange={(e) => {
              setPolicy(e.target.value as AutoPolicy);
            }}
          >
            {AUTO_POLICIES.map((p) => (
              <option key={p} value={p}>
                {t(`ui.dev.policy.${p}`)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={run}>
          {t("ui.dev.run")}
        </button>
        {ms !== null && <span className="dim">{t("ui.dev.elapsed", { ms })}</span>}
      </div>
      <div className="tiny dim">{t(`ui.dev.policyNote.${policy}`)}</div>
      {rows.length > 0 && (
        <div className="dev-table-wrap">
          <table className="table small">
            <thead>
              <tr>
                <th>{t("ui.dev.col.season")}</th>
                <th>{t("ui.dev.col.tribute")}</th>
                <th>{t("ui.dev.col.ability")}</th>
                <th>{t("ui.dev.col.cohesion")}</th>
                <th>{t("ui.dev.col.battles")}</th>
                {kingdomIds.map((id) => (
                  <th key={id}>{placeName(id)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.clock.year}-${r.clock.season}`}>
                  <td>
                    {t("ui.dev.seasonLabel", {
                      year: r.clock.year,
                      season: t(`season.${r.clock.season}`),
                    })}
                  </td>
                  <td className={r.tribute < 0 ? "num red" : "num"}>{money(r.tribute)}</td>
                  <td className="num">{r.avgAbility.toFixed(1)}</td>
                  <td className="num">{r.avgCohesion.toFixed(1)}</td>
                  <td>
                    {r.battles.map((b, i) => (
                      <span key={i} className={b.won ? "gold" : "red"}>
                        {placeName(b.targetId)} {b.won ? t("ui.exp.won") : t("ui.exp.lost")}{" "}
                      </span>
                    ))}
                    {r.retreats.map((id, i) => (
                      <span key={`r${i}`} className="dim">
                        {placeName(id)} {t("ui.dev.retreat")}{" "}
                      </span>
                    ))}
                    {r.battles.length + r.retreats.length === 0 && <span className="faint">—</span>}
                  </td>
                  {r.kingdoms.map((k) => (
                    <td key={k.id} className="num">
                      {t("ui.dev.kingdomCell", { power: k.power, units: k.units })}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Win>
  );
}

function StatePanel({ game }: { game: GameState }) {
  const ids = campaignContent().kingdoms.map((k) => k.id);
  const [id, setId] = useState(ids[0]!);
  return (
    <Win title={t("ui.dev.state")} className="dev-state">
      <div className="dev-row small">
        {ids.map((k) => (
          <button
            key={k}
            type="button"
            className={k === id ? "active" : ""}
            aria-pressed={k === id}
            onClick={() => {
              setId(k);
            }}
          >
            {placeName(k)}
          </button>
        ))}
      </div>
      <div className="dev-compare small">
        <div>
          <h3 className="win-sub-title">{t("ui.dev.actual")}</h3>
          <JsonNode name={id} value={game.kingdoms[id]} depth={0} />
        </div>
        <div>
          <h3 className="win-sub-title">{t("ui.dev.report")}</h3>
          {game.intel[id] === undefined ? (
            <div className="dim">{t("ui.exp.noReport")}</div>
          ) : (
            <JsonNode name={id} value={game.intel[id]} depth={0} />
          )}
        </div>
      </div>
      <h3 className="win-sub-title">{t("ui.dev.tree")}</h3>
      <div className="small">
        <JsonNode name="game" value={game} depth={0} />
      </div>
    </Win>
  );
}

function SeedPanel({ game }: { game: GameState }) {
  const start = useCampaignStore((s) => s.start);
  const replaceGame = useCampaignStore((s) => s.replaceGame);
  const [seed, setSeed] = useState(game.seed);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const download = () => {
    const blob = new Blob([serializeGame(game)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `devil-manager-${game.seed}-${game.clock.year}-${game.clock.season}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Win title={t("ui.dev.seedSave")} className="dev-seed">
      <div className="dev-row small">
        <span className="dim">
          {t("ui.dev.current", { seed: game.seed, clock: clockText(game.clock) })}
        </span>
      </div>
      <div className="dev-row small">
        <label>
          {t("ui.dev.seed")}{" "}
          <input
            type="number"
            value={seed}
            onChange={(e) => {
              setSeed(Math.floor(Number(e.target.value) || 0));
            }}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            start(seed);
            useCampaignStore.getState().setScreen("dev");
          }}
        >
          {t("ui.dev.newGame")}
        </button>
      </div>
      <div className="dev-row small">
        <button
          type="button"
          onClick={() => {
            setText(serializeGame(game));
            setError(null);
          }}
        >
          {t("ui.dev.export")}
        </button>
        <button type="button" onClick={download}>
          {t("ui.dev.download")}
        </button>
        <button
          type="button"
          onClick={() => {
            const r = parseSave(text, campaignContent());
            if (!r.ok) {
              setError(r.error);
              return;
            }
            setError(null);
            replaceGame(r.state);
          }}
        >
          {t("ui.dev.import")}
        </button>
        <label className="dev-file">
          {t("ui.dev.file")}{" "}
          <input
            type="file"
            accept="application/json,.json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f !== undefined) void f.text().then(setText);
            }}
          />
        </label>
      </div>
      {error !== null && <div className="tiny red">{t(`error.${error}`)}</div>}
      <textarea
        className="dev-json"
        value={text}
        spellCheck={false}
        placeholder={t("ui.dev.paste")}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
    </Win>
  );
}

export function DevScreen({ game }: { game: GameState }) {
  return (
    <div className="dev-screen">
      <AutoRunPanel game={game} />
      <SeedPanel game={game} />
      <StatePanel game={game} />
    </div>
  );
}
