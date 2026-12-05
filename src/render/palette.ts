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
