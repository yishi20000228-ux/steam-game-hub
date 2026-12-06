import { existsSync, mkdirSync, rmSync, cpSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const publicDir = resolve(root, "public");
const outputDir = resolve(root, "dist");
const required = ["index.html", "game.html", "steam.html", "app.js", "game.js", "steam.js", "styles.css"];

for (const file of required) {
  if (!existsSync(resolve(publicDir, file))) throw new Error(`Required public asset is missing: ${file}`);
}

rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });
cpSync(publicDir, outputDir, { recursive: true });

// The administration console and its browser script must never be published
// to the public Netlify site. Administration remains on the protected Worker.
for (const file of ["admin.html", "admin.js", "import-template.json"]) {
  rmSync(resolve(outputDir, file), { force: true });
}

if (existsSync(resolve(outputDir, "admin.html")) || existsSync(resolve(outputDir, "admin.js"))) {
  throw new Error("Admin assets must not be present in the public Netlify build.");
}

console.log("Netlify static site built in dist/; admin assets excluded.");
