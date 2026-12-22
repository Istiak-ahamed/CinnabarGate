import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import pngToIco from "png-to-ico";

const root = process.cwd();
const svgPath = path.join(root, "assets", "cinnabargate.svg");
const outDir = path.join(root, "assets");
const svgBuffer = fs.readFileSync(svgPath);

await sharp(svgBuffer).resize(512, 512).png().toFile(path.join(outDir, "icon.png"));
await sharp(svgBuffer).resize(32, 32).png().toFile(path.join(outDir, "tray.png"));

const sizes = [16, 32, 48, 64, 128, 256];
const pngBuffers = await Promise.all(
  sizes.map((size) => sharp(svgBuffer).resize(size, size).png().toBuffer()),
);
const icoBuffer = await pngToIco(pngBuffers);
fs.writeFileSync(path.join(outDir, "icon.ico"), icoBuffer);

console.log("Generated real icons:", {
  png512: fs.statSync(path.join(outDir, "icon.png")).size,
  tray32: fs.statSync(path.join(outDir, "tray.png")).size,
  ico: fs.statSync(path.join(outDir, "icon.ico")).size,
});
