import { useEffect, useMemo, useRef, useState } from "react";
import { loadContent } from "@content/load";
import { t } from "@content/text";
import type { EndReason } from "@engine/battle/types";
import { useBattleStore } from "@ui/battle/battleStore";
import fixtureData from "../../../sim/fixtures/battle_fixtures.json";
import type { TacticId, WinrateSide } from "./army";
import type { LabRequest, LabResponse } from "./labProtocol";
import { balanceLeaves, labBattleInput, labContent, type LabPass, type LabSample } from "./labSim";
import { useLabStore } from "./labStore";
import "./lab.css";

const content = loadContent();
const TACTICS = Object.keys(content.tactics) as TacticId[];
const REASONS: EndReason[] = ["bossDown", "rout", "frontLanes", "hpSum", "defenderTie"];

interface FixtureCase {
  id: string;
  description: string;
  a: WinrateSide;
  b: WinrateSide;
  condSd: number;
  expected: number;
  tolerance: number;
}

const FIXTURES = (fixtureData as { winRates: FixtureCase[] }).winRates;
/** 실험실 완료 기준(작업 지시서 T11): fixture와 ±5%p. */
const LAB_TOLERANCE = 0.05;

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function NumberField({
  label,
  value,
  step,
  min,
  onChange,
}: {
  label: string;
  value: number;
  step?: number;
  min?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="lab-field">
      <span>{label}</span>
      <input
        type="number"
        value={value}
        step={step ?? 1}
        min={min}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) onChange(v);
        }}
      />
    </label>
  );
}

function SidePanel({ side }: { side: "a" | "b" }) {
  const value = useLabStore((s) => s.config[side]);
  const setSide = useLabStore((s) => s.setSide);
  const patch = (p: Partial<WinrateSide>) => {
    setSide(side, p);
  };
  return (
    <fieldset className="lab-side">
      <legend>{t(`ui.lab.side.${side}`)}</legend>
      <label className="lab-field">
        <span>{t("ui.lab.tactic")}</span>
        <select
          value={value.tactic}
          onChange={(e) => {
            patch({ tactic: e.target.value as TacticId });
          }}
        >
          {TACTICS.map((id) => (
            <option key={id} value={id}>
              {t(`tactic.${id}`)}
            </option>
          ))}
        </select>
      </label>
      <NumberField
        label={t("ui.lab.ability")}
        value={value.ability}
        onChange={(v) => {
          patch({ ability: v });
        }}
      />
      <NumberField
        label={t("ui.lab.cohesion")}
        value={value.cohesion}
        onChange={(v) => {
          patch({ cohesion: v });
        }}
      />
      <NumberField
        label={t("ui.lab.generals")}
        value={value.generals ?? 0}
        min={0}
        onChange={(v) => {
          patch({ generals: Math.max(0, Math.round(v)) });
        }}
      />
      <NumberField
        label={t("ui.lab.generalAbility")}
        value={value.generalAbility ?? 0}
        onChange={(v) => {
          patch({ generalAbility: v });
        }}
      />
      <label className="lab-check">
        <input
          type="checkbox"
          checked={value.attachPenalty === true}
          onChange={(e) => {
            patch({ attachPenalty: e.target.checked });
          }}
        />
        <span>{t("ui.lab.attachPenalty")}</span>
      </label>
    </fieldset>
  );
}

function BalanceEditor() {
  const overrides = useLabStore((s) => s.overrides);
  const setOverride = useLabStore((s) => s.setOverride);
  const clearOverrides = useLabStore((s) => s.clearOverrides);
  const [filter, setFilter] = useState("");
  const leaves = useMemo(() => balanceLeaves(content.balance), []);
  const shown = leaves.filter((l) => l.path.toLowerCase().includes(filter.toLowerCase()));
  const changed = Object.keys(overrides).length;

  return (
    <details className="lab-balance">
      <summary>{t("ui.lab.balanceTitle", { n: changed })}</summary>
      <p className="lab-note">{t("ui.lab.balanceHint")}</p>
      <div className="lab-row">
        <input
          type="search"
          placeholder={t("ui.lab.balanceFilter")}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
          }}
        />
        <button type="button" disabled={changed === 0} onClick={clearOverrides}>
          {t("ui.lab.balanceReset")}
        </button>
      </div>
      <div className="lab-balance-list">
        {shown.map((leaf) => {
          const current = overrides[leaf.path];
          return (
            <label
              key={leaf.path}
              className={current === undefined ? "lab-field" : "lab-field lab-changed"}
            >
              <span>{leaf.path}</span>
              <input
                type="number"
                step="any"
                value={current ?? leaf.value}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (e.target.value === "" || !Number.isFinite(v) || v === leaf.value) {
                    setOverride(leaf.path, null);
                  } else {
                    setOverride(leaf.path, v);
                  }
                }}
              />
            </label>
          );
        })}
      </div>
    </details>
  );
}

export function LabScreen({
  onBack,
  onOpenBattle,
}: {
  onBack: () => void;
  onOpenBattle: () => void;
}) {
  const config = useLabStore((s) => s.config);
  const overrides = useLabStore((s) => s.overrides);
  const presetId = useLabStore((s) => s.presetId);
  const stats = useLabStore((s) => s.stats);
  const progress = useLabStore((s) => s.progress);
  const error = useLabStore((s) => s.error);
  const setConfig = useLabStore((s) => s.setConfig);
  const loadPreset = useLabStore((s) => s.loadPreset);
  const setRun = useLabStore((s) => s.setRun);
  const workerRef = useRef<Worker | null>(null);
  const jobRef = useRef(0);
  const [openPass, setOpenPass] = useState<LabPass>(0);
  const [openSeed, setOpenSeed] = useState(1);

  const running = progress !== null;
  const preset = FIXTURES.find((f) => f.id === presetId);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
      useLabStore.getState().setRun({ progress: null });
    };
  }, []);

  const stop = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setRun({ progress: null });
  };

  const run = () => {
    stop();
    const worker = new Worker(new URL("./lab.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    jobRef.current += 1;
    const id = jobRef.current;
    worker.onmessage = (event: MessageEvent<LabResponse>) => {
      const msg = event.data;
      if (msg.id !== jobRef.current) return;
      if (msg.type === "progress") {
        setRun({ progress: { done: msg.done, total: msg.total } });
      } else if (msg.type === "done") {
        setRun({ stats: msg.stats, progress: null, error: null });
        worker.terminate();
        workerRef.current = null;
      } else {
        setRun({ error: msg.message, progress: null });
        worker.terminate();
        workerRef.current = null;
      }
    };
    const request: LabRequest = { id, config, overrides };
    setRun({ stats: null, error: null, progress: { done: 0, total: 0 } });
    worker.postMessage(request);
  };

  const openBattle = (pass: LabPass, seed: number) => {
    const battleContent = labContent(content, config, overrides);
    useBattleStore.getState().beginFromInput({
      input: labBattleInput(battleContent, config, pass, true),
      seed,
      content: battleContent,
    });
    onOpenBattle();
  };

  const sampleList = (title: string, list: LabSample[]) => (
    <div className="lab-samples">
      <h4>{title}</h4>
      {list.length === 0 ? (
        <p className="lab-note">{t("ui.lab.none")}</p>
      ) : (
        <ul>
          {list.map((s) => (
            <li key={`${s.pass}-${s.seed}`}>
              <button
                type="button"
                onClick={() => {
                  openBattle(s.pass, s.seed);
                }}
              >
                {t("ui.lab.sampleLine", {
                  pass: t(`ui.lab.pass.${s.pass}`),
                  seed: s.seed,
                  round: s.endRound,
                  reason: t(`ui.battle.reason.${s.reason}`),
                })}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const diff = stats !== null && preset !== undefined ? stats.aWinRate - preset.expected : null;

  return (
    <div className="lab-screen">
      <header className="lab-header">
        <h2>{t("ui.lab.title")}</h2>
        <button type="button" onClick={onBack}>
          {t("ui.lab.back")}
        </button>
      </header>

      <div className="lab-body">
        <section className="lab-column">
          <label className="lab-field lab-wide">
            <span>{t("ui.lab.preset")}</span>
            <select
              value={presetId ?? ""}
              onChange={(e) => {
                const found = FIXTURES.find((f) => f.id === e.target.value);
                if (found !== undefined) loadPreset(found.id, found.a, found.b, found.condSd);
              }}
            >
              <option value="">{t("ui.lab.presetNone")}</option>
              {FIXTURES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.id}
                </option>
              ))}
            </select>
          </label>
          {preset !== undefined && <p className="lab-note">{preset.description}</p>}

          <div className="lab-sides">
            <SidePanel side="a" />
            <SidePanel side="b" />
          </div>

          <fieldset className="lab-side">
            <legend>{t("ui.lab.runTitle")}</legend>
            <NumberField
              label={t("ui.lab.condSd")}
              value={config.condSd}
              step={0.01}
              min={0}
              onChange={(v) => {
                setConfig({ condSd: Math.max(0, v) });
              }}
            />
            <NumberField
              label={t("ui.lab.battles")}
              value={config.battles}
              min={1}
              onChange={(v) => {
                setConfig({ battles: Math.max(1, Math.round(v)) });
              }}
            />
            <NumberField
              label={t("ui.lab.seed")}
              value={config.seed}
              onChange={(v) => {
                setConfig({ seed: Math.round(v) >>> 0 });
              }}
            />
            <label className="lab-check">
              <input
                type="checkbox"
                checked={config.swapSides}
                onChange={(e) => {
                  setConfig({ swapSides: e.target.checked });
                }}
              />
              <span>{t("ui.lab.swapSides")}</span>
            </label>
            <div className="lab-row">
              <button type="button" className="lab-primary" disabled={running} onClick={run}>
                {t("ui.lab.run")}
              </button>
              <button type="button" disabled={!running} onClick={stop}>
                {t("ui.lab.stop")}
              </button>
            </div>
            {progress !== null && progress.total > 0 && (
              <div className="battle-progress lab-progress">
                <div
                  className="battle-progress-fill"
                  style={{ width: `${(progress.done / progress.total) * 100}%` }}
                />
              </div>
            )}
          </fieldset>

          <BalanceEditor />
        </section>

        <section className="lab-column">
          <h3>{t("ui.lab.resultTitle")}</h3>
          {error !== null && <p className="lab-error">{error}</p>}
          {stats === null ? (
            <p className="lab-note">{t("ui.lab.noResult")}</p>
          ) : (
            <>
              <table className="lab-table">
                <tbody>
                  <tr>
                    <th>{t("ui.lab.aWinRate")}</th>
                    <td className="lab-big">{pct(stats.aWinRate)}</td>
                  </tr>
                  <tr>
                    <th>{t("ui.lab.pass.0")}</th>
                    <td>{pct(stats.passWinRates[0])}</td>
                  </tr>
                  {stats.passWinRates[1] !== null && (
                    <tr>
                      <th>{t("ui.lab.pass.1")}</th>
                      <td>{pct(stats.passWinRates[1])}</td>
                    </tr>
                  )}
                  {preset !== undefined && diff !== null && (
                    <tr>
                      <th>{t("ui.lab.expected")}</th>
                      <td className={Math.abs(diff) <= LAB_TOLERANCE ? "lab-ok" : "lab-bad"}>
                        {t("ui.lab.expectedLine", {
                          expected: pct(preset.expected),
                          diff: `${diff >= 0 ? "+" : ""}${(diff * 100).toFixed(1)}`,
                        })}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <th>{t("ui.lab.battlesRun")}</th>
                    <td>{stats.battles}</td>
                  </tr>
                  <tr>
                    <th>{t("ui.lab.avgRounds")}</th>
                    <td>{stats.avgRounds.toFixed(2)}</td>
                  </tr>
                </tbody>
              </table>

              <h4>{t("ui.lab.reasons")}</h4>
              <table className="lab-table">
                <tbody>
                  {REASONS.map((r) => (
                    <tr key={r}>
                      <th>{t(`ui.battle.reason.${r}`)}</th>
                      <td>
                        {stats.reasons[r]} (
                        {pct(stats.battles > 0 ? stats.reasons[r] / stats.battles : 0)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {sampleList(t("ui.lab.samplesWin"), stats.aWins)}
              {sampleList(t("ui.lab.samplesLoss"), stats.aLosses)}
            </>
          )}

          <fieldset className="lab-side">
            <legend>{t("ui.lab.openTitle")}</legend>
            <p className="lab-note">{t("ui.lab.openHint")}</p>
            <label className="lab-field">
              <span>{t("ui.lab.openPass")}</span>
              <select
                value={openPass}
                onChange={(e) => {
                  setOpenPass(Number(e.target.value) === 1 ? 1 : 0);
                }}
              >
                <option value={0}>{t("ui.lab.pass.0")}</option>
                <option value={1}>{t("ui.lab.pass.1")}</option>
              </select>
            </label>
            <NumberField
              label={t("ui.lab.seed")}
              value={openSeed}
              onChange={(v) => {
                setOpenSeed(Math.round(v) >>> 0);
              }}
            />
            <button
              type="button"
              onClick={() => {
                openBattle(openPass, openSeed);
              }}
            >
              {t("ui.lab.open")}
            </button>
          </fieldset>
        </section>
      </div>
    </div>
  );
}
