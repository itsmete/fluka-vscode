/**
 * Pure (VS Code-independent) analysis layer for the FLUKA diagnostics provider.
 *
 * This module contains no `vscode` import on purpose: the fixed-column rules are
 * expressed as plain string analysis so they can be unit-tested in plain Node.
 * The thin VS Code adapter lives in `diagnostics.ts` and maps the results here
 * onto `vscode.Diagnostic`. (CLAUDE.md: diagnostics and grammar stay in
 * separate layers; magic numbers are forbidden — see `FLUKA_COLUMNS`.)
 */

/**
 * Column boundaries of the FLUKA fixed-column input format, expressed as
 * 0-indexed character offsets so they map directly onto string slices and
 * editor positions.
 *
 * A FLUKA card line is laid out as:
 * - indices `[0, CARD_END)`        — card name (columns 1-8)
 * - indices `[CARD_END, WHAT1_START)` — mandatory blank separator (columns 9-10)
 * - indices `[WHAT1_START, SDUM_START)` — the six WHAT fields (columns 11-70)
 * - indices `[SDUM_START, MAX_LENGTH)`  — the SDUM string (columns 71-80)
 */
export const FLUKA_COLUMNS = {
  /** Exclusive end of the card-name field (columns 1-8). */
  CARD_END: 8,
  /** Start of the first WHAT field (column 11); also the end of the blank separator. */
  WHAT1_START: 10,
  /** Start of the SDUM field (column 71). */
  SDUM_START: 70,
  /** Number of significant columns; characters beyond this are ignored by FLUKA. */
  MAX_LENGTH: 80
} as const;

/**
 * Recognised FLUKA command (card) keywords, truncated to the ≤8 character form
 * that occupies columns 1-8. Used to decide whether the blank-separator rule
 * applies to a line (text/continuation/region lines are not commands).
 */
export const CARD_KEYWORDS: ReadonlySet<string> = new Set([
  'ASSIGNMA', 'AUTOIMBS', 'AUXSCORE', 'BEAM', 'BEAMAXES', 'BEAMPOS', 'BEAMPOSI', 'BIASING',
  'COMPOUND', 'CORRFACT', 'CRYSTAL', 'DCYSCORE', 'DCYTIMES', 'DEFAULTS',
  'DELTARAY', 'DETECT', 'DETGEB', 'DISCARD', 'ELCFIELD', 'EMF', 'EMF-BIAS',
  'EMFCUT', 'EMFFIX', 'EMFFLUO', 'EMFRAY', 'EVENTBIN', 'EVENTDAT', 'EXPTRANS',
  'FIXED', 'FLUKAFIX', 'FREE', 'GCR-SPE', 'GEOBEGIN', 'GEOEND', 'GLOBAL',
  'HI-PROPE', 'IONFLUCT', 'IONTRANS', 'IRRPROFI', 'LAM-BIAS', 'LATTICE',
  'LOW-BIAS', 'LOW-DOWN', 'LOW-MAT', 'LOW-NEUT', 'LOW-PWXS', 'MAT-PROP',
  'MATERIAL', 'MCSTHRES', 'MGNCREAT', 'MGNDATA', 'MGNFIELD', 'MULSOPT',
  'MUPHOTON', 'OPEN', 'OPT-PROD', 'OPT-PROP', 'PAIRBREM', 'PART-THR',
  'PHOTONUC', 'PHYSICS', 'PLOTGEOM', 'POLARIZA', 'PROFILE', 'RAD-BIOL',
  'RADDECAY', 'RANDOMIZ', 'RESNUCLE', 'ROT-DEFI', 'ROTPRBIN', 'SCORE', 'SOURCE',
  'SPECSOUR', 'SPOTBEAM', 'SPOTDIR', 'SPOTPOS', 'SPOTTRAN', 'START', 'STEPSIZE',
  'STERNHEI', 'STOP', 'SYRASTEP', 'TCQUENCH', 'THRESHOL', 'TIME-CUT', 'TITLE',
  'TPSSCORE', 'USERDUMP', 'USERWEIG', 'USRBDX', 'USRBIN', 'USRCOLL', 'USRGCALL',
  'USRICALL', 'USROCALL', 'USRTRACK', 'USRYIELD', 'WW-FACTO', 'WW-PROFI',
  'WW-THRES'
]);

/**
 * Card-name aliases: short spellings FLUKA accepts that are not the ≤8-column
 * truncation used as a constraint key. A FLUKA card keyword is the part inside
 * the manual's `{...}` braces; the lowercase suffix is optional. For BEAMPOSit
 * the minimal keyword is the 7-character `BEAMPOS`, while the constraint table is
 * keyed by the 8-column truncation `BEAMPOSI`, so the two must be reconciled.
 */
export const CARD_ALIASES: ReadonlyMap<string, string> = new Map([['BEAMPOS', 'BEAMPOSI']]);

/**
 * Maps a recognised card name to its canonical (constraint-table) name, so a
 * valid short spelling resolves to the same rules as its full form.
 *
 * @param name - A card name already known to be in {@link CARD_KEYWORDS}.
 * @returns The canonical card name (unchanged when there is no alias).
 */
export function canonicalCardName(name: string): string {
  return CARD_ALIASES.get(name) ?? name;
}

/**
 * Strips an in-line comment from a single line. In FLUKA, an exclamation mark
 * replaces everything from it to end-of-line with blanks (FLUKA_Manual.txt
 * §1.2), so the text after `!` is a comment and must not be parsed as data or
 * counted toward the line length. Truncating at the first `!` is equivalent to
 * blank-filling for parsing, since trailing blanks are trimmed.
 *
 * @param line - The raw line text (line terminator already stripped).
 * @returns The line with any in-line comment removed.
 */
export function stripInlineComment(line: string): string {
  const bang = line.indexOf('!');
  return bang === -1 ? line : line.slice(0, bang);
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

/** Width, in columns, of each WHAT field. */
const FIELD_WIDTH = 10;

/** Returns the card name a line declares (`''` for comments and blank lines). */
function cardNameOf(line: string): string {
  return line.startsWith('*') ? '' : line.slice(0, FLUKA_COLUMNS.CARD_END).trim().toUpperCase();
}

/**
 * Returns `true` when a line is a GLOBAL card requesting free format for the
 * whole input (WHAT(4) = 2 or 3, manual 7.22.31). Any other GLOBAL — including
 * the default WHAT(4) = 1 — leaves the document in fixed format.
 */
function requestsGlobalFreeFormat(line: string): boolean {
  if (cardNameOf(line) !== 'GLOBAL') {
    return false;
  }
  const start = FLUKA_COLUMNS.WHAT1_START + 3 * FIELD_WIDTH;
  const what4 = parseFlukaNumber(line.slice(start, start + FIELD_WIDTH).trim());
  return what4 === 2 || what4 === 3;
}

/**
 * Determines, for every line, whether FLUKA reads it in **free format** — where
 * the fixed columns carry no meaning, so column-based rules must not fire.
 *
 * Two things select free format: a GLOBAL WHAT(4)=2/3 applies to the whole input,
 * and a FREE card applies from that point until a FIXED card. FIXED only undoes a
 * FREE (manual 7.22.28), so it cannot re-establish columns under a free-format
 * GLOBAL. Both the layout layer and the constraint engine read this, so the two
 * can never disagree about which lines are column-sensitive.
 *
 * @param lines - The document lines (terminators and in-line comments stripped).
 * @returns One flag per line: `true` when the line is free-format.
 */
export function freeFormatMask(lines: readonly string[]): boolean[] {
  const globalFree = lines.some(requestsGlobalFreeFormat);
  const mask: boolean[] = [];
  let free = globalFree;
  for (const line of lines) {
    const name = cardNameOf(line);
    if (name === 'FREE') {
      free = true;
    } else if (name === 'FIXED') {
      free = globalFree;
    }
    mask.push(free);
  }
  return mask;
}

/** Severity of a FLUKA diagnostic, decoupled from `vscode.DiagnosticSeverity`. */
export type FlukaSeverity = 'error' | 'warning' | 'information';

/** Stable identifiers for each diagnostic rule, surfaced as the diagnostic code. */
export const FLUKA_RULE = {
  TAB: 'fluka.tab',
  LINE_LENGTH: 'fluka.line-length',
  BLANK_SEPARATOR: 'fluka.blank-separator'
} as const;

/** A VS Code-independent description of a single problem found in the document. */
export interface FlukaDiagnostic {
  /** 0-indexed line number. */
  readonly line: number;
  /** 0-indexed start character offset within the line (inclusive). */
  readonly startCol: number;
  /** 0-indexed end character offset within the line (exclusive). */
  readonly endCol: number;
  readonly message: string;
  readonly severity: FlukaSeverity;
  /** One of {@link FLUKA_RULE}. */
  readonly code: string;
}

/**
 * Returns `true` when the line is a full-line comment (an asterisk in column 1).
 * Such lines are exempt from the column-format rules.
 *
 * @param line - The raw text of a single line (without its line terminator).
 */
function isCommentLine(line: string): boolean {
  return line.startsWith('*');
}

/**
 * Returns `true` when the line begins a FLUKA command card, i.e. its first eight
 * columns (trimmed) are a recognised keyword. Text, continuation and geometry
 * region lines therefore do not trigger card-specific rules.
 *
 * @param line - The raw text of a single line.
 */
function isCardLine(line: string): boolean {
  const cardName = line.slice(0, FLUKA_COLUMNS.CARD_END).trim();
  return CARD_KEYWORDS.has(cardName);
}

/**
 * Analyses a single line and appends any diagnostics it produces.
 *
 * @param line - The raw text of the line (without terminator).
 * @param lineNumber - The 0-indexed line number, used for reporting.
 * @param sink - The array that discovered diagnostics are pushed onto.
 */
function analyzeLine(line: string, lineNumber: number, freeFormat: boolean, sink: FlukaDiagnostic[]): void {
  // Rule 1 — tab characters break the fixed-column alignment everywhere.
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\t') {
      sink.push({
        line: lineNumber,
        startCol: i,
        endCol: i + 1,
        message: 'Tab character breaks the FLUKA4 fixed-column format. Use spaces so columns stay aligned.',
        severity: 'error',
        code: FLUKA_RULE.TAB
      });
    }
  }

  // Rule 2 — characters beyond column 80 are silently ignored by FLUKA4. Trailing
  // whitespace is harmless (FLUKA4 ignores it), so the check is based on the last
  // non-blank column, not the raw length — a card padded past column 80 with only
  // spaces must not be flagged.
  const significantLength = line.replace(/\s+$/, '').length;
  if (significantLength > FLUKA_COLUMNS.MAX_LENGTH) {
    sink.push({
      line: lineNumber,
      startCol: FLUKA_COLUMNS.MAX_LENGTH,
      endCol: significantLength,
      message: `Line exceeds ${FLUKA_COLUMNS.MAX_LENGTH} columns; FLUKA4 ignores everything past column ${FLUKA_COLUMNS.MAX_LENGTH}.`,
      severity: 'warning',
      code: FLUKA_RULE.LINE_LENGTH
    });
  }

  // Rule 3 — on command cards, columns 9-10 (the WHAT-field separator) must be
  // blank. This is a fixed-column rule only: in free format the card name is
  // separated from WHAT(1) by a blank or a comma, so it must not fire there.
  if (!freeFormat && !isCommentLine(line) && isCardLine(line)) {
    const separator = line.slice(FLUKA_COLUMNS.CARD_END, FLUKA_COLUMNS.WHAT1_START);
    if (/\S/.test(separator)) {
      sink.push({
        line: lineNumber,
        startCol: FLUKA_COLUMNS.CARD_END,
        endCol: FLUKA_COLUMNS.WHAT1_START,
        message: 'Columns 9-10 must be blank: they separate the card name from WHAT(1).',
        severity: 'warning',
        code: FLUKA_RULE.BLANK_SEPARATOR
      });
    }
  }
}

/**
 * Analyses a full FLUKA input document and returns all diagnostics found.
 *
 * @param text - The entire document text. Both LF and CRLF terminators are
 *   handled; terminators are stripped before column analysis.
 * @returns The diagnostics in document order.
 */
export function analyzeFlukaDocument(text: string): FlukaDiagnostic[] {
  const diagnostics: FlukaDiagnostic[] = [];
  // Strip a trailing CR so CRLF documents are not reported as one column too
  // long, then drop any in-line `!` comment so its text is not analysed as data
  // (and tabs inside a comment are not flagged).
  const lines = text
    .split('\n')
    .map((line) => stripInlineComment(line.endsWith('\r') ? line.slice(0, -1) : line));
  const freeFormat = freeFormatMask(lines);
  for (let i = 0; i < lines.length; i++) {
    analyzeLine(lines[i], i, freeFormat[i], diagnostics);
  }
  return diagnostics;
}
