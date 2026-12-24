import { useEffect, useState } from "react";
import { t } from "@content/text";
import { KEEP_ID } from "@game/prologue";
import type { GameState } from "@game/types";
import { Win } from "@ui/theme/Win";
import { useCampaignStore } from "./campaignStore";

/**
 * 탈환 프롤로그 장면(4단계 T49, 캠페인 도입 3절). 한 장에 한 줄, 전부 건너뛸 수 있다.
 * - intro: 밑누리의 어둠 → 무너진 성채 위의 교단 깃발. 닫으면 탈환전 배치.
 * - victory: 성벽에 다시 걸린 혈족 깃발 → 볼모 공주 한 줄. 닫으면 가문 화면.
 * 공주 장면은 정치적 사실 한 줄만 둔다(표현 수위 규칙). 그림은 아직 없다.
 */

function slides(game: GameState, scene: "intro" | "victory"): string[] {
  if (scene === "intro") return [t("ui.prologue.intro1"), t("ui.prologue.intro2")];
  const princess = game.family.find((m) => m.kingdomId === KEEP_ID);
  return [
    t("ui.prologue.victory"),
    ...(princess === undefined ? [] : [t("ui.prologue.princess", { name: princess.profile.name })]),
  ];
}

/** 장면이 바뀌면 처음 장부터 보이도록 부르는 쪽이 key를 장면으로 준다. */
export function PrologueScene({ game }: { game: GameState }) {
  const scene = useCampaignStore((s) => s.prologueScene);
  const leave = useCampaignStore((s) => s.leavePrologueScene);
  const [at, setAt] = useState(0);
  const list = slides(game, scene);
  const last = at >= list.length - 1;
  const next = () => {
    if (last) leave();
    else setAt(at + 1);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") leave();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [leave]);
  const finalLabel = scene === "intro" ? "ui.prologue.toBattle" : "ui.prologue.toFamily";
  return (
    <div className="prologue-veil" role="dialog" aria-modal="true" aria-labelledby="prologue-line">
      <Win important className="prologue">
        <p id="prologue-line" key={`${scene}-${at}`} className="prologue-line">
          {list[at]}
        </p>
        <div className="tiny dim prologue-count" aria-hidden="true">
          {list.map((_, i) => (i === at ? "◆" : "◇")).join(" ")}
        </div>
        <div className="confirm-actions prologue-actions">
          <button type="button" className="active" autoFocus onClick={next}>
            {t(last ? finalLabel : "ui.prologue.next")}
          </button>
          {!last && (
            <button type="button" onClick={leave}>
              {t("ui.prologue.skip")}
            </button>
          )}
        </div>
      </Win>
    </div>
  );
}
