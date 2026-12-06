import { useState } from "react";
import { t } from "@content/text";
import { createRng } from "@engine/rng";
import { projectReport } from "@game/intel";
import { newGame } from "@game/newGame";
import type { IntelLevel, IntelReport } from "@game/types";
import { campaignContent } from "./campaignStore";
import { placeName } from "./format";
import { ReportPanel } from "./ReportPanel";
import "./campaign.css";

/**
 * 개발용 리포트 예시(2단계 T21 완료 기준). 같은 왕국을 등급 0~4로 찍어 표대로 보이는지 본다.
 * 프로덕션 빌드에서는 App이 이 화면을 싣지 않는다.
 */

const LEVELS: IntelLevel[] = [0, 1, 2, 3, 4];
const SAMPLE_KINGDOM = "bern";

function sample(level: IntelLevel, stale: boolean, detected: boolean): IntelReport {
  const content = campaignContent();
  // seed 2: 베른에 성년 공주가 있어 왕족 줄(T38)도 보인다.
  const game = newGame(2, content);
  const kingdom = game.kingdoms[SAMPLE_KINGDOM]!;
  const shown = detected ? Math.min(level, 2) : stale ? Math.max(0, level - 1) : level;
  return {
    kingdomId: SAMPLE_KINGDOM,
    level: shown as IntelLevel,
    takenAt: { year: 1, season: 0, week: 3 },
    takenLevel: level,
    detected,
    snapshot: projectReport(kingdom, level, content, createRng(7)),
  };
}

export function ReportGallery({ onBack }: { onBack: () => void }) {
  const [level, setLevel] = useState<IntelLevel>(3);
  const [stale, setStale] = useState(false);
  const [detected, setDetected] = useState(false);
  return (
    <div className="campaign">
      <header className="camp-band">
        <b>{t("ui.gallery.title")}</b>
        <span className="camp-band-right">
          {LEVELS.map((l) => (
            <button
              key={l}
              type="button"
              className={l === level ? "active" : ""}
              aria-pressed={l === level}
              onClick={() => {
                setLevel(l);
              }}
            >
              {t("ui.gallery.level", { n: l })}
            </button>
          ))}
          <button
            type="button"
            className={stale ? "active" : ""}
            aria-pressed={stale}
            onClick={() => {
              setStale(!stale);
            }}
          >
            {t("ui.gallery.stale")}
          </button>
          <button
            type="button"
            className={detected ? "active" : ""}
            aria-pressed={detected}
            onClick={() => {
              setDetected(!detected);
            }}
          >
            {t("ui.gallery.detected")}
          </button>
          <button type="button" onClick={onBack}>
            {t("ui.gallery.back")}
          </button>
        </span>
      </header>
      <div className="camp-body">
        <div className="report-screen">
          <ReportPanel title={placeName(SAMPLE_KINGDOM)} report={sample(level, stale, detected)} />
        </div>
      </div>
    </div>
  );
}
