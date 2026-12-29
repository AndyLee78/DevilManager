import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { constants, cpus, setPriority } from "node:os";
import { join, resolve as absolute } from "node:path";
import { loadContent } from "@content/load";
import type { Content } from "@content/schema";
import { finishBattle, startBattle } from "@engine/battle/simulate";
import type {
  ArmyInput,
  BattleInput,
  BloodTrait,
  GeneralInput,
  PowerId,
  TroopId,
} from "@engine/battle/types";
import { createRng } from "@engine/rng";
import { autoSeason } from "@game/autoplay";
import { fixesRow } from "@game/bloodline";
import { traitRow } from "@game/royals";
import { armyFrom, siegeOptions } from "@game/expedition";
import { startMoraleBonus } from "@game/family";
import { independentKingdoms } from "@game/finale";
import { assignFormation, MIRROR_TACTIC, mirrorFormation, TACTIC_IDS } from "@game/formation";
import { currentRank, withRankBonus } from "@game/levels";
import { newGame } from "@game/newGame";
import { relicEffect } from "@game/relics";
import { autoPrologue } from "@game/prologue";
import type { FormationState, GameState, UnitState } from "@game/types";
import { statsFromAbility, unitAbility } from "@game/units";
import { deceiveCell, fightOut, withDeceive, type PowerUseStyle } from "./power-policy.ts";

/**
 * 권능 하나의 세기(작업 지시서-권능-전통 T123). 자동 진행의 몇 해 끝마다 독립 왕국과 야전과 공성을 치러 본다.
 * 승률이 20~80%인 맞수만 남겨, 같은 군대로 권능을 바꿔 가며 싸운다.
 *
 *   pnpm power-lab [--n 24] [--seed 1] [--sims 60] [--jobs 6] [--only 1] [--set bloodPact.hpRatio=0.4]
 *
 * - 맞수를 고르는 전투와 재는 전투는 난수가 다르다. 같은 난수로 고르면 권능 없는 승률이 50% 쪽으로 치우친다.
 * - 배치는 모의 전투로 고른 모양이다(방법 3). 권능을 쓰는 방법은 tools/power-policy.ts.
 * - only: 권능 하나를 쓰는 방법만 잰다(1). 때를 고른 값은 patient로 따로 잰다(patient).
 * - only origin: 출신 권능 넷(T126)과 견줄 「공포의 외침」만 잰다. 기만의 칸은 맞수마다 40번씩 싸워 보고 고른다.
 * - only lane: 그 가운데 오래 걸리는 기만을 뺀다. 레인에 쓰는 셋의 값을 바꿔 볼 때 쓴다.
 * - only tradition: 전통의 힘(T127). 출전 부대와 예비대 모두가 가졌다고 치는 위쪽 끝이다. 연대 −10과 견준다.
 * - only gear: 병종 장비(T130). 출전 부대와 예비대의 주 능력에 단의 값을 더한다. 등급과 공물은 보지 않는다.
 * - cavalry 3: 맞수를 고르기 전에 궁대와 방패대에서 번갈아(궁대부터) 약한 부대 셋을
 *   능력이 같은 경기병으로 바꾼다. 자동 진행은 경기병을 쓰지 않는다.
 * - only relic: 용사의 유물(T133). 가장 센 출전 부대부터 한 부대에 하나씩 지녔다고 친다. 게임의 withRelics와 같은 칸이다.
 * - only blood: 깨어난 혈통 특성(T145). 장군이 이끄는 출전 부대 가운데 특성이 듣는 열에서 가장 센 하나가 지닌다.
 *   「모두」는 그 열의 장군 모두가 지닌 위쪽 끝이다. 비술은 권능이 있어야 들어서 같은 권능의 전투와 견준다.
 *   only에 spear, fortress, arcana, riding을 쓰면 그 특성만 잰다. set으로 값을 바꿔 볼 때 쓴다.
 * - set: gear.priest=5처럼 쓰면 병종 장비의 한 단 값을 바꾼다. 그 밖에는 balance.json powers와 bloodTraits의 값을 이번 측정에만 바꾼다. 맞수는 바꾸지 않은 값으로 고른다(권능이 없는 전투다).
 * - 등급과 상관없이 장전한다. 권능의 세기만 본다. 공성은 두 나라의 부대가 온전할 때다.
 * 계수는 바꾸지 않는다.
 */

const YEARS = [3, 6, 10, 15, 20] as const;
const SORTIE = 11;
const PICK_SIMS = 8;
const EVEN = [0.2, 0.8] as const;
const COHESION_DROP = 10;

type Only =
  | "all"
  | "1"
  | "patient"
  | "origin"
  | "lane"
  | "tradition"
  | "gear"
  | "relic"
  | "blood"
  | BloodTrait;

interface Variant {
  id: string;
  powers: PowerId[];
  style?: PowerUseStyle;
  drop?: number;
  /** 모든 부대가 깨운 전통. 「성벽 아래」는 공성에서만 듣는다. */
  traditions?: readonly ("underWalls" | "unbroken" | "vengeance" | "grudge")[];
  /** 병종마다 주 능력에 더하는 값(T130). */
  gear?: Partial<Record<TroopId, number>>;
  /** 가장 센 부대부터 하나씩 지닌 유물(T133). */
  relics?: readonly string[];
  /** 깨어난 혈통 특성(T145). all이면 듣는 열의 장군 모두가 지닌다. */
  blood?: { trait: BloodTrait; all?: boolean };
  /** 이 방법에 견준다. 없으면 「없음」. */
  base?: string;
}
const VARIANTS: readonly Variant[] = [
  { id: "없음", powers: [] },
  { id: "외침, 처음", powers: ["dreadCry"], style: "first" },
  { id: "외침, 때를 골라", powers: ["dreadCry"], style: "timed" },
  { id: "외침, 처음(곳은 내다보기)", powers: ["dreadCry"], style: "aimed" },
  { id: "외침, 내다보기", powers: ["dreadCry"], style: "ahead" },
  { id: "계약, 처음", powers: ["bloodPact"], style: "first" },
  { id: "계약, 때를 골라", powers: ["bloodPact"], style: "timed" },
  { id: "계약, 처음(곳은 내다보기)", powers: ["bloodPact"], style: "aimed" },
  { id: "계약, 내다보기", powers: ["bloodPact"], style: "ahead" },
  { id: "장막, 처음", powers: ["shadowVeil"], style: "first" },
  { id: "장막, 처음(곳은 내다보기)", powers: ["shadowVeil"], style: "aimed" },
  { id: "장막, 내다보기", powers: ["shadowVeil"], style: "ahead" },
  { id: "군림, 처음", powers: ["dominion"], style: "first" },
  { id: "군림, 때를 골라", powers: ["dominion"], style: "timed" },
  { id: "군림, 내다보기", powers: ["dominion"], style: "ahead" },
  { id: "장막+외침, 처음", powers: ["shadowVeil", "dreadCry"], style: "first" },
  { id: "장막+외침, 때를 골라", powers: ["shadowVeil", "dreadCry"], style: "timed" },
  { id: "장막+외침, 내다보기", powers: ["shadowVeil", "dreadCry"], style: "ahead" },
  { id: "장막+군림, 때를 골라", powers: ["shadowVeil", "dominion"], style: "timed" },
  { id: "외침+군림, 때를 골라", powers: ["dreadCry", "dominion"], style: "timed" },
  { id: "셋(특전), 때를 골라", powers: ["shadowVeil", "dreadCry", "dominion"], style: "timed" },
  { id: "연대 −10", powers: [], drop: COHESION_DROP },
  {
    id: "연대 −10, 장막+외침",
    powers: ["shadowVeil", "dreadCry"],
    style: "timed",
    drop: COHESION_DROP,
  },
  {
    id: "연대 −10, 셋(특전), 내다보기",
    powers: ["shadowVeil", "dreadCry", "dominion"],
    style: "ahead",
    drop: COHESION_DROP,
  },
];
/** 출신 권능(T126). 레인마다 힘을 받는 부대가 하나라 때는 재지 않고 곳만 본다. */
const ORIGIN: readonly Variant[] = (
  [
    ["외침", "dreadCry"],
    ["불비", "fireRain"],
    ["철벽", "ironWall"],
    ["기만", "deception"],
    ["질풍", "gale"],
  ] as const
).flatMap(([name, p]) =>
  (["first", "aimed"] as const).map((style) => ({
    id: `${name}, ${style === "first" ? "처음" : "내다보기"}`,
    powers: [p],
    style,
  })),
);
const ORIGIN_SINGLES = ORIGIN.filter((v) => v.style === "aimed").map((v) => v.id);
/** 기만의 칸을 고를 때 칸마다 싸워 보는 수. */
const DECEIVE_SIMS = 40;
const SINGLES = ["외침, 내다보기", "계약, 내다보기", "장막, 내다보기", "군림, 내다보기"] as const;

const PATIENT: readonly Variant[] = (
  ["dreadCry", "bloodPact", "shadowVeil", "dominion"] as const
).flatMap((p) =>
  (["aimed", "second", "patient"] as const).map((style) => ({
    id: `${p}, ${style}`,
    powers: [p],
    style,
  })),
);

const THREE = ["underWalls", "unbroken", "vengeance"] as const;
const TRADITION: readonly Variant[] = [
  { id: "성벽 아래(공성만)", powers: [], traditions: ["underWalls"] },
  { id: "버틴 자들", powers: [], traditions: ["unbroken"] },
  { id: "설욕(용사 사냥꾼과 같은 값)", powers: [], traditions: ["vengeance"] },
  { id: "피의 원한", powers: [], traditions: ["grudge"] },
  { id: "좋은 셋 모두", powers: [], traditions: THREE },
  { id: "연대 −10", powers: [], drop: COHESION_DROP },
  { id: "연대 −10, 좋은 셋 모두", powers: [], drop: COHESION_DROP, traditions: THREE },
];

/** 전통의 값을 모든 부대에 싣는다. 게임의 withTraditions가 싣는 칸과 같다. */
function withTraditions(input: BattleInput, v: Variant, content: Content): BattleInput {
  if (v.traditions === undefined) return input;
  const has = new Set(v.traditions);
  const k = content.campaign.traditions;
  const side = input.siege === undefined ? "a" : "b";
  const morale =
    (has.has("underWalls") && input.siege !== undefined ? k.underWalls.morale : 0) +
    (has.has("grudge") ? k.grudge.morale : 0);
  const give = (us: ArmyInput["units"]) =>
    us.map((u) => ({
      ...u,
      rankBonus: (u.rankBonus ?? 0) + morale,
      ...(has.has("unbroken") ? { breakMorale: k.unbroken.breakMorale } : {}),
      ...(has.has("vengeance") ? { damageMult: 1 + k.vengeance.damage } : {}),
    }));
  const army = input[side];
  return {
    ...input,
    [side]: {
      ...army,
      units: give(army.units),
      ...(army.reserves === undefined ? {} : { reserves: give(army.reserves) }),
    },
  };
}

const GEAR_NAME: Partial<Record<TroopId, string>> = {
  shield: "방패대",
  archer: "궁대",
  priest: "사제대",
  cavalry: "경기병",
};

/** 병종 하나씩과 모두를 단마다. 값은 campaign.json workshop에서 읽는다. */
function gearVariants(content: Content): readonly Variant[] {
  const { gear, steps } = content.campaign.workshop;
  const troops = (Object.keys(GEAR_NAME) as TroopId[]).filter((t) => gear[t] !== undefined);
  const all = (step: number) =>
    Object.fromEntries(troops.map((t) => [t, gear[t]!.stat * step])) as Record<TroopId, number>;
  const up = steps.map((_, i) => i + 1);
  const full = all(steps.length);
  const pair = { powers: ["shadowVeil", "dreadCry"] as PowerId[], style: "timed" as const };
  return [
    ...troops.flatMap((t) =>
      up.map((s) => ({
        id: `${GEAR_NAME[t]} ${s}단(+${gear[t]!.stat * s})`,
        powers: [],
        gear: { [t]: gear[t]!.stat * s },
      })),
    ),
    ...up.map((s) => ({ id: `모두 ${s}단`, powers: [], gear: all(s) })),
    { id: "장막+외침", ...pair },
    { id: "장막+외침, 모두 끝 단", ...pair, gear: full },
    { id: "연대 −10", powers: [], drop: COHESION_DROP },
    { id: "연대 −10, 모두 끝 단", powers: [], drop: COHESION_DROP, gear: full },
  ];
}

/** 장비의 값을 우리 부대에 더한다. 게임의 armedUnits와 같은 칸이다. */
function withGear(input: BattleInput, v: Variant, content: Content): BattleInput {
  const { gear } = v;
  if (gear === undefined) return input;
  const side = input.siege === undefined ? "a" : "b";
  const give = (us: ArmyInput["units"]) =>
    us.map((u) => {
      const stats = { ...u.stats };
      for (const m of content.troops.find((t) => t.id === u.troop)!.mainStats) {
        stats[m] = (stats[m] ?? 0) + (gear[u.troop] ?? 0);
      }
      return { ...u, stats };
    });
  const army = input[side];
  return {
    ...input,
    [side]: {
      ...army,
      units: give(army.units),
      ...(army.reserves === undefined ? {} : { reserves: give(army.reserves) }),
    },
  };
}

/** 유물마다와 모두. id는 용사 파티의 id다. */
function relicVariants(content: Content): readonly Variant[] {
  const ids = content.campaign.heroRaid.parties.map((p) => p.id);
  const full = Object.fromEntries(
    content.troops.map((t) => [
      t.id,
      (content.campaign.workshop.gear[t.id]?.stat ?? 0) * content.campaign.workshop.steps.length,
    ]),
  ) as Record<TroopId, number>;
  return [
    ...ids.map((id) => ({ id: `유물 ${id}`, powers: [], relics: [id] })),
    { id: "유물 모두", powers: [], relics: ids },
    { id: "모두 끝 단", powers: [], gear: full },
    { id: "모두 끝 단, 유물 모두", powers: [], gear: full, relics: ids },
    { id: "연대 −10", powers: [], drop: COHESION_DROP },
    { id: "연대 −10, 유물 모두", powers: [], drop: COHESION_DROP, relics: ids },
  ];
}

/** 유물의 효과를 가장 센 출전 부대부터 하나씩 싣는다. */
function withRelics(input: BattleInput, v: Variant, content: Content): BattleInput {
  if (v.relics === undefined) return input;
  const side = input.siege === undefined ? "a" : "b";
  const main = (u: ArmyInput["units"][number]) =>
    mean(content.troops.find((t) => t.id === u.troop)!.mainStats.map((m) => u.stats?.[m] ?? 0));
  const order = [...input[side].units].sort((a, b) => main(b) - main(a));
  const units = input[side].units.map((u) => {
    const id = v.relics![order.indexOf(u)];
    const effect = id === undefined ? undefined : relicEffect(id, content);
    if (effect === undefined) return u;
    return "morale" in effect
      ? { ...u, rankBonus: (u.rankBonus ?? 0) + effect.morale }
      : { ...u, damageMult: (u.damageMult ?? 1) + effect.damage };
  });
  return { ...input, [side]: { ...input[side], units } };
}

/** 부대 n개를 능력이 같은 경기병으로 바꾼다. 궁대, 방패대, 궁대 순으로 약한 부대부터. */
function withCavalry(pool: readonly UnitState[], n: number, content: Content): UnitState[] {
  const out = [...pool];
  for (let i = 0; i < n; i += 1) {
    const from: TroopId = i % 2 === 0 ? "archer" : "shield";
    const weak = out
      .filter((u) => u.troop === from)
      .sort((a, b) => unitAbility(a, content) - unitAbility(b, content))[0];
    if (weak === undefined) continue;
    out[out.indexOf(weak)] = {
      ...weak,
      troop: "cavalry",
      stats: statsFromAbility("cavalry", unitAbility(weak, content), content),
    };
  }
  return out;
}

/** 특성이 듣는 열. 비술은 어느 열이든 된다. */
const BLOOD_ROWS: Record<BloodTrait, string> = {
  spear: "B",
  fortress: "F",
  arcana: "FMB",
  riding: "F",
};
const BLOOD: readonly Variant[] = [
  ...(
    [
      ["창성", "spear"],
      ["성채", "fortress"],
      ["기마", "riding"],
    ] as const
  ).flatMap(([name, trait]) => [
    { id: `${name} 한 명`, powers: [], blood: { trait } },
    { id: `${name} 모두`, powers: [], blood: { trait, all: true } },
  ]),
  ...(
    [
      ["장막+외침", ["shadowVeil", "dreadCry"], "timed"],
      ["외침", ["dreadCry"], "aimed"],
      ["계약", ["bloodPact"], "ahead"],
      ["장막", ["shadowVeil"], "aimed"],
      ["군림", ["dominion"], "aimed"],
    ] as const
  ).flatMap(([name, powers, style]) => {
    const v = { powers: [...powers], style };
    return [
      { id: name, ...v },
      { id: `비술 한 명, ${name}`, ...v, blood: { trait: "arcana" as const }, base: name },
      {
        id: `비술 모두, ${name}`,
        ...v,
        blood: { trait: "arcana" as const, all: true },
        base: name,
      },
    ];
  }),
];

const isTrait = (only: string): only is BloodTrait => only in BLOOD_ROWS;

/** 각성에 딸린 몫(T146): 열의 자연 적성, 비술은 정신. 게임의 awakenBlood와 같다. */
function awake(g: GeneralInput, trait: BloodTrait, content: Content): GeneralInput {
  if (fixesRow(trait)) return { ...g, bloodTrait: trait, naturalRow: traitRow(trait, content) };
  const mind = Math.min(
    content.campaign.birth.statCap,
    (g.stats?.mind ?? 0) + content.campaign.bloodline.arcanaMind,
  );
  return { ...g, bloodTrait: trait, stats: { ...g.stats, mind } };
}

/** 장군이 이끄는 부대에 깨어난 특성을 붙인다. 듣는 열에 장군이 없으면 그대로다. */
function withBlood(input: BattleInput, v: Variant, content: Content): BattleInput {
  if (v.blood === undefined) return input;
  const { trait, all } = v.blood;
  const side = input.siege === undefined ? "a" : "b";
  const main = (u: ArmyInput["units"][number]) =>
    mean(content.troops.find((t) => t.id === u.troop)!.mainStats.map((m) => u.stats?.[m] ?? 0));
  const led = input[side].units
    .filter((u) => u.general !== undefined && BLOOD_ROWS[trait].includes(u.cell[0]!))
    .sort((a, b) => main(b) - main(a));
  const chosen = new Set((all === true ? led : led.slice(0, 1)).map((u) => u.id));
  const units = input[side].units.map((u) =>
    u.general !== undefined && chosen.has(u.id)
      ? { ...u, general: awake(u.general, trait, content) }
      : u,
  );
  return { ...input, [side]: { ...input[side], units } };
}

function variants(only: Only, content: Content): readonly Variant[] {
  if (only === "gear") return [VARIANTS[0]!, ...gearVariants(content)];
  if (only === "relic") return [VARIANTS[0]!, ...relicVariants(content)];
  if (only === "blood") return [VARIANTS[0]!, ...BLOOD];
  if (isTrait(only)) {
    const mine = BLOOD.filter((v) => v.blood?.trait === only);
    const bases = new Set(mine.map((v) => v.base));
    return [VARIANTS[0]!, ...BLOOD.filter((v) => mine.includes(v) || bases.has(v.id))];
  }
  if (only === "patient") return [VARIANTS[0]!, ...PATIENT];
  if (only === "origin") return [VARIANTS[0]!, ...ORIGIN];
  if (only === "tradition") return [VARIANTS[0]!, ...TRADITION];
  if (only === "lane") {
    return [VARIANTS[0]!, ...ORIGIN.filter((v) => !v.powers.includes("deception"))];
  }
  return only === "1" ? VARIANTS.filter((v) => v.powers.length <= 1 && !v.drop) : VARIANTS;
}

/** powers의 수 하나(또는 workshop.gear의 병종 값)를 바꾼 복사본. 없는 이름이면 멈춘다. */
function withValue(content: Content, set: string | undefined): Content {
  if (set === undefined) return content;
  const [path, value] = set.split("=") as [string, string];
  const [power, key] = path.split(".") as [string, string];
  if (power === "gear") {
    const campaign = structuredClone(content.campaign);
    const def = campaign.workshop.gear[key as TroopId];
    if (def === undefined || Number.isNaN(Number(value))) throw new Error(`bad --set ${set}`);
    def.stat = Number(value);
    return { ...content, campaign };
  }
  if (power in content.balance.bloodTraits) {
    const blood = structuredClone(content.balance.bloodTraits) as Record<
      string,
      Record<string, number>
    >;
    if (blood[power]?.[key] === undefined || Number.isNaN(Number(value))) {
      throw new Error(`bad --set ${set}`);
    }
    blood[power][key] = Number(value);
    const bloodTraits = blood as unknown as Content["balance"]["bloodTraits"];
    return { ...content, balance: { ...content.balance, bloodTraits } };
  }
  const powers = structuredClone(content.balance.powers) as Record<string, Record<string, number>>;
  if (powers[power]?.[key] === undefined || Number.isNaN(Number(value))) {
    throw new Error(`bad --set ${set}`);
  }
  powers[power][key] = Number(value);
  return {
    ...content,
    balance: { ...content.balance, powers: powers as unknown as Content["balance"]["powers"] },
  };
}

interface Pair {
  seed: number;
  year: number;
  kingdom: string;
  kind: "field" | "siege";
  /** 적 후열의 부대 수. */
  archers: number;
  /** 방법마다 이긴 몫. */
  rate: Record<string, number>;
}

type Make = (powers: PowerId[], drop: number) => BattleInput;

/** 이 싸움을 n번 치른 승률. tag가 같으면 난수도 같다. */
function winRate(
  make: Make,
  v: Variant,
  n: number,
  tag: string,
  content: Content,
  state: GameState,
) {
  const armed = withGear(withTraditions(make(v.powers, v.drop ?? 0), v, content), v, content);
  let input = withBlood(withRelics(armed, v, content), v, content);
  const side = input.siege === undefined ? "a" : "b";
  if (v.powers.includes("deception")) {
    const cell = deceiveCell(input, side, v.style!, DECEIVE_SIMS, content);
    if (cell !== undefined) input = withDeceive(input, side, cell);
  }
  const base = createRng(state.rngState);
  let w = 0;
  for (let i = 0; i < n; i += 1) {
    const session = startBattle(input, content, base.fork(`power:${tag}:${i}`));
    fightOut(session, side, v.style);
    if (finishBattle(session).winner === side) w += 1;
  }
  return w / n;
}

function pairsAt(
  seed: number,
  year: number,
  state: GameState,
  content: Content,
  sims: number,
  only: Only,
  cavalry: number,
): Pair[] {
  const f = state.player.formation;
  const ids = new Set([...Object.values(f.cells), ...f.reserves]);
  const pool = withCavalry(
    state.player.units.filter((u) => ids.has(u.id)),
    cavalry,
    content,
  );
  if (pool.length < SORTIE) return [];
  const bonus = startMoraleBonus(state, currentRank(state, content).moraleBonus, content);
  const shapes = TACTIC_IDS.flatMap((t) => {
    const s = assignFormation(pool, t, content);
    return MIRROR_TACTIC[t] === undefined ? [s, mirrorFormation(s)] : [s];
  });
  const out: Pair[] = [];
  for (const id of independentKingdoms(state, content)) {
    const k = state.kingdoms[id]!;
    const foe = armyFrom(
      k.units,
      k.generals,
      k.formation,
      undefined,
      k.formation.reserves,
      content,
    );
    for (const kind of ["field", "siege"] as const) {
      const make =
        (shape: FormationState): Make =>
        (powers, drop) => {
          const army = withRankBonus(
            armyFrom(pool, state.player.generals, shape, ids, shape.reserves, content),
            bonus,
          );
          const weaker = <U extends { cohesion: number }>(us: readonly U[]): U[] =>
            us.map((u) => ({ ...u, cohesion: Math.max(0, u.cohesion - drop) }));
          const mine: ArmyInput = {
            ...army,
            units: weaker(army.units),
            ...(army.reserves === undefined ? {} : { reserves: weaker(army.reserves) }),
            ...(powers.length === 0 ? {} : { powers: { loaded: powers, uses: powers.length } }),
          };
          return kind === "field"
            ? { a: mine, b: foe, recordEvents: false }
            : { a: foe, b: mine, siege: siegeOptions(id, content), recordEvents: false };
        };
      const none = VARIANTS[0]!;
      const scored = shapes.map((s, i) => ({
        s,
        w: winRate(make(s), none, PICK_SIMS, `${id}:${kind}:pick${i}`, content, state),
      }));
      const best = make(scored.reduce((p, q) => (q.w > p.w ? q : p)).s);
      const seen = winRate(best, none, sims, `${id}:${kind}:screen`, content, state);
      if (seen < EVEN[0] || seen > EVEN[1]) continue;
      out.push({
        seed,
        year,
        kingdom: id,
        kind,
        archers: foe.units.filter((u) => u.cell[0] === "B").length,
        rate: Object.fromEntries(
          variants(only, content).map((v) => [
            v.id,
            winRate(best, v, sims, `${id}:${kind}:measure`, content, state),
          ]),
        ),
      });
    }
  }
  return out;
}

function play(seed: number, content: Content, sims: number, only: Only, cavalry: number): Pair[] {
  let state = autoPrologue(newGame(seed, content), content, 20);
  const out: Pair[] = [];
  for (let i = 1; i <= YEARS.at(-1)! * 4; i += 1) {
    state = autoSeason(
      state,
      "conquestRuin",
      content,
      { family: "courtship85", education: "focus" },
      { growth: "barracks", council: "follow", exiles: true, troops: "balanced" },
      { formation: "confirm", defend: true, train: "potential" },
    ).state;
    if ((YEARS as readonly number[]).includes(i / 4)) {
      out.push(...pairsAt(seed, i / 4, state, content, sims, only, cavalry));
    }
  }
  return out;
}

function mean(xs: readonly number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** 평균과 95% 구간의 반. 한 판에서 나온 맞수는 서로 닮아서 판을 한 덩어리로 센다. */
function spread(ps: readonly Pair[], f: (p: Pair) => number): [number, number] {
  const m = mean(ps.map(f));
  const bySeed = new Map<number, number>();
  for (const p of ps) bySeed.set(p.seed, (bySeed.get(p.seed) ?? 0) + f(p) - m);
  const g = bySeed.size;
  const ss = [...bySeed.values()].reduce((s, x) => s + x * x, 0);
  return [m, g < 2 ? NaN : (1.96 * Math.sqrt((ss * g) / (g - 1))) / ps.length];
}

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const points = ([m, e]: [number, number]) =>
  `${m >= 0 ? "+" : "−"}${Math.abs(m * 100).toFixed(1)} ±${(e * 100).toFixed(1)}`;

function table(head: readonly string[], rows: readonly (readonly string[])[]): void {
  const line = (c: readonly string[]) => `| ${c.join(" | ")} |\n`;
  process.stdout.write(line(head) + line(head.map(() => "---")) + rows.map(line).join("") + "\n");
}

function report(pairs: readonly Pair[], only: Only, content: Content): void {
  const groups: [string, Pair[]][] = [
    ["모두", [...pairs]],
    ["야전", pairs.filter((p) => p.kind === "field")],
    ["공성", pairs.filter((p) => p.kind === "siege")],
  ];
  process.stdout.write("승률의 변화(%p, 권능 없음에 견줌)\n\n");
  table(
    ["방법", ...groups.map(([n, ps]) => `${n} (${ps.length}쌍)`)],
    variants(only, content).map((v) => [
      v.id,
      ...groups.map(([, ps]) =>
        ps.length === 0
          ? "—"
          : v.id === "없음"
            ? pct(mean(ps.map((p) => p.rate[v.id]!)))
            : points(spread(ps, (p) => p.rate[v.id]! - p.rate[v.base ?? "없음"]!)),
      ),
    ]),
  );
  if (["patient", "tradition", "gear", "relic", "blood"].includes(only) || isTrait(only)) return;
  const singles: readonly string[] =
    only === "origin"
      ? ORIGIN_SINGLES
      : only === "lane"
        ? ORIGIN_SINGLES.filter((s) => !s.startsWith("기만"))
        : SINGLES;
  const cuts: [string, Pair[]][] = [
    ...groups.slice(1),
    ["10년 차까지", pairs.filter((p) => p.year <= 10)],
    ["그 뒤", pairs.filter((p) => p.year > 10)],
    ["적 후열 3 이하", pairs.filter((p) => p.archers <= 3)],
    ["적 후열 4 이상", pairs.filter((p) => p.archers >= 4)],
    ["불리함(20~50%)", pairs.filter((p) => p.rate["없음"]! < 0.5)],
    ["유리함(50~80%)", pairs.filter((p) => p.rate["없음"]! >= 0.5)],
  ];
  process.stdout.write("갈라 본 권능 하나의 변화(%p)\n\n");
  table(
    ["맞수", "쌍", ...singles],
    cuts.map(([n, ps]) => [
      n,
      String(ps.length),
      ...singles.map((s) =>
        ps.length === 0 ? "—" : points(spread(ps, (p) => p.rate[s]! - p.rate["없음"]!)),
      ),
    ]),
  );
  process.stdout.write("같은 맞수에서 왼쪽이 위보다 나은 몫(같은 승률은 반으로 센다)\n\n");
  table(
    ["", ...singles],
    singles.map((a) => [
      a,
      ...singles.map((b) =>
        a === b
          ? "—"
          : pct(
              mean(
                pairs.map((p) =>
                  p.rate[a]! > p.rate[b]! ? 1 : p.rate[a]! === p.rate[b]! ? 0.5 : 0,
                ),
              ),
            ),
      ),
    ]),
  );
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const get = (k: string, or: number) => {
    const i = argv.indexOf(k);
    return i < 0 ? or : Number(argv[i + 1]);
  };
  const sims = get("--sims", 60);
  const text = (k: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const only: Only =
    (
      [
        "1",
        "patient",
        "origin",
        "lane",
        "tradition",
        "gear",
        "relic",
        "blood",
        "spear",
        "fortress",
        "arcana",
        "riding",
      ] as const
    ).find((x) => x === text("--only")) ?? "all";
  const set = text("--set");
  const cavalry = get("--cavalry", 0);
  const at = argv.indexOf("--worker");
  if (at >= 0) {
    setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
    const content = withValue(loadContent(), set);
    for (const s of argv[at + 1]!.split(",")) {
      process.stdout.write(
        `@@PAIRS${JSON.stringify(play(Number(s), content, sims, only, cavalry))}\n`,
      );
    }
    return;
  }
  const n = get("--n", 24);
  const seed = get("--seed", 1);
  const jobs = Math.min(n, get("--jobs", Math.max(1, Math.min(6, cpus().length - 2))));
  const t0 = performance.now();
  const { build } = await import("vite");
  const outDir = absolute(`out/lab-${process.pid}`);
  await build({
    logLevel: "error",
    build: { ssr: "tools/power-lab.ts", outDir, copyPublicDir: false },
  });
  const run = (seeds: number[]) =>
    new Promise<Pair[]>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          join(outDir, "power-lab.js"),
          "--worker",
          seeds.join(","),
          "--sims",
          String(sims),
          "--only",
          only,
          "--cavalry",
          String(cavalry),
          ...(set === undefined ? [] : ["--set", set]),
        ],
        { stdio: ["ignore", "pipe", "inherit"] },
      );
      let buf = "";
      child.stdout.on("data", (d: Buffer) => {
        buf += d.toString("utf8");
      });
      child.on("close", (code) => {
        if (code !== 0) reject(new Error(`worker ${seeds.join(",")} failed (${code})`));
        const lines = buf.split("\n").filter((l) => l.startsWith("@@PAIRS"));
        resolve(lines.flatMap((l) => JSON.parse(l.slice(7)) as Pair[]));
      });
    });
  try {
    const all = Array.from({ length: n }, (_, i) => seed + i);
    const parts = await Promise.all(
      Array.from({ length: jobs }, (_, j) => run(all.filter((_, i) => i % jobs === j))),
    );
    process.stdout.write(
      `권능 측정: 시드 ${seed}~${seed + n - 1}, 싸움마다 ${sims}번${cavalry === 0 ? "" : `, 경기병 ${cavalry}`}${set === undefined ? "" : `, ${set}`}, ${((performance.now() - t0) / 1000).toFixed(0)}초\n\n`,
    );
    report(parts.flat(), only, withValue(loadContent(), set));
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

void main();
