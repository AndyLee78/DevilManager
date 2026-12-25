import { useEffect, useRef } from "react";
import { t } from "@content/text";
import { FINALE_FLAG, finaleFlag } from "@render/art/ending";
import { campaignContent } from "./campaignStore";
import { placeName } from "./format";

/**
 * 최종전 앞(T109)에 크게 보이는 마지막 왕국의 깃발과 이름. 지도에 늘 보이는 이름과 소속색만 쓴다.
 * 판을 받지 않으므로 정찰하지 않은 정보가 샐 수 없다.
 * TODO(Q-050): 내가 판 부대가 그 왕국에 있으면 알린다. 지금 규칙에서는 판 부대가 왕국으로 가지 않는다.
 */
export function FinaleBanner({ kingdomId }: { kingdomId: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const coat = campaignContent().kingdoms.find((k) => k.id === kingdomId)!.colors;
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx !== null && ctx !== undefined) finaleFlag(coat).copyTo(ctx);
  }, [coat]);
  return (
    <div className="finale-banner">
      <canvas ref={ref} width={FINALE_FLAG.w} height={FINALE_FLAG.h} aria-hidden="true" />
      <div>
        <span className="small dim">
          {t("ui.finale.title")} · {t("ui.finale.last")}
        </span>
        <b className="gold">{placeName(kingdomId)}</b>
      </div>
    </div>
  );
}
