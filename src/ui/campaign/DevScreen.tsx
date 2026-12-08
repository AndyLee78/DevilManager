import { useEffect, useRef, useState } from "react";
import { nameText, t } from "@content/text";
import {
  AUTO_EDUCATIONS,
  AUTO_FAMILIES,
  type AutoEducation,
  type AutoFamily,
  type AutoFamilySeason,
} from "@game/autoFamily";
import {
  AUTO_POLICIES,
  ageGeneralsOnly,
  type AutoPolicy,
  type AutoRunResult,
  type AutoSeasonSummary,
} from "@game/autoplay";
import { parseSave, serializeGame } from "@game/save";
import type { Clock, GameState } from "@game/types";
import { Win } from "@ui/theme/Win";
import type { AutoRunRequest, AutoRunResponse } from "./autoRunProtocol";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { clockText, money, placeName } from "./format";

/**
 * 개발 도구(2단계 T23, 개발 빌드 전용). 세월 넘기기, 상태 보기, 시드와 저장.
 * 이 화면만은 왕국의 실제 상태를 보여 준다. 플레이어 화면이 아니다.
 */

const DEFAULT_SEASONS = 8;
const DEFAULT_AGE_YEARS = 10;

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
  const [rankUps, setRankUps] = useState<AutoRunResult["rankUps"]>([]);
  const [family, setFamily] = useState<AutoFamily>("neglect");
  const [education, setEducation] = useState<AutoEducation>("neglect");
  const [ms, setMs] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const jobRef = useRef(0);

  const stop = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setProgress(null);
  };
  useEffect(
    () => () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  /** 20년을 넘겨도 화면이 멈추지 않도록 Web Worker에서 돌린다(T47). */
  const run = () => {
    stop();
    const worker = new Worker(new URL("./autoRun.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    jobRef.current += 1;
    const id = jobRef.current;
    worker.onmessage = (event: MessageEvent<AutoRunResponse>) => {
      const msg = event.data;
      if (msg.id !== jobRef.current) return;
      if (msg.type === "progress") {
        setProgress({ done: msg.done, total: msg.total });
        return;
      }
      worker.terminate();
      workerRef.current = null;
      setProgress(null);
      if (msg.type === "error") {
        setError(msg.message);
        return;
      }
      setMs(msg.ms);
      setRows(msg.result.seasons);
      setRankUps(msg.result.rankUps);
      replaceGame(msg.result.state);
    };
    const request: AutoRunRequest = {
      id,
      state: game,
      seasons,
      policy,
      family: { family, education },
    };
    setError(null);
    setProgress({ done: 0, total: seasons });
    worker.postMessage(request);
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
        <label>
          {t("ui.dev.family")}{" "}
          <select
            value={family}
            onChange={(e) => {
              setFamily(e.target.value as AutoFamily);
            }}
          >
            {AUTO_FAMILIES.map((p) => (
              <option key={p} value={p}>
                {t(`ui.dev.family.${p}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("ui.dev.education")}{" "}
          <select
            value={education}
            onChange={(e) => {
              setEducation(e.target.value as AutoEducation);
            }}
          >
            {AUTO_EDUCATIONS.map((p) => (
              <option key={p} value={p}>
                {t(`ui.dev.education.${p}`)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={run} disabled={progress !== null}>
          {t("ui.dev.run")}
        </button>
        {progress !== null && (
          <>
            <progress value={progress.done} max={Math.max(1, progress.total)} />
            <span className="dim">
              {t("ui.dev.progress", { done: progress.done, total: progress.total })}
            </span>
            <button type="button" onClick={stop}>
              {t("ui.dev.stop")}
            </button>
          </>
        )}
        {progress === null && ms !== null && (
          <span className="dim">{t("ui.dev.elapsed", { ms })}</span>
        )}
      </div>
      <div className="tiny dim">{t(`ui.dev.policyNote.${policy}`)}</div>
      <div className="tiny dim">{t(`ui.dev.familyNote.${family}`)}</div>
      {error !== null && <div className="small red">{error}</div>}
      {rows.length > 0 && (
        <div className="tiny">
          {rankUps.length === 0
            ? t("ui.dev.noRankUp")
            : rankUps.map((u) => (
                <span key={u.rank} className="gold">
                  {t("ui.dev.rankUp", { rank: t(`rank.${u.rank}`), when: clockText(u.clock) })}{" "}
                </span>
              ))}
        </div>
      )}
      {rows.length > 0 && (
        <div className="dev-table-wrap">
          <table className="table small">
            <thead>
              <tr>
                <th>{t("ui.dev.col.season")}</th>
                <th>{t("ui.dev.col.tribute")}</th>
                <th>{t("ui.dev.col.ability")}</th>
                <th>{t("ui.dev.col.cohesion")}</th>
                <th>{t("ui.dev.col.lord")}</th>
                <th>{t("ui.dev.col.threat")}</th>
                <th>{t("ui.dev.col.battles")}</th>
                <th>{t("ui.dev.col.territories")}</th>
                <th>{t("ui.dev.col.rebels")}</th>
                <th>{t("ui.dev.col.roster")}</th>
                <th>{t("ui.dev.col.family")}</th>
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
                  <td>{t("ui.dev.lordCell", { level: r.level, rank: t(`rank.${r.rank}`) })}</td>
                  <td className="num">{r.threat}</td>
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
                  <td>
                    {r.territories.map((tr) => (
                      <span key={tr.id} className={tr.remnant ? "red" : undefined}>
                        {placeName(tr.id)} {t(`territory.${tr.status}`)}
                        {tr.status === "vassal" &&
                          ` ${t("ui.dev.vassalCell", { unrest: tr.unrest ?? 0, garrison: tr.garrison })}`}
                        {tr.remnant && ` ${t("ui.dev.remnant")}`}{" "}
                      </span>
                    ))}
                    {r.territories.length === 0 && <span className="faint">—</span>}
                  </td>
                  <td className={r.rebels.length > 0 ? "red" : "faint"}>
                    {r.rebels.length > 0 ? r.rebels.map((id) => placeName(id)).join(" ") : "—"}
                  </td>
                  <td>
                    {t("ui.dev.rosterCell", {
                      n: r.roster.active,
                      age: r.roster.avgAge.toFixed(1),
                    })}
                    {r.roster.joined.map((j, i) => (
                      <span key={`j${i}`} className="gold">
                        {" "}
                        +{nameText(j.name)}({t(`origin.${j.origin}`)})
                      </span>
                    ))}
                    {r.roster.retired.map((n, i) => (
                      <span key={`r${i}`} className="dim">
                        {" "}
                        {t("ui.dev.retired", { name: n })}
                      </span>
                    ))}
                    {r.roster.died.map((n, i) => (
                      <span key={`d${i}`} className="red">
                        {" "}
                        {t("ui.dev.died", { name: n })}
                      </span>
                    ))}
                  </td>
                  <td>
                    {t("ui.dev.familyCell", {
                      members: r.family.members,
                      spouses: r.family.spouses,
                      children: r.family.children,
                    })}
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
      {rows.length > 0 && <FamilyChronicle rows={rows} />}
    </Win>
  );
}

/** 가문 연대기(T47): 배우자, 출생, 성년, 자식 장군의 능력. */
function FamilyChronicle({ rows }: { rows: AutoSeasonSummary[] }) {
  const last = rows[rows.length - 1]!.family;
  const events = rows.flatMap((r) => chronicleLines(r));
  return (
    <div className="dev-chronicle small">
      <div className="gold">
        {t("ui.dev.chronicle")}{" "}
        <span className="tiny dim">
          {t("ui.dev.familyCell", {
            members: last.members,
            spouses: last.spouses,
            children: last.children,
          })}
        </span>
      </div>
      {events.length === 0 ? (
        <div className="tiny dim">{t("ui.dev.chronicle.none")}</div>
      ) : (
        <ul className="tiny">
          {events.map(({ when, text }, i) => (
            <li key={i}>
              <span className="dim">
                {t("ui.dev.seasonLabel", {
                  year: when.year,
                  season: t(`season.${when.season}`),
                })}
              </span>{" "}
              {text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 한 계절 요약의 연대기 줄. 구애 성사·출생·성년은 계절을 마친 뒤(seen)에 보인다. */
function chronicleLines(r: AutoSeasonSummary): { when: Clock; text: string }[] {
  const f: AutoFamilySeason = r.family;
  return [
    ...f.married.map((name) => ({
      when: r.clock,
      text: t("ui.dev.chronicle.married", { name }),
    })),
    ...f.joined.map((j) => ({
      when: j.by === "courtship" ? f.seen : r.clock,
      text: t("ui.dev.chronicle.joined", {
        name: j.name,
        kingdom: placeName(j.kingdomId),
        by: t(`ui.family.joined.${j.by}`),
      }),
    })),
    ...f.born.map((b) => ({
      when: f.seen,
      text: t("ui.dev.chronicle.born", { name: b.name, mother: b.mother }),
    })),
    ...f.grown.map((g) => ({
      when: f.seen,
      text: t("ui.dev.chronicle.grown", {
        name: g.name,
        mother: g.mother,
        row: t(`row.${g.row}`),
        avg: g.avg.toFixed(1),
        lead: Math.round(g.lead),
      }),
    })),
  ];
}

function AgePanel({ game }: { game: GameState }) {
  const replaceGame = useCampaignStore((s) => s.replaceGame);
  const [years, setYears] = useState(DEFAULT_AGE_YEARS);
  const [retired, setRetired] = useState<string[] | null>(null);
  const run = () => {
    const r = ageGeneralsOnly(game, years, campaignContent());
    setRetired(r.retired);
    replaceGame(r.state);
  };
  return (
    <Win title={t("ui.dev.ageOnly")} className="dev-age">
      <div className="dev-row small">
        <label>
          {t("ui.dev.years")}{" "}
          <input
            type="number"
            min={1}
            value={years}
            onChange={(e) => {
              setYears(Math.max(1, Math.floor(Number(e.target.value) || 1)));
            }}
          />
        </label>
        <button type="button" onClick={run}>
          {t("ui.dev.run")}
        </button>
      </div>
      <div className="tiny dim">{t("ui.dev.ageOnlyNote")}</div>
      {retired !== null && (
        <div className="small">
          {retired.length === 0
            ? t("ui.dev.noRetire")
            : t("ui.dev.retiredList", { names: retired.join(", ") })}
        </div>
      )}
      <div className="tiny">
        {game.player.generals
          .filter((g) => !g.retired)
          .map((g) => `${nameText(g.name)} ${t("ui.dev.age", { age: g.age })}`)
          .join(" · ")}
      </div>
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
      <AgePanel game={game} />
      <SeedPanel game={game} />
      <StatePanel game={game} />
    </div>
  );
}
