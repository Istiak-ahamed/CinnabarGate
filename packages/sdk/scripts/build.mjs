import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const pkgRoot = process.cwd();
const repoRoot = path.resolve(pkgRoot, "../..");
const tscBin = path.join(repoRoot, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");

fs.rmSync(path.join(pkgRoot, "dist"), { recursive: true, force: true });
execSync(`"${tscBin}" -p tsconfig.esm.json`, { stdio: "inherit", cwd: pkgRoot });
execSync(`"${tscBin}" -p tsconfig.cjs.json`, { stdio: "inherit", cwd: pkgRoot });

// Rename CJS outputs to .cjs so Node respects parent package "type": "module"
const cjsDir = path.join(pkgRoot, "dist", "cjs");
for (const file of fs.readdirSync(cjsDir)) {
  if (file.endsWith(".js")) {
    const full = path.join(cjsDir, file);
    const content = fs
      .readFileSync(full, "utf-8")
      .replace(/require\("\.\/([^"]+)\.js"\)/g, 'require("./$1.cjs")')
      .replace(/require\("\.\/errors"\)/g, 'require("./errors.cjs")');
    fs.writeFileSync(full.replace(/\.js$/, ".cjs"), content, "utf-8");
    fs.unlinkSync(full);
  }
}
console.log("@cinnabargate/sdk built (ESM + CJS + types).");
