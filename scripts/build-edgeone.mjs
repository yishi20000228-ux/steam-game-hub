import { existsSync, mkdirSync, rmSync, cpSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outputDir = resolve(projectRoot, "dist");
const publicDir = resolve(projectRoot, "public");
const functionEntry = resolve(projectRoot, "cloud-functions", "api", "[[default]].js");

if (!existsSync(resolve(publicDir, "index.html"))) {
  throw new Error("public/index.html is missing; cannot build the EdgeOne site.");
}
if (!existsSync(functionEntry)) {
  throw new Error("EdgeOne API catch-all function is missing.");
}

rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });
cpSync(publicDir, outputDir, { recursive: true });

// Keep admin and retired browser-game assets out of the public deployment.
for (const file of ["admin.html", "admin.js", "import-template.json"]) {
  rmSync(resolve(outputDir, file), { force: true });
}
rmSync(resolve(outputDir, "arcade"), { recursive: true, force: true });
if (existsSync(resolve(outputDir, "admin.html")) || existsSync(resolve(outputDir, "admin.js")) || existsSync(resolve(outputDir, "arcade"))) {
  throw new Error("Admin and retired arcade assets must not be present in the public EdgeOne build.");
}

console.log("EdgeOne static output created in dist/.");
console.log("The EdgeOne CLI will compile cloud-functions/ into .edgeone/cloud-functions/api-node.");
