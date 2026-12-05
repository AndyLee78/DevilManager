import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const alias = {
  "@engine": path.resolve(root, "src/engine"),
  "@content": path.resolve(root, "src/content"),
  "@game": path.resolve(root, "src/game"),
  "@render": path.resolve(root, "src/render"),
  "@ui": path.resolve(root, "src/ui"),
  "@platform": path.resolve(root, "src/platform"),
};
