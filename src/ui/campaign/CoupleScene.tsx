import { t } from "@content/text";
import {
  COUPLE_H,
  COUPLE_STEP_MS,
  COUPLE_STILL,
  COUPLE_TIMES,
  COUPLE_W,
  coupleCurtains,
  coupleFigures,
  couplePose,
  coupleRoom,
} from "@render/art/couple";
import type { ReactNode } from "react";
import { PixelScene, type SceneArt } from "./PixelScene";

const ART: SceneArt = {
  width: COUPLE_W,
  height: COUPLE_H,
  end: COUPLE_TIMES.end,
  step: COUPLE_STEP_MS,
  open: () => {
    const lit = coupleRoom(true).toCanvas();
    const dark = coupleRoom(false).toCanvas();
    return (ctx, ms) => {
      const pose = ms === "still" ? COUPLE_STILL : couplePose(ms);
      ctx.drawImage(pose.candle ? lit : dark, 0, 0);
      ctx.drawImage(coupleFigures(pose).toCanvas(), 0, 0);
      ctx.drawImage(coupleCurtains(pose.curtain).toCanvas(), 0, 0);
    };
  },
};

/** 부부의 시간 장면(T103). 그림이 끝나면 닫힌 커튼 위에 대사와 결과(children)를 보인다. */
export function CoupleScene({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <PixelScene art={ART} label={t("ui.family.coupleScene")} onClose={onClose}>
      {children}
    </PixelScene>
  );
}
