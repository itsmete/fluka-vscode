/**
 * Pure (VS Code-independent) logic behind value completion inside a card's
 * WHAT/SDUM fields: which nominal values a field accepts, and where the token
 * being typed sits within its fixed-column field.
 *
 * A field's candidates come from three places, in this order:
 *  1. its closed `allowed` keyword set (an SDUM option list);
 *  2. the nominal-value catalogues it declares via `values` (particles,
 *     generalised particles for scoring, pre-defined materials);
 *  3. its closed `allowedNumbers` code set.
 * Values forbidden in the card's *current mode* (`disallowed`, e.g. a point-wise
 * -only quantity on a track-length USRBIN) are filtered out, so the list never
 * offers something the validator would immediately flag.
 *
 * Kept free of any `vscode` import so it can be unit-tested in plain Node.
 */
import { DocumentNames } from './documentNames';
import { FieldConstraint, FlukaValueSet } from './flukaConstraints';
import { FieldBox } from './quickFixHelpers';
import { FlukaValue, FlukaValueCatalogue } from './valueParser';

/** Characters that may appear inside a FLUKA name or number token (`E+&E-`, `C-(A)BAR`). */
const TOKEN_CHAR_RE = /[A-Za-z0-9+\-.&()]/;

/** Where a suggested value came from, used to label the completion item. */
export type SuggestionKind = 'option' | 'code' | FlukaValueSet;

/** A single value offered for a field. */
export interface ValueSuggestion {
  /** The text inserted (a FLUKA name, or a numeric code rendered as text). */
  readonly name: string;
  /** The numeric identifier the manual pairs with the name, when it gives one. */
  readonly code?: number;
  /** The manual's short description, possibly empty. */
  readonly description: string;
  /** Which catalogue or rule produced this value. */
  readonly kind: SuggestionKind;
}

/** The half-open column span `[start, end)` of the token being typed. */
export interface TokenSpan {
  readonly start: number;
  readonly end: number;
}

/** Normalises a name to the ≤8-column upper-case key FLUKA compares on. */
function enumKey(token: string): string {
  const upper = token.toUpperCase();
  return upper.length > 8 ? upper.slice(0, 8) : upper;
}

/**
 * Generalised-particle codes that denote a particle *family* rather than a scored
 * quantity. DISCARD accepts only these (manual Section 7.22.17, Note 6, line 9192:
 * "Only generalized particles with the following codes 201-207, 209 and 212-218
 * are handled").
 */
const FAMILY_CODES: ReadonlySet<number> = new Set([201, 202, 203, 204, 205, 206, 207, 209, 212, 213, 214, 215, 216, 217, 218]);

/** Picks the manual catalogue a value set names (`region` has none). */
function catalogueFor(set: FlukaValueSet, catalogue: FlukaValueCatalogue): readonly FlukaValue[] {
  switch (set) {
    case 'particle':
      return catalogue.particles;
    case 'scoring':
      return catalogue.generalized;
    case 'family':
      return catalogue.generalized.filter((value) => value.code !== undefined && FAMILY_CODES.has(value.code));
    case 'material':
      return catalogue.materials;
    case 'region':
      return [];
  }
}

/** Description attached to a name the input file defines itself. */
const DEFINED_HERE = 'defined in this input';

/**
 * Returns the values a field accepts, in the order they should be offered.
 * Mode-forbidden values are excluded, and a field FLUKA does not read in the
 * current mode offers nothing.
 *
 * Names the document defines itself (regions, and materials declared by MATERIAL
 * / COMPOUND) come before the manual's catalogue: they are what the author is
 * most likely reaching for.
 *
 * @param field - The *effective* field constraint (base merged with the active variant).
 * @param catalogue - The nominal-value catalogues parsed from the manual.
 * @param names - The names collected from the document, if available.
 * @returns The suggestions, de-duplicated by their ≤8-column key.
 */
export function suggestValues(
  field: FieldConstraint,
  catalogue: FlukaValueCatalogue,
  names?: DocumentNames
): ValueSuggestion[] {
  if (field.ignored) {
    return [];
  }
  const forbidden = new Set((field.disallowed ?? []).map(enumKey));
  const seen = new Set<string>();
  const suggestions: ValueSuggestion[] = [];

  const add = (name: string, kind: SuggestionKind, description: string, code?: number): void => {
    const key = enumKey(name);
    if (seen.has(key) || forbidden.has(key)) {
      return;
    }
    seen.add(key);
    suggestions.push(code !== undefined ? { name, kind, description, code } : { name, kind, description });
  };

  for (const option of field.allowed ?? []) {
    add(option, 'option', '');
  }
  for (const set of field.values ?? []) {
    if (set === 'region') {
      for (const region of names?.regions ?? []) {
        add(region, 'region', DEFINED_HERE);
      }
      continue;
    }
    if (set === 'material') {
      for (const material of names?.materials ?? []) {
        add(material, 'material', DEFINED_HERE);
      }
    }
    for (const value of catalogueFor(set, catalogue)) {
      add(value.name, set, value.description, value.code);
    }
  }
  for (const code of field.allowedNumbers ?? []) {
    add(String(code), 'code', '');
  }
  return suggestions;
}

/**
 * Returns the span of the token being typed at `column`, clamped to its
 * fixed-column field so a completion can never chew into a neighbouring field.
 *
 * @param lineText - The full text of the line.
 * @param column - The 0-indexed cursor column.
 * @param box - The field the cursor is in.
 */
export function tokenSpanInField(lineText: string, column: number, box: FieldBox): TokenSpan {
  const fieldEnd = Math.min(box.start + box.width, Math.max(lineText.length, box.start));
  const cursor = Math.max(box.start, Math.min(column, fieldEnd));

  let start = cursor;
  while (start > box.start && TOKEN_CHAR_RE.test(lineText[start - 1])) {
    start--;
  }
  let end = cursor;
  while (end < fieldEnd && end < lineText.length && TOKEN_CHAR_RE.test(lineText[end])) {
    end++;
  }
  return { start, end };
}

/**
 * Counts the blank columns immediately after `from`, up to the end of the field.
 * Inserting a value longer than the token it replaces can absorb these blanks
 * instead of pushing the following fields out of their columns.
 *
 * @param lineText - The full text of the line.
 * @param from - The 0-indexed column just past the token.
 * @param box - The field the token lives in.
 */
export function blanksAfterToken(lineText: string, from: number, box: FieldBox): number {
  const fieldEnd = Math.min(box.start + box.width, lineText.length);
  let count = 0;
  for (let i = from; i < fieldEnd && lineText[i] === ' '; i++) {
    count++;
  }
  return count;
}
