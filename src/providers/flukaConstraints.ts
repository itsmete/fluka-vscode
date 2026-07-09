/**
 * Pure (VS Code-independent) constraint model and validation engine for FLUKA
 * command cards.
 *
 * Beyond the fixed-column *layout* rules in `flukaAnalysis.ts`, this layer knows
 * what each card's WHAT/SDUM fields are *allowed to contain* — data type, sign,
 * range, enumerated SDUM options, required fields — plus a few whole-document
 * rules (singleton cards, cards that must be paired). The rules themselves are
 * data, authored in `src/data/flukaConstraintData.ts` and shipped as
 * `resources/fluka-constraints.json`; this module only interprets them. Keeping
 * it free of any `vscode` import lets the engine be unit-tested in plain Node.
 *
 * The schema is intentionally open-ended (CLAUDE.md / earlier metadata work):
 * new constraint keys can be added without breaking the engine, which ignores
 * what it does not understand. Every check is conservative — it emits a
 * diagnostic only when the manual is unambiguous — because a false positive on a
 * valid input is worse than a missed check. When the document uses free-format
 * input (a FREE or GLOBAL card), fixed-column parsing is unreliable and all
 * constraint checks are skipped.
 */
import { canonicalCardName, CARD_KEYWORDS, FLUKA_COLUMNS, FlukaDiagnostic, stripInlineComment } from './flukaAnalysis';
import { nearestMatches } from './editDistance';

/** The data type a numeric/string field is expected to hold. */
export type FlukaDataType = 'real' | 'integer' | 'name';

/** A sign/zero restriction on a numeric field value. */
export type FlukaSign = 'positive' | 'negative' | 'non-negative' | 'non-positive' | 'non-zero';

/**
 * A catalogue of nominal (named) values a field accepts, harvested from the
 * manual by `valueParser.ts`. Used to offer value completions inside the field:
 * `particle` = transportable particles (Section 5.1); `scoring` = generalised
 * particles, usable only for scoring (Section 5.1); `family` = the particle-family
 * subset of those that DISCARD accepts (codes 201-207, 209, 212-218, manual Note 6);
 * `material` = the pre-defined materials (Section 5.2).
 *
 * `region` has no manual catalogue: region names are whatever the input calls
 * them, so they are collected from the document itself (see `documentNames.ts`).
 */
export type FlukaValueSet = 'particle' | 'scoring' | 'family' | 'material' | 'region';

/** Constraints on a single WHAT/SDUM field of a card. */
export interface FieldConstraint {
  /** Field identifier: `WHAT(1)`..`WHAT(6)` or `SDUM`. */
  readonly id: string;
  /** Primary expected type. Omit to accept anything. */
  readonly type?: FlukaDataType;
  /** When `true`, a numeric field also accepts an alphabetic name (name-based input). */
  readonly allowName?: boolean;
  /** Sign/zero restriction, applied only when the value parses as a number. */
  readonly sign?: FlukaSign;
  /** Inclusive lower bound for a numeric value. */
  readonly min?: number;
  /** Inclusive upper bound for a numeric value. */
  readonly max?: number;
  /** Case-insensitive set of permitted values (compared on the ≤8-char form); for SDUM option lists. */
  readonly allowed?: readonly string[];
  /** Closed set of permitted *numeric* codes, compared numerically (e.g. a binning-type code). */
  readonly allowedNumbers?: readonly number[];
  /** Case-insensitive set of values that are *not* permitted here (the inverse of {@link allowed}); for mode-forbidden options. */
  readonly disallowed?: readonly string[];
  /** Clarifying phrase appended to an `allowed`/`disallowed` message, e.g. naming the active mode. */
  readonly note?: string;
  /**
   * Nominal-value catalogues this field accepts a name from. Purely advisory: it
   * drives value completion and never rejects input (the catalogues are large and
   * a user may legitimately name their own material).
   */
  readonly values?: readonly FlukaValueSet[];
  /** When `true`, the field must not be left blank if the card is present. */
  readonly required?: boolean;
  /**
   * When `true`, FLUKA does not read this field in the current mode: any value
   * is silently ignored. Used on variant fields to hint (at `information` level)
   * that a value placed here has no effect. Never an error.
   */
  readonly ignored?: boolean;
}

/**
 * Selects when a card variant's field constraints apply, based on the value of
 * one of the card's own fields (its "mode" selector — usually the SDUM keyword
 * or a numeric WHAT code). Exactly one kind of condition is given per selector.
 */
export interface ModeSelector {
  /** The field whose value selects the mode: `SDUM` or `WHAT(n)`. */
  readonly field: string;
  /** Matches when the selector field is left blank. */
  readonly blank?: boolean;
  /** Matches when the selector field, read as a name (≤8-col, case-insensitive), equals one of these. */
  readonly equals?: readonly string[];
  /** Matches when the selector field parses as a number ≥ this bound (combined with {@link numMax} for a range). */
  readonly numMin?: number;
  /** Matches when the selector field parses as a number ≤ this bound. */
  readonly numMax?: number;
}

/**
 * A mode-dependent set of field constraints, active only when {@link when}
 * matches. Variant fields override the card's base fields with the same id
 * (e.g. they add a sign restriction that only holds in one mode), so a card's
 * WHAT meaning can change with its SDUM or a selector WHAT without false
 * positives in the other modes.
 */
export interface CardVariant {
  /** The condition under which these field constraints apply. */
  readonly when: ModeSelector;
  /** Field constraints active in this mode; merged over the base fields by id. */
  readonly fields: readonly FieldConstraint[];
  /** Human-readable label for the mode (documentation only). */
  readonly label?: string;
}

/** Constraints on a whole card: its fields plus document-level rules. */
export interface CardConstraint {
  /** Canonical (≤8-column) card name this applies to. */
  readonly name: string;
  /** When `true`, the card may appear at most once in a document. */
  readonly singleton?: boolean;
  /** Another card that must also be present whenever this one is (e.g. GEOBEGIN ↔ GEOEND). */
  readonly pairsWith?: string;
  /** Per-field constraints that always apply. */
  readonly fields?: readonly FieldConstraint[];
  /** Mode-dependent field constraints, layered over {@link fields} when their selector matches. */
  readonly variants?: readonly CardVariant[];
  /**
   * When `true`, the card is documented but not implemented in FLUKA itself (the
   * manual marks it "NOT IMPLEMENTED YET"). Using it has no effect; a warning is
   * raised and the card's other field/document checks are skipped.
   */
  readonly notAvailable?: boolean;
}

/** Stable diagnostic codes for each constraint rule, surfaced as the diagnostic code. */
export const CONSTRAINT_RULE = {
  TYPE: 'fluka.value-type',
  SIGN: 'fluka.value-sign',
  RANGE: 'fluka.value-range',
  INTEGER: 'fluka.value-integer',
  ENUM: 'fluka.sdum-option',
  REQUIRED: 'fluka.required-field',
  SINGLETON: 'fluka.duplicate-card',
  PAIR: 'fluka.missing-pair',
  UNKNOWN_CARD: 'fluka.unknown-card',
  NOT_AVAILABLE: 'fluka.card-not-available',
  IGNORED_FIELD: 'fluka.field-ignored'
} as const;

/** Width, in columns, of each WHAT field. */
const FIELD_WIDTH = 10;

/**
 * Maps a 0-indexed character column to the field identifier whose fixed-column
 * span contains it: `WHAT(1)`..`WHAT(6)`, `SDUM`, or `''` for the card-name area.
 * Used by the quick-fix provider to find which field a diagnostic points at.
 *
 * @param column - The 0-indexed column.
 * @returns The field id, or `''` if the column is in the card-name field.
 */
export function fieldIdAtColumn(column: number): string {
  if (column >= FLUKA_COLUMNS.SDUM_START) {
    return 'SDUM';
  }
  if (column >= FLUKA_COLUMNS.WHAT1_START) {
    return `WHAT(${Math.floor((column - FLUKA_COLUMNS.WHAT1_START) / FIELD_WIDTH) + 1})`;
  }
  return '';
}

/**
 * Indexes a list of card constraints by canonical name for O(1) lookup.
 *
 * @param constraints - The card constraints to index.
 * @returns A map from canonical card name to its constraint.
 */
export function indexConstraints(constraints: readonly CardConstraint[]): Map<string, CardConstraint> {
  const index = new Map<string, CardConstraint>();
  for (const constraint of constraints) {
    index.set(constraint.name, constraint);
  }
  return index;
}

/**
 * Parses a FLUKA fixed-format real. Accepts Fortran `D` exponents and the
 * letter-less implicit-exponent form a Fortran E-field reader allows
 * (e.g. `1.5+3` = 1.5e3, `6.02-7` = 6.02e-7).
 *
 * @param token - A trimmed, non-empty field token.
 * @returns The numeric value, or `undefined` if the token is not a number.
 */
export function parseFlukaNumber(token: string): number | undefined {
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eEdD][+-]?\d+|[+-]\d+)?$/.test(token)) {
    return undefined;
  }
  // Normalise Fortran exponents: `D`/`d` -> `e`, and a bare trailing signed
  // exponent (digit/dot immediately followed by `+`/`-` and digits) -> `…e±n`.
  const normalized = token.replace(/[dD]/, 'e').replace(/([0-9.])([+-]\d+)$/, '$1e$2');
  return Number(normalized);
}

/** A field token together with the column span it occupies on its line. */
interface FieldToken {
  readonly token: string;
  readonly startCol: number;
  readonly endCol: number;
}

/**
 * Extracts the trimmed token and its column span from a fixed-width field slice.
 *
 * @param raw - The raw 10-column slice of the line for this field.
 * @param fieldStart - The 0-indexed column where the field begins.
 * @returns The token (possibly empty) and the columns it spans.
 */
function readField(raw: string, fieldStart: number): FieldToken {
  const token = raw.trim();
  if (token === '') {
    return { token: '', startCol: fieldStart, endCol: fieldStart + FIELD_WIDTH };
  }
  const lead = raw.length - raw.trimStart().length;
  return { token, startCol: fieldStart + lead, endCol: fieldStart + lead + token.length };
}

/** A parsed card record: the card name plus its six WHATs and SDUM, with positions. */
interface CardRecord {
  readonly name: string;
  readonly fields: ReadonlyMap<string, FieldToken>;
}

/**
 * Parses a line into a card record if (and only if) its columns 1-8 hold a
 * recognised card keyword. Comment, continuation, geometry and data lines return
 * `undefined`.
 *
 * @param line - The raw line text (terminator already stripped).
 * @returns The parsed record, or `undefined` if the line is not a command card.
 */
function parseCardRecord(line: string): CardRecord | undefined {
  const rawName = line.slice(0, FLUKA_COLUMNS.CARD_END).trim();
  if (!CARD_KEYWORDS.has(rawName)) {
    return undefined;
  }
  const fields = new Map<string, FieldToken>();
  for (let i = 0; i < 6; i++) {
    const start = FLUKA_COLUMNS.WHAT1_START + i * FIELD_WIDTH;
    fields.set(`WHAT(${i + 1})`, readField(line.slice(start, start + FIELD_WIDTH), start));
  }
  fields.set('SDUM', readField(line.slice(FLUKA_COLUMNS.SDUM_START, FLUKA_COLUMNS.MAX_LENGTH), FLUKA_COLUMNS.SDUM_START));
  // Resolve short spellings (e.g. BEAMPOS) to the canonical constraint key.
  return { name: canonicalCardName(rawName), fields };
}

/**
 * Returns `true` when the value violates the given sign restriction.
 *
 * @param value - The numeric field value.
 * @param sign - The required sign restriction.
 */
function violatesSign(value: number, sign: FlukaSign): boolean {
  switch (sign) {
    case 'positive':
      return !(value > 0);
    case 'negative':
      return !(value < 0);
    case 'non-negative':
      return !(value >= 0);
    case 'non-positive':
      return !(value <= 0);
    case 'non-zero':
      return value === 0;
  }
}

/** Human-readable phrase describing a sign restriction, for diagnostic messages. */
function signPhrase(sign: FlukaSign): string {
  switch (sign) {
    case 'positive':
      return 'be positive (> 0)';
    case 'negative':
      return 'be negative (< 0)';
    case 'non-negative':
      return 'be zero or positive (≥ 0)';
    case 'non-positive':
      return 'be zero or negative (≤ 0)';
    case 'non-zero':
      return 'not be zero';
  }
}

/** Normalises a name to the ≤8-column upper-case key used for enum comparison. */
function enumKey(token: string): string {
  const upper = token.toUpperCase();
  return upper.length > 8 ? upper.slice(0, 8) : upper;
}

/**
 * Validates one field token against its constraint, appending any diagnostics.
 *
 * @param line - The 0-indexed line number, for reporting.
 * @param card - The card name, for messages.
 * @param field - The field constraint to apply.
 * @param token - The parsed field token and its position.
 * @param sink - The array diagnostics are pushed onto.
 */
function validateField(
  line: number,
  card: string,
  field: FieldConstraint,
  token: FieldToken,
  sink: FlukaDiagnostic[]
): void {
  const base = { line, startCol: token.startCol, endCol: token.endCol, severity: 'warning' as const };

  if (token.token === '') {
    if (field.required) {
      sink.push({
        ...base,
        message: `${card}: ${field.id} is required.`,
        code: CONSTRAINT_RULE.REQUIRED
      });
    }
    return;
  }

  // A value placed in a field FLUKA does not read in the current mode is silently
  // ignored — never an error, but worth an informational hint, and no other check
  // is meaningful on it. `note` carries the active mode's label (see effectiveFields).
  if (field.ignored) {
    sink.push({
      ...base,
      severity: 'information',
      message: `${card}: ${field.id} is not used${field.note ? ` for the ${field.note} option` : ''} and is silently ignored by FLUKA4.`,
      code: CONSTRAINT_RULE.IGNORED_FIELD
    });
    return;
  }

  const value = parseFlukaNumber(token.token);

  if (value === undefined) {
    // A name (non-numeric) token. Closed keyword sets and mode-forbidden sets are
    // checked here; otherwise a name is only valid for name/name-based fields.
    if (field.allowed && field.allowed.length > 0) {
      if (!field.allowed.map(enumKey).includes(enumKey(token.token))) {
        sink.push({
          ...base,
          message: `${card}: ${field.id} = "${token.token}" is not a recognised option. Expected one of: ${field.allowed.join(', ')}.`,
          code: CONSTRAINT_RULE.ENUM
        });
      }
      return;
    }
    if (field.disallowed && field.disallowed.length > 0 && field.disallowed.map(enumKey).includes(enumKey(token.token))) {
      sink.push({
        ...base,
        message: `${card}: ${field.id} = "${token.token}" is not allowed here${field.note ? ` ${field.note}` : ''}.`,
        code: CONSTRAINT_RULE.ENUM
      });
      return;
    }
    // A non-numeric token is fine for name fields (or numeric fields that also
    // accept a name in name-based input); otherwise it's a type error.
    if (field.type && field.type !== 'name' && !field.allowName) {
      sink.push({
        ...base,
        message: `${card}: ${field.id} expects a ${field.type} value, but got "${token.token}".`,
        code: CONSTRAINT_RULE.TYPE
      });
    }
    return;
  }

  // A numeric token. A closed numeric-code set takes precedence; otherwise a
  // closed *name* set means a number is itself an invalid option.
  if (field.allowedNumbers && field.allowedNumbers.length > 0) {
    if (!field.allowedNumbers.includes(value)) {
      sink.push({
        ...base,
        message: `${card}: ${field.id} = ${token.token} is not a recognised option. Expected one of: ${field.allowedNumbers.join(', ')}.`,
        code: CONSTRAINT_RULE.ENUM
      });
      return;
    }
  } else if (field.allowed && field.allowed.length > 0) {
    sink.push({
      ...base,
      message: `${card}: ${field.id} = "${token.token}" is not a recognised option. Expected one of: ${field.allowed.join(', ')}.`,
      code: CONSTRAINT_RULE.ENUM
    });
    return;
  }

  if (field.type === 'integer' && !Number.isInteger(value)) {
    sink.push({
      ...base,
      message: `${card}: ${field.id} expects an integer value, but got ${token.token}.`,
      code: CONSTRAINT_RULE.INTEGER
    });
  }

  if (field.sign && violatesSign(value, field.sign)) {
    sink.push({
      ...base,
      message: `${card}: ${field.id} must ${signPhrase(field.sign)}, but got ${token.token}.`,
      code: CONSTRAINT_RULE.SIGN
    });
  }

  if (field.min !== undefined && value < field.min) {
    sink.push({
      ...base,
      message: `${card}: ${field.id} must be ≥ ${field.min}, but got ${token.token}.`,
      code: CONSTRAINT_RULE.RANGE
    });
  }
  if (field.max !== undefined && value > field.max) {
    sink.push({
      ...base,
      message: `${card}: ${field.id} must be ≤ ${field.max}, but got ${token.token}.`,
      code: CONSTRAINT_RULE.RANGE
    });
  }
}

/**
 * Returns `true` when a GLOBAL card requests free-format input for all commands
 * (WHAT(4) = 2 or 3, manual 7.22.31). A GLOBAL with the default WHAT(4) (1 =
 * name-based fixed) or 4 (numeric fixed) keeps the document in fixed format, so
 * its mere presence must NOT disable the column-based checks.
 *
 * @param records - The parsed card records of the document.
 */
function globalRequestsFreeFormat(records: readonly CardRecord[]): boolean {
  return records.some((record) => {
    if (record.name !== 'GLOBAL') {
      return false;
    }
    const w4 = parseFlukaNumber(record.fields.get('WHAT(4)')?.token ?? '');
    return w4 === 2 || w4 === 3;
  });
}

/**
 * Returns `true` when the line is the *continuation* card of a two-card option
 * (USRBIN, USRBDX, DETECT, …), identified by an `&` (or `&&`) in the SDUM field.
 * On such a line the WHAT columns hold positional data (mesh bounds, region
 * lists) rather than the first card's fields, so field-level checks are skipped.
 *
 * @param record - The parsed card record.
 */
function isContinuationLine(record: CardRecord): boolean {
  const sdum = record.fields.get('SDUM')?.token ?? '';
  return sdum === '&' || sdum === '&&';
}

/**
 * Returns `true` when a card's mode selector matches the given record, i.e. the
 * selector field is blank / equals a listed keyword / falls in a numeric range.
 *
 * @param record - The parsed card record.
 * @param selector - The mode condition to test.
 */
function selectorMatches(record: CardRecord, selector: ModeSelector): boolean {
  const token = record.fields.get(selector.field)?.token ?? '';
  if (selector.blank) {
    return token === '';
  }
  if (selector.equals) {
    return selector.equals.map(enumKey).includes(enumKey(token));
  }
  if (selector.numMin !== undefined || selector.numMax !== undefined) {
    const value = parseFlukaNumber(token);
    if (value === undefined) {
      return false;
    }
    if (selector.numMin !== undefined && value < selector.numMin) {
      return false;
    }
    if (selector.numMax !== undefined && value > selector.numMax) {
      return false;
    }
    return true;
  }
  return false;
}

/**
 * Computes the effective field constraints for a card occurrence: its base
 * fields, with every matching variant's fields merged on top (by field id, so a
 * variant can add a sign/enum rule that only holds in its mode).
 *
 * @param constraint - The card constraint.
 * @param record - The parsed card record (its mode selectors are read from this).
 * @returns The merged field constraints to validate.
 */
function effectiveFields(constraint: CardConstraint, record: CardRecord): FieldConstraint[] {
  const byId = new Map<string, FieldConstraint>();
  for (const field of constraint.fields ?? []) {
    byId.set(field.id, field);
  }
  for (const variant of constraint.variants ?? []) {
    if (selectorMatches(record, variant.when)) {
      for (const field of variant.fields) {
        const base = byId.get(field.id);
        let merged = base ? { ...base, ...field } : { ...field };
        // For a field unused in this mode, carry the mode's label in `note` so the
        // hint can name the concrete option instead of an abstract "mode".
        if (merged.ignored && merged.note === undefined && variant.label !== undefined) {
          merged = { ...merged, note: variant.label };
        }
        byId.set(field.id, merged);
      }
    }
  }
  return [...byId.values()];
}

/**
 * Resolves the *effective* field constraint at a column of a card line: the
 * card's base field for that column, merged with any mode variant whose selector
 * matches the line (so e.g. a mode-forbidden value set is visible). Returns
 * `undefined` when the line is not a recognised, available command card, is a
 * continuation card, or the column falls outside a constrained field.
 *
 * Used by the value-completion and quick-fix providers, which need the same
 * mode-aware view of a field that the validator uses.
 *
 * @param lineText - The raw text of the line (terminator stripped).
 * @param column - A 0-indexed column on that line.
 * @param constraints - The constraint index from {@link indexConstraints}.
 * @returns The owning card constraint and the effective field, if any.
 */
export function effectiveFieldAt(
  lineText: string,
  column: number,
  constraints: Map<string, CardConstraint>
): { readonly card: CardConstraint; readonly field: FieldConstraint } | undefined {
  const record = parseCardRecord(stripInlineComment(lineText));
  if (!record || isContinuationLine(record)) {
    return undefined;
  }
  const constraint = constraints.get(record.name);
  if (!constraint || constraint.notAvailable) {
    return undefined;
  }
  const fieldId = fieldIdAtColumn(column);
  if (fieldId === '') {
    return undefined;
  }
  const field = effectiveFields(constraint, record).find((candidate) => candidate.id === fieldId);
  return field ? { card: constraint, field } : undefined;
}

/** Matches a card-name token at the start of a line (a card name starts in column 1 with a letter). */
const LINE_CARD_TOKEN_RE = /^[A-Za-z][A-Za-z0-9-]*/;

/**
 * Joins choices into a grammatical English list: `a`, `a or b`, `a, b, or c`.
 *
 * @param items - The choices, in preferred order.
 * @returns The formatted list.
 */
function formatChoices(items: readonly string[]): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  if (items.length === 2) {
    return `${items[0]} or ${items[1]}`;
  }
  return `${items.slice(0, -1).join(', ')}, or ${items[items.length - 1]}`;
}

/**
 * Detects misspelled command cards — a fatal error in FLUKA. A line is only
 * considered when it starts a command in column 1 (letter-led), is outside a
 * GEOBEGIN…GEOEND geometry block, and is not the free-text line following a
 * TITLE. To avoid false positives on filenames, free text and geometry bodies,
 * an unknown token is reported ONLY when it is a near-miss (small edit distance)
 * of a real card keyword — in which case the close matches are the suggestion.
 *
 * @param lines - The document lines (terminators stripped).
 * @returns Diagnostics for likely card-name typos.
 */
function detectUnknownCards(lines: readonly string[]): FlukaDiagnostic[] {
  const diagnostics: FlukaDiagnostic[] = [];
  let inGeometry = false;
  let previousWasTitle = false;
  // A card whose following line is free text (not a card): OPEN's filename line
  // and PLOTGEOM's title line. Such a line must not be near-miss checked.
  let previousOpensFreeText = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = LINE_CARD_TOKEN_RE.exec(line);
    const token = match ? match[0].slice(0, FLUKA_COLUMNS.CARD_END).toUpperCase() : '';

    // GEOEND re-opens normal card territory; do this before the check so the
    // GEOEND line itself is treated as outside the block.
    if (token === 'GEOEND') {
      inGeometry = false;
    }

    const onFreeTextLine = previousWasTitle || previousOpensFreeText;
    if (match && token !== '' && !inGeometry && !onFreeTextLine && !CARD_KEYWORDS.has(token)) {
      // Short tokens demand an exact-ish match (distance 1) to avoid noise;
      // longer tokens may differ by up to 2 and still be an obvious typo.
      const maxDistance = token.length <= 5 ? 1 : 2;
      const suggestions =
        token.length >= 3 ? nearestMatches(token, CARD_KEYWORDS, { maxDistance, maxResults: 3 }) : [];
      if (suggestions.length > 0) {
        diagnostics.push({
          line: i,
          startCol: 0,
          endCol: Math.min(match[0].length, FLUKA_COLUMNS.CARD_END),
          message: `Unknown FLUKA4 card "${token}". Did you mean ${formatChoices(suggestions)}?`,
          // 'warning', not 'error': this is a fuzzy near-miss guess, so a false
          // positive must not look like a hard failure.
          severity: 'warning',
          code: CONSTRAINT_RULE.UNKNOWN_CARD
        });
      }
    }

    // GEOBEGIN opens a geometry block for the following lines.
    if (token === 'GEOBEGIN') {
      inGeometry = true;
    }
    previousWasTitle = token === 'TITLE';
    // PLOTGEOM is followed by its own input lines only when WHAT(6) is 0 (the
    // default); otherwise that input is read from an external file. OPEN is
    // followed by a filename line, except in SCRATCH mode (no filename).
    const openSdum = line.slice(FLUKA_COLUMNS.SDUM_START, FLUKA_COLUMNS.MAX_LENGTH).trim().toUpperCase();
    const what6Start = FLUKA_COLUMNS.WHAT1_START + 5 * FIELD_WIDTH;
    const plotUnit = parseFlukaNumber(line.slice(what6Start, what6Start + FIELD_WIDTH).trim());
    previousOpensFreeText =
      (token === 'PLOTGEOM' && (plotUnit === undefined || plotUnit === 0)) ||
      (token === 'OPEN' && openSdum !== 'SCRATCH');
  }

  return diagnostics;
}

/**
 * Validates a full FLUKA document against the given card constraints and returns
 * all diagnostics found (field-level type/sign/range/enum/required checks plus
 * document-level singleton and pairing checks).
 *
 * @param text - The entire document text (LF or CRLF).
 * @param constraints - The constraint index produced by {@link indexConstraints}.
 * @returns The diagnostics in document order.
 */
export function validateFlukaConstraints(
  text: string,
  constraints: Map<string, CardConstraint>
): FlukaDiagnostic[] {
  const diagnostics: FlukaDiagnostic[] = [];
  // Strip CR (CRLF) and any in-line `!` comment so comment text is never parsed
  // as card data.
  const lines = text.split('\n').map((l) => stripInlineComment(l.endsWith('\r') ? l.slice(0, -1) : l));

  // First pass: parse all command-card lines (skipping comments/continuations).
  const records: { record: CardRecord; line: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('*')) {
      continue;
    }
    const record = parseCardRecord(lines[i]);
    // Continuation cards (`&` in SDUM) carry positional data, not first-card
    // fields, and must not be validated against — or counted for — the card.
    if (record && !isContinuationLine(record)) {
      records.push({ record, line: i });
    }
  }

  // Likely card-name typos (fatal in FLUKA) — format-independent, so always run.
  diagnostics.push(...detectUnknownCards(lines));

  // Field-level checks run only on fixed-format records. Two independent things
  // select free format: a GLOBAL WHAT(4)=2/3 applies to the WHOLE input, and a
  // FREE card applies until a FIXED card. FIXED only undoes a FREE (manual
  // 7.22.28), so it must NOT re-enable column checks under a free-format GLOBAL.
  // In free format the fixed columns this engine relies on are no longer
  // authoritative, so those records are skipped.
  const globalFreeFormat = globalRequestsFreeFormat(records.map((r) => r.record));
  let freeByCard = false;
  for (const { record, line } of records) {
    if (record.name === 'FREE') {
      freeByCard = true;
      continue;
    }
    if (record.name === 'FIXED') {
      freeByCard = false;
      continue;
    }
    if (globalFreeFormat || freeByCard) {
      continue;
    }
    const constraint = constraints.get(record.name);
    if (!constraint) {
      continue;
    }
    // A card documented but not implemented in FLUKA: warn once and skip its
    // field checks — validating fields of a card that does nothing is just noise.
    if (constraint.notAvailable) {
      diagnostics.push({
        line,
        startCol: 0,
        endCol: record.name.length,
        message: `${record.name} is not available in FLUKA4 — the manual marks this card "NOT IMPLEMENTED YET".`,
        severity: 'warning',
        code: CONSTRAINT_RULE.NOT_AVAILABLE
      });
      continue;
    }
    if (!constraint.fields && !constraint.variants) {
      continue;
    }
    for (const field of effectiveFields(constraint, record)) {
      const token = record.fields.get(field.id);
      if (token) {
        validateField(line, record.name, field, token, diagnostics);
      }
    }
  }

  // Document-level checks: singletons and required pairings.
  const counts = new Map<string, number>();
  const firstLine = new Map<string, number>();
  for (const { record, line } of records) {
    counts.set(record.name, (counts.get(record.name) ?? 0) + 1);
    if (!firstLine.has(record.name)) {
      firstLine.set(record.name, line);
    }
  }
  for (const { record, line } of records) {
    const constraint = constraints.get(record.name);
    if (!constraint || constraint.notAvailable) {
      continue;
    }
    // Report a duplicate only on its second occurrence (not on the first).
    if (constraint.singleton && (counts.get(record.name) ?? 0) > 1 && firstLine.get(record.name) !== line) {
      diagnostics.push({
        line,
        startCol: 0,
        endCol: record.name.length,
        message: `${record.name} may appear only once per input, but is defined more than once.`,
        severity: 'warning',
        code: CONSTRAINT_RULE.SINGLETON
      });
    }
    if (constraint.pairsWith && !counts.has(constraint.pairsWith) && firstLine.get(record.name) === line) {
      diagnostics.push({
        line,
        startCol: 0,
        endCol: record.name.length,
        message: `${record.name} requires a matching ${constraint.pairsWith} card, which is missing.`,
        severity: 'warning',
        code: CONSTRAINT_RULE.PAIR
      });
    }
  }

  return diagnostics;
}
