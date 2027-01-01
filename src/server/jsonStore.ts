import fs from "node:fs";
import path from "node:path";

/** One JSON settings file. Without a path it does nothing, which keeps tests off the disk. */
export class JsonStore {
  constructor(private readonly filePath?: string) {}

  load(): unknown {
    if (!this.filePath || !fs.existsSync(this.filePath)) return undefined;
    try {
      return JSON.parse(fs.readFileSync(this.filePath, "utf-8"));
    } catch {
      return undefined; // a damaged file must not stop the gateway from starting
    }
  }

  save(value: unknown): void {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    // Write, then rename, so a crash cannot leave half a file. 0600: webhook URLs are secrets.
    const temp = `${this.filePath}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), { encoding: "utf-8", mode: 0o600 });
    fs.renameSync(temp, this.filePath);
  }
}
