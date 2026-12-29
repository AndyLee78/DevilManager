import { nameText, t } from "@content/text";
import {
  BLOOD_H,
  BLOOD_STEP_MS,
  BLOOD_STILL,
  BLOOD_TIMES,
  BLOOD_W,
  bloodGlow,
  bloodHall,
  bloodPose,
} from "@render/art/blood";
import { useMemo } from "react";
import { bloodEffectText, bloodGiftText } from "./blood";
import { campaignContent, useCampaignStore } from "./campaignStore";
import { PixelScene, type SceneArt } from "./PixelScene";

/**
 * 피가 깨어나는 장면(T147). 시련 던전을 이긴 뒤와 깨어난 아이가 태어난 때 뜬다. 여럿이면 하나씩이다.
 * 아이는 그리지 않는다(기획서 15장: 성년 전에는 있다는 것만 보인다).
 */
export function BloodScene() {
  const now = useCampaignStore((s) => s.awakenings[0]);
  const waiting = useCampaignStore((s) => s.rankUp !== null || s.ceremonies.length > 0);
  const dismiss = useCampaignStore((s) => s.dismissAwakening);
  const trait = now?.trait;
  const figure = now?.child !== true;
  const art = useMemo(
    (): SceneArt | undefined =>
      trait === undefined
        ? undefined
        : {
            width: BLOOD_W,
            height: BLOOD_H,
            end: BLOOD_TIMES.end,
            step: BLOOD_STEP_MS,
            open: () => {
              const hall = bloodHall().toCanvas();
              return (ctx, ms) => {
                const pose = ms === "still" ? BLOOD_STILL : bloodPose(ms);
                ctx.drawImage(hall, 0, 0);
                ctx.drawImage(bloodGlow(trait, pose, figure).toCanvas(), 0, 0);
              };
            },
          },
    [trait, figure],
  );
  if (now === undefined || art === undefined || waiting) return null;
  const content = campaignContent();
  return (
    <PixelScene key={now.id} art={art} label={t("ui.blood.scene")} low onClose={dismiss}>
      <div>
        <div className="gold">
          {t(now.child === true ? "ui.blood.born" : "ui.blood.awoke", {
            name: nameText(now.name),
            trait: t(`trait.${now.trait}`),
          })}
        </div>
        <div className="small">{bloodGiftText(now.trait, content)}</div>
        <div className="small">{bloodEffectText(now.trait, content)}</div>
      </div>
    </PixelScene>
  );
}
