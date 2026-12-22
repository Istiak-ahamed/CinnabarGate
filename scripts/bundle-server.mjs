import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "dist", "server-bundle");
const outFile = path.join(outDir, "index.cjs");
const esbuildBin = path.join(
  root,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "esbuild.cmd" : "esbuild",
);

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

execSync(
  `"${esbuildBin}" src/server/index.ts --bundle --platform=node --format=cjs --target=node22 --outfile="${outFile}" --external:node:*`,
  { stdio: "inherit", cwd: root },
);

const stat = fs.statSync(outFile);
console.log(`Bundled self-contained server: ${outFile} (${(stat.size / 1024).toFixed(1)} KB)`);
