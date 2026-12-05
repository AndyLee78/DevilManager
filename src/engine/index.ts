export { applyCondition, aptStep, buildArmy } from "./battle/build";
export { duelDamage, resolveDuels } from "./battle/duel";
export { record } from "./battle/events";
export { countAlive, lateOutcome, routWinner, shouldStopForEqualRout } from "./battle/outcome";
export { coverRatio, damage, runRound } from "./battle/round";
export {
  finishBattle,
  isFinished,
  simulateBattle,
  startBattle,
  stepRound,
} from "./battle/simulate";
export { applySubstitutions } from "./battle/substitution";
export { createRng, type Rng } from "./rng";
