import balanceData from "@content/data/balance.json";
import campaignData from "@content/data/campaign.json";
import culturesData from "@content/data/cultures.json";
import dungeonsData from "@content/data/dungeons.json";
import kingdomsData from "@content/data/kingdoms.json";
import keepData from "@content/data/keep.json";
import mapData from "@content/data/map.json";
import namesData from "@content/data/names.ko.json";
import devPresetsData from "@content/data/dev-presets.json";
import portraitsData from "@content/data/portraits.json";
import stringsData from "@content/data/strings.ko.json";
import tacticsData from "@content/data/tactics.json";
import extraTacticsData from "@content/data/tactics-extra.json";
import troopsData from "@content/data/troops.json";
import {
  balanceSchema,
  campaignSchema,
  culturesSchema,
  devPresetsSchema,
  dungeonsSchema,
  extraTacticsSchema,
  keepSchema,
  kingdomsSchema,
  mapSchema,
  namesSchema,
  parseContentFile,
  portraitsSchema,
  stringsSchema,
  tacticsSchema,
  troopsSchema,
  type Content,
} from "./schema";

export function loadContent(): Content {
  return {
    balance: parseContentFile("balance.json", balanceSchema, balanceData),
    troops: parseContentFile("troops.json", troopsSchema, troopsData),
    tactics: {
      ...parseContentFile("tactics.json", tacticsSchema, tacticsData),
      ...parseContentFile("tactics-extra.json", extraTacticsSchema, extraTacticsData),
    },
    strings: parseContentFile("strings.ko.json", stringsSchema, stringsData),
    devPresets: parseContentFile("dev-presets.json", devPresetsSchema, devPresetsData),
    campaign: parseContentFile("campaign.json", campaignSchema, campaignData),
    map: parseContentFile("map.json", mapSchema, mapData),
    keep: parseContentFile("keep.json", keepSchema, keepData),
    kingdoms: parseContentFile("kingdoms.json", kingdomsSchema, kingdomsData),
    dungeons: parseContentFile("dungeons.json", dungeonsSchema, dungeonsData),
    cultures: parseContentFile("cultures.json", culturesSchema, culturesData),
    names: parseContentFile("names.ko.json", namesSchema, namesData),
    portraits: parseContentFile("portraits.json", portraitsSchema, portraitsData),
  };
}
