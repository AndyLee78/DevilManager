import type { Content } from "@content/schema";
import { createRng } from "@engine/rng";
import { projectReport } from "@game/intel";
import { atRank } from "@game/levels";
import { newGame } from "@game/newGame";
import { adultPrinces, princeGeneral } from "@game/princes";
import { yearlyRoyals } from "@game/royals";
import type { GameState, GeneralState, IntelLevel, Royal } from "@game/types";

/** 그 왕국을 그 등급으로 본 것으로 한다. */
export function seen(s: GameState, id: string, level: IntelLevel, content: Content): void {
  s.intel[id] = {
    kingdomId: id,
    level,
    takenAt: { ...s.clock },
    takenLevel: level,
    detected: false,
    snapshot: projectReport(s.kingdoms[id]!, level, content, createRng(1)),
  };
}

/** 외교 혼인을 바로 청할 수 있는 판(T148): 상급 악마, 충성 60인 다른 나라 왕자, 공주가 있는 약소국이나 중견국. */
export function allianceReady(content: Content): {
  s: GameState;
  id: string;
  envoy: GeneralState;
  spouse: Royal;
} {
  for (let seed = 1; seed < 100; seed += 1) {
    const s = atRank(newGame(seed, content), "archdemon", content);
    delete s.prologue;
    // 왕족이 모두 막 어른이 된 판으로 만든다. 공주와 왕자가 함께 있는 나라가 넉넉해진다.
    for (const k of Object.values(s.kingdoms)) for (const r of k.royals) r.age = 18;
    yearlyRoyals(s, content, createRng(seed));
    const def = content.kingdoms.find(
      (k) =>
        k.size !== "major" &&
        s.kingdoms[k.id]!.royals.some((r) => r.sex === "f" && r.profile !== undefined) &&
        s.kingdoms[k.id]!.royals.some((r) => r.sex === "m" && r.prince !== undefined),
    );
    const home = content.kingdoms.find(
      (k) => k.id !== def?.id && adultPrinces(s, k.id).length > 0,
    )?.id;
    if (def === undefined || home === undefined) continue;
    const royal = adultPrinces(s, home)[0]!;
    const envoy = princeGeneral(royal, home, 60, content);
    s.kingdoms[home]!.royals = s.kingdoms[home]!.royals.filter((r) => r.id !== royal.id);
    s.player.generals.push(envoy);
    s.tribute = 1000;
    s.lord.threat = 30;
    s.clock = { year: 12, season: 1, week: 0 };
    seen(s, def.id, 4, content);
    const spouse = s.kingdoms[def.id]!.royals.find(
      (r) => r.sex === "f" && r.profile !== undefined,
    )!;
    return { s, id: def.id, envoy, spouse };
  }
  throw new Error("no kingdom to ally with");
}
