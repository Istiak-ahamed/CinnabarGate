import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  AGENT_SPECS,
  buildLineDiff,
  generatePatchedConfig,
  resolveAgentConfigPath,
  type AgentSpec,
  type DiffLine,
} from "../core/agents.js";

export interface AgentStatus extends AgentSpec {
  configPath: string;
  exists: boolean;
  hasBackup: boolean;
}

export interface AgentPatchPreview {
  id: string;
  configPath: string;
  exists: boolean;
  before: string;
  after: string;
  diff: DiffLine[];
}

/** Whether a config already points at CinnabarGate: every patch writes its URL, its name or a cg- key. */
function isPatched(content: string, gatewayUrl: string): boolean {
  return content.includes(gatewayUrl.replace(/\/+$/, "")) || /cinnabar|\bcg-[\w-]{8,}/i.test(content);
}

export class AgentConfigurator {
  private readonly homeDir: string;

  constructor(homeDir = os.homedir()) {
    this.homeDir = homeDir;
  }

  getSpec(id: string): AgentSpec | undefined {
    return AGENT_SPECS.find((s) => s.id === id);
  }

  list(): AgentStatus[] {
    return AGENT_SPECS.map((spec) => {
      const configPath = resolveAgentConfigPath(spec, this.homeDir);
      return {
        ...spec,
        configPath,
        exists: fs.existsSync(configPath),
        hasBackup: fs.existsSync(`${configPath}.bak`),
      };
    });
  }

  inspect(id: string): AgentStatus {
    const spec = this.getSpec(id);
    if (!spec) throw new Error(`Unknown agent "${id}"`);
    const configPath = resolveAgentConfigPath(spec, this.homeDir);
    return {
      ...spec,
      configPath,
      exists: fs.existsSync(configPath),
      hasBackup: fs.existsSync(`${configPath}.bak`),
    };
  }

  previewPatch(
    id: string,
    options: { gatewayUrl: string; apiKey?: string; model?: string },
  ): AgentPatchPreview {
    const spec = this.getSpec(id);
    if (!spec) throw new Error(`Unknown agent "${id}"`);
    const configPath = resolveAgentConfigPath(spec, this.homeDir);
    const exists = fs.existsSync(configPath);
    const before = exists ? fs.readFileSync(configPath, "utf-8") : "";
    const after = generatePatchedConfig(
      spec,
      before,
      options.gatewayUrl,
      options.apiKey ?? "",
      options.model,
    );
    return {
      id,
      configPath,
      exists,
      before,
      after,
      diff: buildLineDiff(before, after),
    };
  }

  applyPatch(
    id: string,
    options: { gatewayUrl: string; apiKey?: string; model?: string },
  ): { applied: true; configPath: string; backupPath: string | null } {
    const preview = this.previewPatch(id, options);
    fs.mkdirSync(path.dirname(preview.configPath), { recursive: true });
    let backupPath: string | null = null;
    if (preview.exists) {
      backupPath = `${preview.configPath}.bak`;
      // Applying twice must not replace the user's original with our own patched file.
      const keepOriginal = fs.existsSync(backupPath) && isPatched(preview.before, options.gatewayUrl);
      if (!keepOriginal) fs.copyFileSync(preview.configPath, backupPath);
    }
    fs.writeFileSync(preview.configPath, preview.after, "utf-8");
    return { applied: true, configPath: preview.configPath, backupPath };
  }

  restoreBackup(id: string): { restored: boolean; configPath: string } {
    const spec = this.getSpec(id);
    if (!spec) throw new Error(`Unknown agent "${id}"`);
    const configPath = resolveAgentConfigPath(spec, this.homeDir);
    const backupPath = `${configPath}.bak`;
    if (!fs.existsSync(backupPath)) {
      return { restored: false, configPath };
    }
    fs.copyFileSync(backupPath, configPath);
    return { restored: true, configPath };
  }
}
