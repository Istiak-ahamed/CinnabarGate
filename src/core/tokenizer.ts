export interface TokenizeResult {
  textLength: number;
  wordCount: number;
  estimatedTokens: number;
  method: "offline-bpe-approx";
  sampleTokens: string[];
}

const BPE_SPLIT_RE =
  /'s|'t|'re|'ve|'m|'ll|'d|[A-Za-z]+|[0-9]{1,3}|[^\sA-Za-z0-9]+|\s+/g;

/**
 * Deterministic offline BPE-style token estimator.
 * Splits words into ~4-character subword pieces to approximate modern cl100k/o200k counts
 * with zero network calls or external vocab downloads.
 */
export function estimateTokensOffline(text: string): TokenizeResult {
  if (!text) {
    return {
      textLength: 0,
      wordCount: 0,
      estimatedTokens: 0,
      method: "offline-bpe-approx",
      sampleTokens: [],
    };
  }

  const rawPieces = text.match(BPE_SPLIT_RE) ?? [];
  const tokens: string[] = [];

  for (const piece of rawPieces) {
    if (/^\s+$/.test(piece)) {
      if (piece.length > 2) tokens.push(piece);
      continue;
    }
    if (piece.length <= 4) {
      tokens.push(piece);
    } else {
      for (let i = 0; i < piece.length; i += 4) {
        tokens.push(piece.slice(i, i + 4));
      }
    }
  }

  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  return {
    textLength: text.length,
    wordCount: words,
    estimatedTokens: tokens.length,
    method: "offline-bpe-approx",
    sampleTokens: tokens.slice(0, 60),
  };
}
