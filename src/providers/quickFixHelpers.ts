/**
 * Pure (VS Code-independent) helpers backing the FLUKA quick fixes: choosing the
 * nearest valid numeric codes, stripping a leading sign, rounding to an integer,
 * and — crucially for a fixed-column format — computing the fixed-column field a
 * value occupies and padding a replacement so it fills exactly that field
 * (otherwise a length-changing edit shifts every downstream field out of its
 * columns). Kept free of any `vscode` import so they can be unit-tested in plain
 * Node (CLAUDE.md: each provider has its own test file).
 */
import { FLUKA_COLUMNS } from './flukaAnalysis';

/** Width, in columns, of each WHAT field. */
const FIELD_WIDTH = 10;

/** A fixed-column field's span: its 0-indexed start column and its width. */
export interface FieldBox {
  readonly start: number;
  readonly width: number;
}

/**
 * Returns the fixed-column field box containing a 0-indexed column: the card-name
 * field (cols 1-8), one of the six WHAT fields (10 cols each from col 11), or the
 * SDUM field (cols 71-80). Used to make a quick fix rewrite the whole field so
 * downstream fields keep their columns.
 *
 * @param column - A 0-indexed column on a card line.
 * @returns The containing field's start column and width.
 */
export function fieldBoxAtColumn(column: number): FieldBox {
  if (column >= FLUKA_COLUMNS.SDUM_START) {
    return { start: FLUKA_COLUMNS.SDUM_START, width: FLUKA_COLUMNS.MAX_LENGTH - FLUKA_COLUMNS.SDUM_START };
  }
  if (column >= FLUKA_COLUMNS.WHAT1_START) {
    const index = Math.floor((column - FLUKA_COLUMNS.WHAT1_START) / FIELD_WIDTH);
    return { start: FLUKA_COLUMNS.WHAT1_START + index * FIELD_WIDTH, width: FIELD_WIDTH };
  }
  return { start: 0, width: FLUKA_COLUMNS.CARD_END };
}

/**
 * Pads a replacement value to exactly `width` columns: right-justified for
 * numeric values (the E10.0 convention) or left-justified for names. Returns
 * `undefined` when the value is wider than the field, so the caller can decline
 * to offer a fix that would overflow into the next field.
 *
 * @param value - The replacement text (already trimmed).
 * @param width - The field width to fill.
 * @param justify - `'right'` for numbers, `'left'` for names/keywords.
 * @returns The padded value, or `undefined` if it does not fit.
 */
export function padFieldValue(value: string, width: number, justify: 'left' | 'right'): string | undefined {
  if (value.length > width) {
    return undefined;
  }
  return justify === 'right' ? value.padStart(width) : value.padEnd(width);
}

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
