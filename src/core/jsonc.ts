/**
 * Minimal reader and editor for JSON with comments and trailing commas, the format of
 * Zed's settings.json and of several other agent configs. Updates are text edits, so
 * the user's comments, order and spacing stay as they were.
 */
interface JsonNode {
  value: unknown;
  start: number;
  end: number;
  members?: Map<string, JsonNode>;
  trailingComma?: boolean;
}

type JsonObject = Record<string, unknown>;

const SPACE_OR_COMMENT = /(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;
const STRING = /"(?:[^"\\\n]|\\.)*"/y;
const LITERAL = /-?\d[\d.eE+-]*|true|false|null/y;

function parseNode(text: string): JsonNode {
  let pos = 0;

  const take = (pattern: RegExp): string => {
    pattern.lastIndex = pos;
    const match = pattern.exec(text)?.[0] ?? "";
    pos += match.length;
    return match;
  };
  const skip = () => void take(SPACE_OR_COMMENT);
  const fail = (): never => {
    throw new SyntaxError(`Invalid JSON at position ${pos}`);
  };

  const readString = (): string => JSON.parse(take(STRING) || fail()) as string;

  // Reads "item, item, item" up to the closing bracket. Returns whether a comma came last.
  const readItems = (close: string, readItem: () => void): boolean => {
    let comma = false;
    pos += 1;
    for (let first = true; ; first = false) {
      skip();
      if (text[pos] === close) break;
      if (!first && !comma) fail();
      readItem();
      skip();
      comma = text[pos] === ",";
      if (comma) pos += 1;
    }
    pos += 1;
    return comma;
  };

  const readValue = (): JsonNode => {
    const start = pos;
    if (text[pos] === "{") {
      const members = new Map<string, JsonNode>();
      const trailingComma = readItems("}", () => {
        const key = readString();
        skip();
        if (text[pos] !== ":") fail();
        pos += 1;
        skip();
        // With a repeated key the last one wins, as in JSON.parse, and it must sort last.
        members.delete(key);
        members.set(key, readValue());
      });
      const value = Object.fromEntries([...members].map(([key, node]) => [key, node.value]));
      return { value, start, end: pos, members, trailingComma };
    }
    if (text[pos] === "[") {
      const value: unknown[] = [];
      readItems("]", () => value.push(readValue().value));
      return { value, start, end: pos };
    }
    const value = text[pos] === '"' ? readString() : (JSON.parse(take(LITERAL) || fail()) as unknown);
    return { value, start, end: pos };
  };

  skip();
  const root = readValue();
  skip();
  if (pos < text.length) fail();
  return root;
}

export function parseJsonc(text: string): unknown {
  return parseNode(text).value;
}

/** Writes every key of `next` that differs into `text`. Keys missing from `next` are kept. */
export function updateJsonc(text: string, next: JsonObject): string {
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const lineIndent = (at: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf("\n", at - 1) + 1))?.[0] ?? "";

  const visit = (node: JsonNode, target: JsonObject): void => {
    const members = node.members ?? new Map<string, JsonNode>();
    const last = [...members.values()].at(-1);
    const outer = lineIndent(node.start);
    const isMultiLine = last !== undefined && text.slice(node.start, last.start).includes("\n");
    const inner = isMultiLine ? lineIndent(last.start) : `${outer}${outer.includes("\t") ? "\t" : "  "}`;
    const unit = inner.includes("\t") ? "\t" : "  ";
    const print = (value: unknown) => JSON.stringify(value, null, unit).replace(/\n/g, `\n${inner}`);

    const added: string[] = [];
    for (const [key, value] of Object.entries(target)) {
      const current = members.get(key);
      if (!current) {
        added.push(`\n${inner}${JSON.stringify(key)}: ${print(value)}`);
      } else if (JSON.stringify(current.value) !== JSON.stringify(value)) {
        if (current.members && value && typeof value === "object" && !Array.isArray(value)) {
          visit(current, value as JsonObject);
        } else {
          edits.push({ start: current.start, end: current.end, text: print(value) });
        }
      }
    }
    if (added.length === 0) return;

    if (last && !node.trailingComma) edits.push({ start: last.end, end: last.end, text: "," });
    // Insert after any comment that follows the last member, on a line of its own.
    const close = node.end - 1;
    const at = text.slice(0, close).trimEnd().length;
    if (text.slice(at, close).includes("\n")) edits.push({ start: at, end: at, text: added.join(",") });
    else edits.push({ start: at, end: close, text: `${added.join(",")}\n${outer}` });
  };

  visit(parseNode(text), next);

  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return edits
    .map((edit, order) => ({ ...edit, order }))
    .sort((a, b) => b.start - a.start || b.order - a.order)
    .reduce((out, e) => out.slice(0, e.start) + e.text.replace(/\n/g, eol) + out.slice(e.end), text);
}
