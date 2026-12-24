import { t } from "@content/text";
import type { Recommendation } from "@game/recommendFormation";
import { recommendText } from "./deployPanel";

/** 추천 배치(T95)가 무엇을 바꿨는지 한 줄로 적고, 되돌리기를 곁에 둔다. */

export function RecommendNote({
  rec,
  stale = false,
  onUndo,
}: {
  rec: Recommendation;
  stale?: boolean;
  onUndo: () => void;
}) {
  return (
    <div className="recommend-note small" role="status">
      <span>{recommendText(rec)}</span>
      {stale && <span className="red">{t("ui.duel.stale")}</span>}
      {rec.moved > 0 && (
        <button type="button" onClick={onUndo}>
          {t("ui.deploy.keep.undo")}
        </button>
      )}
    </div>
  );
}
