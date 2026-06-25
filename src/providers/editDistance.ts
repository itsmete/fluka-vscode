/**
 * Pure (VS Code-independent) Levenshtein edit-distance helpers, used to suggest
 * the nearest valid FLUKA keyword for a typo (e.g. `MATERAIL` → `MATERIAL`) both
 * when reporting an unknown card and when offering a quick fix. Kept free of any
 * `vscode` import so it can be unit-tested in plain Node.
 */

/**
 * Computes the Levenshtein distance (minimum single-character insertions,
 * deletions or substitutions) between two strings, case-sensitively.
 *
 * @param a - First string.
 * @param b - Second string.
 * @returns The edit distance, ≥ 0.
 */
export function levenshtein(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  if (a.length === 0) {
    return b.length;
  }
  if (b.length === 0) {
    return a.length;
  }

  // Two-row dynamic programming; row[j] is the distance for b's first j chars.
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  let curr = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1, // deletion
        curr[j - 1] + 1, // insertion
        prev[j - 1] + cost // substitution
      );
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

/** A candidate match together with its distance from the query. */
interface ScoredMatch {
  readonly value: string;
  readonly distance: number;
}

/** Options for {@link nearestMatches}. */
export interface NearestOptions {
  /** Maximum edit distance to include (inclusive). */
  readonly maxDistance: number;
  /** Maximum number of matches to return. */
  readonly maxResults: number;
}

/**
 * Returns the candidates closest to `value` by case-insensitive edit distance,
 * within `maxDistance`, sorted by distance then alphabetically. The candidate
 * strings are returned verbatim (original casing preserved).
 *
 * @param value - The query token (e.g. a misspelled card or SDUM).
 * @param candidates - The valid values to match against.
 * @param options - Distance and result-count limits.
 * @returns The best matches, nearest first.
 */
export function nearestMatches(
  value: string,
  candidates: Iterable<string>,
  options: NearestOptions
): string[] {
  const query = value.toUpperCase();
  const scored: ScoredMatch[] = [];
  for (const candidate of candidates) {
    const distance = levenshtein(query, candidate.toUpperCase());
    if (distance <= options.maxDistance) {
      scored.push({ value: candidate, distance });
    }
  }
  scored.sort((a, b) => a.distance - b.distance || a.value.localeCompare(b.value));
  return scored.slice(0, options.maxResults).map((match) => match.value);
}
