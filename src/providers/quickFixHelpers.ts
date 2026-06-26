/**
 * Pure (VS Code-independent) helpers backing the FLUKA quick fixes: choosing the
 * nearest valid numeric codes, stripping a leading sign, and rounding to an
 * integer. Kept free of any `vscode` import so they can be unit-tested in plain
 * Node (CLAUDE.md: each provider has its own test file).
 */

/**
 * Returns up to `maxResults` of `candidates` nearest to `value` by absolute
 * numeric distance, closest first (ties broken by the smaller value).
 *
 * @param value - The current (invalid) numeric value.
 * @param candidates - The valid numeric codes to choose from.
 * @param maxResults - The maximum number of suggestions to return.
 * @returns The nearest candidate codes, nearest first.
 */
export function nearestNumbers(value: number, candidates: readonly number[], maxResults: number): number[] {
  return [...candidates]
    .sort((a, b) => Math.abs(a - value) - Math.abs(b - value) || a - b)
    .slice(0, Math.max(0, maxResults));
}

/**
 * Strips a single leading `+`/`-` sign from a numeric token, yielding its
 * magnitude form (e.g. `-3.5` → `3.5`). Tokens without a leading sign are
 * returned unchanged.
 *
 * @param token - The trimmed numeric token.
 * @returns The token without a leading sign.
 */
export function withoutLeadingSign(token: string): string {
  return token.replace(/^[+-]/, '');
}

/**
 * Formats the nearest integer to `value` as a plain decimal string.
 *
 * @param value - The (non-integer) numeric value.
 * @returns The rounded integer as a string.
 */
export function roundedInt(value: number): string {
  return String(Math.round(value));
}
