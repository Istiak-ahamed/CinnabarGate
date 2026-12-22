export interface CliContext {
  gatewayUrl: string;
  repoRoot: string;
  pidFile: string;
  args: string[];
  flags: Record<string, string | boolean>;
}

export interface CliCommand {
  name: string;
  summary: string;
  tier?: "core" | "pro";
  run: (ctx: CliContext) => Promise<number>;
}

/**
 * Extensible command registry so future Pro commands (`sync`, `team`, `cloud`, `license`)
 * can plug into `cinnabargate` without refactoring core command handlers.
 */
export class CommandRegistry {
  private readonly commands = new Map<string, CliCommand>();

  register(cmd: CliCommand): void {
    this.commands.set(cmd.name, cmd);
  }

  get(name: string): CliCommand | undefined {
    return this.commands.get(name);
  }

  list(): CliCommand[] {
    return [...this.commands.values()];
  }
}

export function parseArgs(argv: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq > 0) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next && !next.startsWith("--")) {
          flags[token.slice(2)] = next;
          i += 1;
        } else {
          flags[token.slice(2)] = true;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { positional, flags };
}
