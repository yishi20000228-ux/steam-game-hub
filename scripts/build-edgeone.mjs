import { cpSync, existsSync, mkdirSync, rmSync, copyFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const outputDir = resolve(projectRoot, "dist");
const publicDir = resolve(projectRoot, "public");
const functionsDir = resolve(projectRoot, "cloud-functions");

if (!existsSync(resolve(publicDir, "index.html"))) {
  throw new Error("public/index.html is missing; cannot build the EdgeOne site.");
}
if (!existsSync(resolve(functionsDir, "api", "[[default]].js"))) {
  throw new Error("EdgeOne API catch-all function is missing.");
}

rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });
cpSync(publicDir, outputDir, { recursive: true });
cpSync(functionsDir, resolve(outputDir, "cloud-functions"), { recursive: true });
copyFileSync(resolve(projectRoot, "package.json"), resolve(outputDir, "package.json"));

console.log("EdgeOne output created:");
console.log("  Static assets: dist/");
console.log("  API function:  dist/cloud-functions/api/[[default]].js");
