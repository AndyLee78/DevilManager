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

/** 어두운 땅 위에서도 자리가 보이는 밝기. */
export const SILHOUETTE = "#5a5178";
export const GROUND_SKY = "#140f22";
export const GROUND_BASE = "#08070c";
export const DUEL_MARK = "#e8b84a";
/** 우두머리 칸의 바탕. 테는 DUEL_MARK다(T102). */
export const CELL_BOSS = "rgba(232,184,74,0.14)";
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
  strong: "#fff6df",
  dim: "#b3a78f",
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

/** 권능의 색(T122). 뜻은 모양으로도 나뉜다(powerFx.ts). */
export const POWER_FX = {
  dreadCry: "#e8505a",
  bloodPact: "#d8203c",
  shadowVeil: "#8a68c8",
  veil: "#140c22",
  dominion: "#f4d060",
  fireRain: "#ff8c32",
  ironWall: "#a9bccf",
  deception: "#c77be0",
  gale: "#7fe3bd",
} as const;

/** 초상이 없는 장군의 결투 흉상 색(mockup.html bust()와 같은 계열). 악마 군단은 붉은 피부와 뿔, 왕국군은 사람. */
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

/** 결투 장면(T94)의 색. 장수의 갑옷과 무기, 무기와 불꽃이 내는 빛. */
export const DUEL_PAL = {
  ink: "#0a0710",
  darkSteel: ["#181024", "#33264a", "#584676", "#8670a6", "#c0aae0"],
  steel: ["#141c2c", "#30405c", "#5e7698", "#9cb2cc", "#eaf2fa"],
  leather: ["#20140e", "#44301e", "#6e5030", "#9a7648", "#ccaa70"],
  ourCloth: ["#160818", "#38102e", "#661a40", "#962c4c"],
  trim: ["#6a4414", "#b87c28", "#f0c458"],
  horn: ["#6a5438", "#b09868", "#f0e0b0"],
  wood: ["#241610", "#4a3222", "#7a5434", "#a87c50"],
  darkBlade: ["#1a1224", "#362644", "#6a5080", "#b498cc"],
  brightBlade: ["#3a4860", "#7488a8", "#c4d4e4", "#ffffff"],
  eyeDemon: "#ffe070",
  eyeHuman: "#1c2030",
  ourGlow: "#ff5a50",
  enemyGlow: "#80b8ff",
  spell: "#9af0c8",
  spark: "#ffd48a",
  finish: "#ff7a80",
  flash: "#fff0d8",
  ourRim: "#ff4860",
  enemyRim: "#ffca78",
  hitRim: "#ffc070",
} as const;

const SIEGE_STAGE = {
  sky: ["#0a0810", "#2a141c", "#5e2a24", "#a85030"],
  ridge: "#24121a",
  keep: "#1a121c",
  window: "#ffa050",
  moon: "#c89a80",
  crater: "#a87a68",
  moonGlow: "#a04838",
  cloud: ["#241620", "#48262a"],
  haze: "#a0583c",
  ground: ["#140c0e", "#241816", "#38261e", "#4e382a", "#6a4e38"],
  pebble: ["#4a3a34", "#5e4a40"],
  tuft: ["#2a1e1c", "#3a2a24"],
  pool: "#b06a40",
  lampA: "#ff5030",
  lampB: "#ffb050",
  front: ["#0a0608", "#3a221c"],
} as const;

/** 결투 무대(T94)의 색. 전투 배경 셋과 짝을 이룬다. sky는 위에서 아래로, ground는 어두운 색부터다. */
export const STAGE_PAL = {
  field: {
    sky: ["#080716", "#1c1640", "#4a2a5c", "#8a4660"],
    ridge: "#2a1a40",
    keep: "#150e26",
    window: "#ff7a50",
    moon: "#e4dcf4",
    crater: "#c4b6dc",
    moonGlow: "#8a80e0",
    cloud: ["#2a1c48", "#5a3868"],
    haze: "#965a82",
    ground: ["#120c1a", "#1e1528", "#2e2034", "#42303e", "#5c4448"],
    pebble: ["#4a3c4a", "#5e4c58"],
    tuft: ["#2e2c3c", "#403c50"],
    pool: "#6a60b0",
    lampA: "#ff3a50",
    lampB: "#ffc060",
    front: ["#0a0814", "#3a2a4c"],
  },
  dungeon: {
    sky: ["#0a070c", "#1c141c", "#3a2420", "#5a3424"],
    ridge: "#120c12",
    keep: "#0e090e",
    window: "#ff8a40",
    moon: "#3a2a28",
    crater: "#241a1c",
    moonGlow: "#a04a20",
    cloud: ["#241a20", "#32242a"],
    haze: "#7a4830",
    ground: ["#0e0a10", "#1a141a", "#2a2026", "#3c2e30", "#54403a"],
    pebble: ["#3c3034", "#50403e"],
    tuft: ["#1c161c", "#2a2028"],
    pool: "#a05a30",
    lampA: "#ff6a30",
    lampB: "#ffa040",
    front: ["#080509", "#2e1e1c"],
  },
  siege: SIEGE_STAGE,
  // 성벽이 우리 쪽에 있는 방어전(T115).
  defense: SIEGE_STAGE,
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

/** 엔딩 장면(T109). 어두운 돌과 밤하늘 위에 금빛, 붉은 천, 창의 불빛만 밝다. 깃발은 나라의 소속색이다. */
export const ENDING_PAL = {
  ink: "#08070c",
  sky0: "#0d0b1a",
  sky1: "#1c142c",
  sky2: "#3a2038",
  star: "#9d927e",
  moon: "#d8c8a0",
  moonShade: "#a08a5c",
  hillFar: "#1a1424",
  hill: "#130f1b",
  castleFar: "#100c18",
  castleFarEdge: "#2c2236",
  castle: "#0b0911",
  castleEdge: "#241b2e",
  smoke: "#4a3c4c",
  window: "#e0703a",
  ground: "#1b1420",
  groundLit: "#3c2c38",
  wall: "#2c2338",
  wallDark: "#211a2c",
  joint: "#17121f",
  pillar: "#3a2f48",
  pillarLit: "#5c4c6c",
  floor: "#1e1828",
  floorDark: "#16111e",
  step: "#2e2438",
  stepLit: "#5a4a64",
  seat: "#261e30",
  seatLit: "#54465e",
  horn: "#6e5c50",
  hornLit: "#a89274",
  velvet: "#7a2230",
  velvetDark: "#4a1420",
  velvetLit: "#a83a40",
  gold: "#e8b84a",
  goldDark: "#8a6428",
  glow: "#5a3430",
} as const;

/** 부부의 시간 장면(T103). 그림자는 벽보다 어둡고, 창과 바닥의 달빛만 밝다. */
/** 피가 깨어나는 장면(T147)의 방. */
export const BLOOD_PAL = {
  wall: "#2a2530",
  wallDark: "#1c1822",
  seam: "#131018",
  floor: "#2c2530",
  floorDark: "#17131c",
  niche: "#0d0a12",
  frame: "#4a4250",
  frameDark: "#322b38",
  wax: "#b8b090",
  flame: "#e8b84a",
  figure: "#07050c",
} as const;

/** 혈통 특성의 빛: 어두운, 가운데, 밝은. */
export const BLOOD_TRAIT = {
  spear: ["#5a1a18", "#c2442e", "#ffb06a"],
  fortress: ["#22344e", "#5a84b4", "#cfe4f4"],
  arcana: ["#3a1e58", "#8a52c8", "#e2c0ff"],
  riding: ["#2a4020", "#74983a", "#e4ec9a"],
} as const;

export const COUPLE_PAL = {
  wall: "#241c38",
  wallDark: "#1a142a",
  floor: "#171124",
  beam: "#4a4a78",
  sky: "#1e2348",
  skyLight: "#4c5a94",
  star: "#cfd4ee",
  moon: "#f0ead0",
  moonShade: "#b8b090",
  frame: "#0f0b1a",
  figure: "#07050c",
  rim: "#8f9cd0",
  fold: "#343c66",
  glow: "#4a2c34",
  flame: "#e8b84a",
  curtain: "#4a1a2c",
  curtainDark: "#2e101e",
  curtainLight: "#66283c",
} as const;

const SIEGE_LIGHT = {
  sky: "#e8a080",
  sideA: "#d8504a",
  sideB: "#ffb060",
  ink: "#080406",
  wash: ["#ffc8b0", "#f0ccc0", "#c8a0b0"],
  lift: ["#2a1414", "#160c0e", "#0c060a"],
  pools: ["#7a3a28", "#a04a30", "#802c38", "#a86030"],
  haze: "#a0583c",
  fog: "#906858",
  lamp: "#ffa050",
  ember: ["#ff9048", "#ffc070"],
  front: ["#080406", "#2a1816"],
} as const;

/**
 * 일반 전투의 조명(T96). 도트 그림의 색은 그대로 두고 그 위에 얹는 빛이다.
 * sky는 위에서 비추는 빛, sideA·sideB는 두 군대의 등 뒤에서 오는 빛, wash는 땅에 곱하는 색(위에서 아래로),
 * lift는 어두운 곳을 살짝 들어 올리는 빛이다.
 */
export const BATTLE_LIGHT = {
  field: {
    sky: "#8fa8e8",
    sideA: "#c86a8c",
    sideB: "#6f9be0",
    ink: "#05040c",
    wash: ["#c0b4ff", "#f0e4ff", "#d0b8e8"],
    soil: ["#2a2028", "#4a3a34"],
    grass: ["#38444e", "#66788a"],
    lift: ["#100f28", "#070612", "#05030c"],
    pools: ["#4858a8", "#7088e0", "#a03468", "#3a60b0"],
    haze: "#8a7ac8",
    fog: "#8088c0",
    lamp: "#ff7050",
    ember: ["#a8b8ff", "#ff9048"],
    front: ["#06050c", "#15122a"],
  },
  dungeon: {
    sky: "#ffb070",
    sideA: "#d8604a",
    sideB: "#e09a58",
    ink: "#060308",
    wash: ["#ffd8c0", "#d0b4b8", "#a08cb0"],
    lift: ["#140a08", "#0a0608", "#06040a"],
    pools: ["#5a3420", "#6a3a1c", "#4a2020", "#4a3018"],
    haze: "#6a4038",
    fog: "#806058",
    lamp: "#ffb060",
    ember: ["#ff9048", "#ffc070"],
    front: ["#0a070e", "#1e1418"],
  },
  siege: SIEGE_LIGHT,
  // 성벽이 우리 쪽에 있는 방어전(T115).
  defense: SIEGE_LIGHT,
} as const;

/** 싸움이 내는 빛(T96). */
export const STRIKE_LIGHT = {
  hit: "#e07040",
  crit: "#ffb040",
  spark: "#ffd890",
  heal: "#3fc090",
  shot: "#ffe2b0",
  flame: "#ff8030",
} as const;
