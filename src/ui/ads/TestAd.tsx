import { useEffect, useState } from "react";
import { t } from "@content/text";
import type { AdOutcome } from "@platform/ads";
import { useTestAd } from "./testAds";

/** 시험용 광고의 길이(초). 게임 수치가 아니다. */
const SECONDS = 3;

/** 시험용 광고 화면(T154): 끝까지 보기, 중간에 닫기, 광고 없음. */
export function TestAd() {
  const finish = useTestAd((s) => s.finish);
  return finish === null ? null : <TestAdWindow finish={finish} />;
}

function TestAdWindow({ finish }: { finish: (outcome: AdOutcome) => void }) {
  const [left, setLeft] = useState(SECONDS);
  useEffect(() => {
    if (left <= 0) return;
    const id = window.setTimeout(() => {
      setLeft(left - 1);
    }, 1000);
    return () => {
      window.clearTimeout(id);
    };
  }, [left]);
  return (
    <div
      className="test-ad-veil"
      role="dialog"
      aria-modal="true"
      aria-labelledby="test-ad-title"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Esc가 거점으로 돌아가는 단축키로 이어지지 않게 한다.
        e.preventDefault();
        finish("closed");
      }}
    >
      <div className="test-ad">
        <h2 id="test-ad-title">{t("ui.ad.test.title")}</h2>
        <div className="small" role="status">
          {left > 0 ? t("ui.ad.test.left", { n: left }) : t("ui.ad.test.over")}
        </div>
        <div className="confirm-actions">
          <button
            type="button"
            disabled={left > 0}
            onClick={() => {
              finish("rewarded");
            }}
          >
            {t("ui.ad.test.finish")}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => {
              finish("closed");
            }}
          >
            {t("ui.ad.test.close")}
          </button>
          <button
            type="button"
            onClick={() => {
              finish("none");
            }}
          >
            {t("ui.ad.test.none")}
          </button>
        </div>
      </div>
    </div>
  );
}
