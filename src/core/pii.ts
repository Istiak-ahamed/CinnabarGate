export interface RedactionResult {
  redacted: string;
  redactionCount: number;
  placeholders: Record<string, string>;
  typesDetected: string[];
}

interface RedactionRule {
  type: string;
  pattern: RegExp;
}

const RULES: RedactionRule[] = [
  { type: "OPENAI_KEY", pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { type: "GOOGLE_KEY", pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { type: "GITHUB_TOKEN", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { type: "CINNABAR_KEY", pattern: /\bcg-[a-f0-9]{16,}\b/gi },
  { type: "EMAIL", pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { type: "CARD", pattern: /\b(?:\d[ -]*?){13,16}\b/g },
  { type: "PHONE", pattern: /\+?\d{1,3}[\s.-]\(?\d{2,4}\)?[\s.-]\d{3,4}[\s.-]\d{3,4}\b/g },
];

export function redactPii(text: string): RedactionResult {
  let redacted = text;
  const placeholders: Record<string, string> = {};
  const types = new Set<string>();
  let count = 0;

  for (const rule of RULES) {
    redacted = redacted.replace(rule.pattern, (match) => {
      count += 1;
      types.add(rule.type);
      const token = `[REDACTED_${rule.type}_${count}]`;
      placeholders[token] = match;
      return token;
    });
  }

  return {
    redacted,
    redactionCount: count,
    placeholders,
    typesDetected: [...types],
  };
}

export function restorePii(text: string, placeholders: Record<string, string>): string {
  let out = text;
  for (const [token, original] of Object.entries(placeholders)) {
    out = out.split(token).join(original);
  }
  return out;
}
