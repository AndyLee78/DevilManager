import { useSettings } from "./settings";

/** 화면을 짤 때 기준으로 삼는 크기. 이보다 크면 남는 만큼 전체를 키운다(T104). */
const BASE_W = 1280;
const BASE_H = 700;
/** 배율은 0.1씩 바뀐다. 창 크기를 조금 바꿀 때마다 글자가 흔들리지 않게 한다. */
const STEPS = 10;

/** 창 크기에 맞는 배율. 기준보다 작은 화면(휴대폰 포함)은 1이고, 작은 화면용 배치가 맡는다. */
export function uiScale(width: number, height: number): number {
  const fit = Math.min(width / BASE_W, height / BASE_H);
  return Math.max(1, Math.floor(fit * STEPS + 1e-6) / STEPS);
}

export function initUiScale(): void {
  // zoom을 모르는 옛 브라우저는 원래 크기로 둔다.
  if (!CSS.supports("zoom", "2")) return;
  const apply = () => {
    const scale = useSettings.getState().fitScreen
      ? uiScale(window.innerWidth, window.innerHeight)
      : 1;
    document.documentElement.style.setProperty("--ui", String(scale));
  };
  apply();
  window.addEventListener("resize", apply);
  useSettings.subscribe(apply);
}
