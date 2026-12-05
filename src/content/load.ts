import balanceData from "@content/data/balance.json";
import devPresetsData from "@content/data/dev-presets.json";
import stringsData from "@content/data/strings.ko.json";
import tacticsData from "@content/data/tactics.json";
import troopsData from "@content/data/troops.json";
import {
  balanceSchema,
  devPresetsSchema,
  parseContentFile,
  stringsSchema,
  tacticsSchema,
  troopsSchema,
  type Content,
} from "./schema";

export function loadContent(): Content {
  return {
    balance: parseContentFile("balance.json", balanceSchema, balanceData),
    troops: parseContentFile("troops.json", troopsSchema, troopsData),
    tactics: parseContentFile("tactics.json", tacticsSchema, tacticsData),
    strings: parseContentFile("strings.ko.json", stringsSchema, stringsData),
    devPresets: parseContentFile("dev-presets.json", devPresetsSchema, devPresetsData),
  };
}
