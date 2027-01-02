import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MAP = {
  "game-auth": ["core.ts", "kingdom.ts", "guilds.ts"],
  "game-world": ["core.ts", "kingdom.ts"],
  "game-shop": ["core.ts", "kingdom.ts"],
  "game-guilds": ["core.ts", "kingdom.ts", "guilds.ts"],
  "game-quiz": ["core.ts", "kingdom.ts"],
  "game-admin": ["core.ts", "kingdom.ts"],
};
for (const [fn, files] of Object.entries(MAP)) {
  for (const f of files) {
    fs.copyFileSync(path.join(ROOT, "_shared", f), path.join(ROOT, fn, f));
  }
}
console.log("Synced _shared/* into all 6 Edge Functions.");
