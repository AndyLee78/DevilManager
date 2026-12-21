/** Colors from docs/style/battle-sample.html — single source for troop/side tint. */

export const PAL_BASE = {
  k: "#120c18",
  w: "#f2eee4",
  m: "#a8a8b8",
  M: "#5c5a70",
  b: "#7a5434",
  B: "#3e2a1c",
  g: "#e8b84a",
  G: "#9a6a1e",
  r: "#c2383a",
  e: "#f4d060",
  y: "#fff2b0",
  f: "#e0e8ff",
} as const;

export const SIDE_PALETTE = {
  a: {
    s: "#b05a4a",
    S: "#7a3434",
    h: "#5a2a6a",
    H: "#341a44",
    m: "#7a7088",
    M: "#423a52",
    w: "#c8bcd8",
  },
  b: {
    s: "#e0b090",
    S: "#a87858",
    h: "#3a5a8a",
    H: "#22344e",
    e: "#2a1d14",
  },
} as const;

/** Bright / shadow troop colors. */
export const TROOP_COLORS: Record<string, readonly [string, string]> = {
  shield: ["#4f74c8", "#2e4580"],
  priest: ["#4fa88a", "#2c6a54"],
  archer: ["#c2583a", "#7a3020"],
  cavalry: ["#d0a040", "#8a6420"],
  scout: ["#c2583a", "#7a3020"],
  band: ["#d0a040", "#8a6420"],
  mage: ["#4fa88a", "#2c6a54"],
};

/** 소속색이 없는 진영의 깃발. 문장 뒤의 어두운 바탕은 SIDE_PALETTE의 H다. */
export const FLAG_SIDE = {
  a: "#5a2a6a",
  b: "#3a5a8a",
} as const;

export const SILHOUETTE = "#1a1520";
export const GROUND_SKY = "#140f22";
export const GROUND_BASE = "#08070c";
export const DUEL_MARK = "#e8b84a";
export const CELL_HOVER = "rgba(232,184,74,0.22)";
export const CELL_FOCUS = "rgba(200,180,255,0.18)";
export const CELL_SELECTED = "rgba(90,42,106,0.35)";
/** 원정 배치의 적 쪽 안개(info-mockup의 --fog). */
export const FOG_FILL = "rgba(42,36,56,0.78)";
export const FOG_DITHER = "rgba(122,111,138,0.18)";

/**
 * 화면 껍데기(React DOM) 색. docs/style/mockup.html의 :root 값과 같다.
 * src/ui/theme/theme.css의 CSS 변수는 이 값을 그대로 쓴다(테스트로 확인).
 */
export const UI = {
  ink: "#08070c",
  night: "#120f1c",
  panel: "#1b1628",
  panel2: "#251d36",
  edgeHi: "#d8c79a",
  edgeMid: "#9a8458",
  edgeLo: "#5d4a35",
  text: "#ece3cf",
  dim: "#9d927e",
  gold: "#e8b84a",
  blood: "#c2383a",
  bone: "#cfc4a8",
  violet: "#7a52a8",
  shield: "#4f74c8",
  priest: "#4fa88a",
  archer: "#c2583a",
  cavalry: "#d0a040",
} as const;

/** UI 키 → CSS 변수 이름. */
export function uiCssVar(key: keyof typeof UI): string {
  return `--${key.replace(/[A-Z0-9]/g, (c) => `-${c.toLowerCase()}`)}`;
}

/** 전투 배경 「field」 팔레트(16색 이내). 어두운 들판, 먼 산과 성 실루엣. */
export const FIELD_PAL = {
  ink: "#08070c",
  sky0: "#0c0a16",
  sky1: "#140f22",
  sky2: "#1e1630",
  star: "#9d927e",
  moon: "#cfc4a8",
  ridge: "#2a2140",
  castle: "#0e0a14",
  window: "#c2383a",
  grassDeep: "#12150e",
  grassA: "#1d2218",
  grassB: "#1a1f16",
  grassDot: "#262c1e",
  tuft: "#34402a",
  line: "#3a3324",
} as const;

/** 전투 배경 「dungeon」 팔레트(16색 이내). 돌바닥과 벽, 횃불 빛 웅덩이. */
export const DUNGEON_PAL = {
  ink: "#08070c",
  wallDark: "#16121c",
  wall: "#241e2a",
  wallHi: "#322a36",
  mortar: "#0e0b12",
  floorA: "#1c1820",
  floorB: "#201b24",
  floorEdge: "#121016",
  floorHi: "#2c2530",
  glow1: "#2e2228",
  glow2: "#4a3022",
  flame: "#e0703a",
  flameHi: "#f4d060",
  iron: "#5c5a70",
  line: "#5d4a35",
} as const;

/** 전투 배경 「siege」 팔레트(16색 이내). 짓밟힌 흙과 성벽, 성문. */
export const SIEGE_PAL = {
  ink: "#08070c",
  sky0: "#0c0a16",
  sky1: "#1a1222",
  smoke: "#2a1c26",
  stoneDark: "#1c1a24",
  stone: "#34313f",
  stoneHi: "#4a4656",
  mortar: "#121018",
  wood: "#4a3222",
  iron: "#5c5a70",
  flame: "#e0703a",
  flameHi: "#f4d060",
  mudA: "#241c18",
  mudB: "#201916",
  mudEdge: "#15100f",
  line: "#5d4a35",
} as const;

/** 전투 화면 효과 색. */
export const FX = {
  barBack: "#2a1d24",
  hpHigh: "#7ab050",
  hpMid: "#e8b84a",
  hpLow: "#c2383a",
  morale: "#5a8ad0",
  heal: "#9af0c8",
  healDark: "#4fa88a",
  shot: "#ece3cf",
  cover: "#a8a8b8",
  duelBack: "#2a1d24",
  border: "#c2383a",
} as const;

/** 결투 흉상 색(mockup.html bust()와 같은 계열). 악마 군단은 붉은 피부와 뿔, 왕국군은 사람. */
export const BUST = {
  bg: "#1d1430",
  bg2: "#2a1d44",
  horn: "#d8c79a",
  eyeDemon: "#e8b84a",
  eyeHuman: "#2a1d14",
  collarDemon: "#e8b84a",
  collarHuman: "#cfc4a8",
  demonSkin: [
    ["#b46a5a", "#8a4a44"],
    ["#a4584e", "#7a3a3a"],
    ["#c07a62", "#94544a"],
  ],
  humanSkin: [
    ["#e0b090", "#a87858"],
    ["#c89470", "#946446"],
    ["#f0c8a8", "#c09478"],
  ],
  demonCloth: [
    ["#3a1a2a", "#5a2434"],
    ["#2a1a3a", "#4a2a5a"],
  ],
  humanCloth: [
    ["#22344e", "#3a5a8a"],
    ["#3a3a46", "#5c5a70"],
    ["#4a2a1c", "#7a5434"],
  ],
  hair: [
    ["#1a1020", "#2a1a34"],
    ["#3e2a1c", "#5a3e28"],
    ["#c8a060", "#e0c080"],
    ["#5c5a70", "#a8a8b8"],
  ],
} as const;

/** 타이틀 화면 팔레트(16색 이내). 밤하늘 아래 무너진 성채, 혈족 깃발, 안개. */
export const TITLE_PAL = {
  ink: "#08070c",
  sky0: "#0c0a16",
  sky1: "#140f22",
  sky2: "#1e1630",
  star: "#9d927e",
  moon: "#cfc4a8",
  moonShade: "#9a8458",
  hill: "#120e1a",
  wall: "#0a0810",
  wallEdge: "#1b1628",
  window: "#e0703a",
  banner: "#5a2a6a",
  bannerDark: "#341a44",
  emblem: "#e8b84a",
  fog: "#3a3450",
  blood: "#c2383a",
} as const;
