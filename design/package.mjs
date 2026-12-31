/** Creates the .vsix in releases/. The README's pictures are not packed: the Marketplace loads them from the public repository. */
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
mkdirSync("releases", { recursive: true });
execSync("npx vsce package --out releases --no-dependencies --skip-license", { stdio: "inherit" });
