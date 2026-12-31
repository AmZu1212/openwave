/** Creates the .vsix. The details page loads its pictures from the public repository, so without one they are left out. */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
mkdirSync("releases", { recursive: true });
let options = "";
if (!JSON.parse(readFileSync("package.json", "utf8")).repository) {
  mkdirSync("test-output", { recursive: true });
  writeFileSync("test-output/README.md", readFileSync("README.md", "utf8").replace(/<p align="center"><img src="media\/.*\n\n?/g, ""));
  options = "--allow-missing-repository --readme-path test-output/README.md";
  console.log("No repository in package.json: the README pictures are left out of the package.");
}
execSync(`npx vsce package --out releases --no-dependencies --skip-license ${options}`, { stdio: "inherit" });
