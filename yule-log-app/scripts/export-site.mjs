// Builds a static export and copies it next to the other scenes (../yule-log) for GitHub Pages.
// BASE_PATH defaults to the Pages path of the Animated_Scenes repo; override for other hosts:
//   BASE_PATH=/my/path npm run export:site
import { execSync } from "node:child_process";
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dest = path.resolve(root, "..", "yule-log");
const basePath = process.env.BASE_PATH ?? "/Animated_Scenes/yule-log";
execSync("npx next build", { cwd: root, stdio: "inherit", env: { ...process.env, STATIC_EXPORT: "1", BASE_PATH: basePath } });
rmSync(dest, { recursive: true, force: true });
cpSync(path.join(root, "out"), dest, { recursive: true });
writeFileSync(path.join(dest, ".nojekyll"), "");
console.log(`Exported to ${dest} (basePath ${basePath})`);
