import type { Content } from "@content/schema";

/**
 * 흉마귀 뒤 공백을 줄이는 가정들(개선 기획서 4절, T76). 콘텐츠 사본의 수치만 바꾼다.
 * 측정용이고 게임 규칙이 아니다. gap-lab과 world-lab(--gap)이 함께 쓴다.
 */
export interface GapVariant {
  id: string;
  label: string;
  change?: (c: Content) => void;
  /** 흉마귀가 된 뒤에도 왕국을 처음 이길 때까지 변방 던전에 갈 수 있다(T171). gap-lab만 읽는다. */
  frontierUntilWin?: boolean;
}

type Range = [number, number];

function minor(ability: Range, cohesion: Range) {
  return (c: Content) => {
    c.campaign.kingdomSizes.minor.ability = ability;
    c.campaign.kingdomSizes.minor.cohesion = cohesion;
  };
}

/** 보급로 던전의 능력을 내리고 공물 보상을 준다. */
function supply(ability: number, tribute: number) {
  return (c: Content) => {
    for (const d of c.dungeons) {
      if (d.kind !== "supply") continue;
      d.reward.tribute = tribute;
      for (const u of d.army.units) u.ability += ability;
    }
  };
}

/** 본거지 가까운 보급로 두 곳만 낮추고, 되풀이해도 성장이 앞서가지 않게 경험을 줄인다. */
function nearSupply(ability: number, tribute: number, xp: number) {
  return (c: Content) => {
    c.campaign.xp.supplyDungeon = xp;
    for (const d of c.dungeons) {
      if (d.kind !== "supply" || !["kron", "sael"].includes(d.targetKingdom ?? "")) continue;
      d.reward.tribute = tribute;
      for (const u of d.army.units) u.ability += ability;
    }
  };
}

function drill(mult: number) {
  return (c: Content) => {
    const g = c.campaign.growth;
    g.drillStatPerWeek *= mult;
    g.drillCohPerWeek *= mult;
    g.formationCohPerWeek *= mult;
  };
}

/** 왕국이 플레이어 배치에 맞서 고를 확률의 가정(Q-037). 지금은 0.7이다(T79). */
function counter(evalChance: number) {
  return (c: Content) => {
    c.campaign.kingdomAi.evalChance = evalChance;
  };
}

function both(...list: ((c: Content) => void)[]) {
  return (c: Content) => {
    for (const f of list) f(c);
  };
}

export const GAP_VARIANTS: readonly GapVariant[] = [
  { id: "base", label: "지금(T77부터 weak1과 같다)" },
  { id: "old", label: "T77 전: 약소국 능력 50~65, 연대 20~60", change: minor([50, 65], [20, 60]) },
  { id: "weak1", label: "약소국 능력 46~61, 연대 20~50", change: minor([46, 61], [20, 50]) },
  { id: "weak2", label: "약소국 능력 43~57, 연대 20~45", change: minor([43, 57], [20, 45]) },
  { id: "weak3", label: "약소국 능력 40~54, 연대 15~40", change: minor([40, 54], [15, 40]) },
  { id: "supply1", label: "보급로 능력 −4, 공물 20", change: supply(-4, 20) },
  { id: "supply2", label: "보급로 능력 −8, 공물 20", change: supply(-8, 20) },
  { id: "drill15", label: "훈련 성장 1.5배", change: drill(1.5) },
  { id: "drill2", label: "훈련 성장 2배", change: drill(2) },
  {
    id: "mix1",
    label: "약소국 1 + 보급로 −8",
    change: both(minor([46, 61], [20, 50]), supply(-8, 20)),
  },
  {
    id: "mix2",
    label: "약소국 2 + 보급로 −8",
    change: both(minor([43, 57], [20, 45]), supply(-8, 20)),
  },
  {
    id: "mix3",
    label: "약소국 1 + 가까운 보급로 −8, 경험 60",
    change: both(minor([46, 61], [20, 50]), nearSupply(-8, 20, 60)),
  },
  {
    id: "mix4",
    label: "약소국 1 + 가까운 보급로 −8, 경험 80",
    change: both(minor([46, 61], [20, 50]), nearSupply(-8, 20, 80)),
  },
  // 세월 넘기기는 공물 보상이 0인 던전을 치지 않는다. 공물 1은 사람처럼 치게 하려는 표시다.
  { id: "control", label: "지금 + 자동 진행도 보급로를 친다", change: nearSupply(0, 1, 120) },
  {
    id: "mix5",
    label: "약소국 1 + 가까운 보급로 −8, 공물 없음",
    change: both(minor([46, 61], [20, 50]), nearSupply(-8, 1, 120)),
  },
  {
    id: "mix6",
    label: "약소국 1 + 가까운 보급로 −8, 공물 없음, 경험 60",
    change: both(minor([46, 61], [20, 50]), nearSupply(-8, 1, 60)),
  },
  { id: "frontier", label: "첫 왕국 승리까지 변방 던전", frontierUntilWin: true },
  {
    id: "frontierWeak2",
    label: "첫 왕국 승리까지 변방 던전 + 약소국 2",
    change: minor([43, 57], [20, 45]),
    frontierUntilWin: true,
  },
  { id: "eval50", label: "왕국의 맞대응 50%", change: counter(0.5) },
  { id: "eval100", label: "왕국의 맞대응 100%", change: counter(1) },
];

export function gapContent(base: Content, id: string): Content {
  const v = GAP_VARIANTS.find((x) => x.id === id);
  if (v === undefined) throw new Error(`unknown gap variant ${id}`);
  const c = structuredClone(base);
  v.change?.(c);
  return c;
}
