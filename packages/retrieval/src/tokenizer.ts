/**
 * Deterministic bilingual text normalization and technical-code tokenization.
 * Preserves OEM/workshop identifiers (e.g. PA18480-D, EQ4008-C, KL-DE, 1F, 14A068)
 * while expanding delimited sub-tokens cleanly.
 */

const TOKEN_STOPWORDS = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "al",
  "en", "con", "sin", "por", "para", "que", "como", "cual", "cuales", "donde",
  "cuando", "entre", "sobre", "se", "su", "sus", "y", "o", "a", "e", "u",
  "the", "an", "and", "or", "of", "in", "on", "at", "to", "for", "from",
  "with", "without", "by", "what", "which", "where", "how", "is", "are",
  "was", "were", "be", "between", "into", "this", "that",
]);

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/(\d),(\d)/g, "$1.$2");
}

export function containsNormalized(haystack: string, needle: string): boolean {
  const normN = normalizeText(needle).trim();
  if (!normN) return false;
  return normalizeText(haystack).includes(normN);
}

export interface TokenizeOptions {
  dropStopwords?: boolean;
}

export function tokenize(input: string, options: TokenizeOptions = {}): string[] {
  const norm = normalizeText(input);
  const rawMatches = norm.match(/[a-z0-9]+(?:[./-][a-z0-9]+)*/g) ?? [];
  const out: string[] = [];

  for (const tok of rawMatches) {
    if (options.dropStopwords && TOKEN_STOPWORDS.has(tok)) {
      continue;
    }
    out.push(tok);
    if (tok.includes("-") || tok.includes("/") || tok.includes(".")) {
      // Also emit concatenated alphanumeric form for hyphenated codes (e.g. kl-de -> klde)
      const collapsed = tok.replace(/[-/.]+/g, "");
      if (collapsed.length >= 3 && collapsed !== tok) {
        out.push(collapsed);
      }
      for (const sub of tok.split(/[-/.]/)) {
        if (sub.length >= 2 && !(options.dropStopwords && TOKEN_STOPWORDS.has(sub))) {
          out.push(sub);
        }
      }
    }
  }
  return out;
}
