import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "dist", "desktop-bundle");

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function dirStats(dir) {
  let files = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      const sub = dirStats(full);
      files += sub.files;
      bytes += sub.bytes;
    } else {
      files += 1;
      bytes += st.size;
    }
  }
  return { files, bytes };
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

copyRecursive(path.join(root, "dist", "server"), path.join(outDir, "dist", "server"));
copyRecursive(path.join(root, "dist", "web"), path.join(outDir, "dist", "web"));
copyRecursive(path.join(root, "electron"), path.join(outDir, "electron"));
copyRecursive(path.join(root, "assets"), path.join(outDir, "assets"));
copyRecursive(path.join(root, "README.md"), path.join(outDir, "README.md"));
copyRecursive(path.join(root, ".env.example"), path.join(outDir, ".env.example"));

const manifest = {
  app: "CinnabarGate",
  version: "0.1.0",
  createdAt: new Date().toISOString(),
  note: "Real bundled assets only — zero fake padding.",
  ...dirStats(outDir),
};
fs.writeFileSync(path.join(outDir, "bundle-manifest.json"), JSON.stringify(manifest, null, 2));
console.log("CinnabarGate desktop bundle assembled:", manifest);
