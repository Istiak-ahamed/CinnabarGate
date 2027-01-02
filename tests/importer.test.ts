import { describe, expect, it } from "vitest";
import { parseKeyImportText } from "../src/core/importer.js";

const parse = (text: string) => parseKeyImportText(text, ".env").map(({ providerId, label, apiKey }) => ({ providerId, label, apiKey }));

describe("key import from .env text", () => {
  const groq = { providerId: "groq", label: "GROQ_API_KEY", apiKey: "gsk_1234567890" };

  it.each([
    ["a plain line", "GROQ_API_KEY=gsk_1234567890"],
    ["a shell export", "export GROQ_API_KEY=gsk_1234567890"],
    ["a quoted export", "export  GROQ_API_KEY='gsk_1234567890'"],
    ["a trailing comment", 'GROQ_API_KEY="gsk_1234567890"  # work account'],
  ])("reads %s", (_name, line) => {
    expect(parse(line)).toEqual([groq]);
  });

  it("keeps a # that is part of the value", () => {
    expect(parse("GROQ_API_KEY=gsk_12345#67890")[0].apiKey).toBe("gsk_12345#67890");
  });
});
