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
import { CARD_KEYWORDS, FLUKA_COLUMNS, FlukaDiagnostic } from './flukaAnalysis';
import { nearestMatches } from './editDistance';

/** The data type a numeric/string field is expected to hold. */
export type FlukaDataType = 'real' | 'integer' | 'name';

/** A sign/zero restriction on a numeric field value. */
export type FlukaSign = 'positive' | 'negative' | 'non-negative' | 'non-positive' | 'non-zero';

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
  /** When `true`, the field must not be left blank if the card is present. */
  readonly required?: boolean;
}

/** Constraints on a whole card: its fields plus document-level rules. */
export interface CardConstraint {
  /** Canonical (≤8-column) card name this applies to. */
  readonly name: string;
  /** When `true`, the card may appear at most once in a document. */
  readonly singleton?: boolean;
  /** Another card that must also be present whenever this one is (e.g. GEOBEGIN ↔ GEOEND). */
  readonly pairsWith?: string;
  /** Per-field constraints. */
  readonly fields?: readonly FieldConstraint[];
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
  UNKNOWN_CARD: 'fluka.unknown-card'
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
 * Parses a FLUKA fixed-format real, accepting Fortran `D` exponents.
 *
 * @param token - A trimmed, non-empty field token.
 * @returns The numeric value, or `undefined` if the token is not a number.
 */
export function parseFlukaNumber(token: string): number | undefined {
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eEdD][+-]?\d+)?$/.test(token)) {
    return undefined;
  }
  return Number(token.replace(/[dD]/, 'e'));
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
  const name = line.slice(0, FLUKA_COLUMNS.CARD_END).trim();
  if (!CARD_KEYWORDS.has(name)) {
    return undefined;
  }
  const fields = new Map<string, FieldToken>();
  for (let i = 0; i < 6; i++) {
    const start = FLUKA_COLUMNS.WHAT1_START + i * FIELD_WIDTH;
    fields.set(`WHAT(${i + 1})`, readField(line.slice(start, start + FIELD_WIDTH), start));
  }
  fields.set('SDUM', readField(line.slice(FLUKA_COLUMNS.SDUM_START, FLUKA_COLUMNS.MAX_LENGTH), FLUKA_COLUMNS.SDUM_START));
  return { name, fields };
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
        message: `${card}: ${field.id} is required and must not be left blank.`,
        code: CONSTRAINT_RULE.REQUIRED
      });
    }
    return;
  }

  // Enumerated SDUM/name options are checked whether or not the token is numeric.
  if (field.allowed && field.allowed.length > 0) {
    const allowedKeys = field.allowed.map(enumKey);
    if (!allowedKeys.includes(enumKey(token.token))) {
      sink.push({
        ...base,
        message: `${card}: ${field.id} = "${token.token}" is not a recognised option. Expected one of: ${field.allowed.join(', ')}.`,
        code: CONSTRAINT_RULE.ENUM
      });
    }
    return;
  }

  const value = parseFlukaNumber(token.token);

  if (value === undefined) {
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
 * Returns `true` when the document uses free-format input, in which case the
 * fixed-column parsing this engine relies on is invalid and all checks are
 * skipped. A FREE card, or a GLOBAL card requesting free format, triggers this.
 *
 * @param records - The parsed card records of the document.
 */
function isFreeFormat(records: readonly CardRecord[]): boolean {
  return records.some((record) => record.name === 'FREE' || record.name === 'GLOBAL');
}

/** Matches a card-name token at the start of a line (a card name starts in column 1 with a letter). */
const LINE_CARD_TOKEN_RE = /^[A-Za-z][A-Za-z0-9-]*/;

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

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = LINE_CARD_TOKEN_RE.exec(line);
    const token = match ? match[0].slice(0, FLUKA_COLUMNS.CARD_END).toUpperCase() : '';

    // GEOEND re-opens normal card territory; do this before the check so the
    // GEOEND line itself is treated as outside the block.
    if (token === 'GEOEND') {
      inGeometry = false;
    }

    if (match && token !== '' && !inGeometry && !previousWasTitle && !CARD_KEYWORDS.has(token)) {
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
          message: `Unknown FLUKA card "${token}". Did you mean ${suggestions.join(', ')}?`,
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
  const lines = text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));

  // First pass: parse all command-card lines (skipping comments/continuations).
  const records: { record: CardRecord; line: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('*')) {
      continue;
    }
    const record = parseCardRecord(lines[i]);
    if (record) {
      records.push({ record, line: i });
    }
  }

  if (isFreeFormat(records.map((r) => r.record))) {
    return diagnostics;
  }

  // Likely card-name typos (fatal in FLUKA).
  diagnostics.push(...detectUnknownCards(lines));

  // Field-level checks.
  for (const { record, line } of records) {
    const constraint = constraints.get(record.name);
    if (!constraint?.fields) {
      continue;
    }
    for (const field of constraint.fields) {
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
    if (!constraint) {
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
