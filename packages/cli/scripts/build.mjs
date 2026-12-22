import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const pkgRoot = process.cwd();
const repoRoot = path.resolve(pkgRoot, "../..");
const tscBin = path.join(repoRoot, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");

fs.rmSync(path.join(pkgRoot, "dist"), { recursive: true, force: true });
execSync(`"${tscBin}" -p tsconfig.json`, { stdio: "inherit", cwd: pkgRoot });

const entry = path.join(pkgRoot, "dist", "index.js");
const content = fs.readFileSync(entry, "utf-8");
if (!content.startsWith("#!/usr/bin/env node")) {
  fs.writeFileSync(entry, `#!/usr/bin/env node\n${content}`, "utf-8");
}
console.log("@cinnabargate/cli built.");
