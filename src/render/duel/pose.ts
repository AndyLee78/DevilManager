/** 결투 장수의 자세. 각도는 아래가 0, 앞(오른쪽)이 90, 위가 180이고 길이는 장수 도트다. */
export interface Pose {
  /** 허리의 앞뒤 자리와 낮춘 정도. */
  hip: number;
  crouch: number;
  lean: number;
  head: number;
  nearUpper: number;
  nearFore: number;
  weapon: number;
  farUpper: number;
  farFore: number;
  nearFoot: number;
  farFoot: number;
  nearLift: number;
}

type Row = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

function pose(...v: Row): Pose {
  return {
    hip: v[0],
    crouch: v[1],
    lean: v[2],
    head: v[3],
    nearUpper: v[4],
    nearFore: v[5],
    weapon: v[6],
    farUpper: v[7],
    farFore: v[8],
    nearFoot: v[9],
    farFoot: v[10],
    nearLift: v[11],
  };
}

export const POSES = {
  guard: pose(0, 3, 8, 0, 20, 92, 138, 42, 100, -11, 12, 0),
  dash: pose(2, 7, 34, -14, -38, 6, -52, 30, 80, -24, 14, 5),
  wind: pose(-3, 4, -8, 10, 198, 172, 246, 80, 120, -14, 10, 0),
  slash: pose(5, 9, 30, -8, 70, 72, 48, 20, 40, -22, 19, 0),
  upWind: pose(-1, 9, 22, -8, -34, -8, -58, 40, 70, -15, 13, 0),
  upSlash: pose(5, 1, -4, 6, 118, 132, 158, -20, 20, -14, 13, 0),
  lock: pose(3, 7, 16, -2, 62, 92, 126, 60, 100, -20, 13, 0),
  recoil: pose(-5, 5, -28, -14, 48, 40, 60, 66, 40, -17, 9, 0),
  charge: pose(-3, 11, 26, -10, -28, 14, -78, 60, 110, -17, 14, 0),
  through: pose(6, 11, 38, -16, 104, 92, 96, -40, -20, -26, 20, 0),
  kneel: pose(-1, 15, 30, 24, 40, 18, 2, 30, 60, -17, 9, 0),
  tired: pose(-1, 8, 26, 14, 26, 34, 40, 20, 34, -13, 11, 0),
  stand: pose(0, 1, 0, 4, 12, 22, 30, 8, 20, -7, 7, 0),
} as const;
export type PoseId = keyof typeof POSES;

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  const out = { ...a };
  for (const k of Object.keys(a) as (keyof Pose)[]) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}
