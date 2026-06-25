/**
 * Pure parser that extracts per-card documentation and metadata from
 * `FLUKA_Manual.txt`.
 *
 * The manual is a read-only reference and is *not* shipped with the extension
 * (see `.vscodeignore`). Instead, `scripts/generateCardDocs.ts` runs this parser
 * at build time and writes a compact `resources/fluka-cards.json`, which the
 * hover and completion providers load at runtime. Keeping the parser free of any
 * `vscode` import lets it be unit-tested in plain Node against the real manual.
 *
 * Each command is documented under a header of the form:
 *
 *     7.22.4} {BEAM}
 *     --------------
 *     Defines several beam characteristics: ...
 *
 *     See also: BEAMAXES, BEAMPOSit, SOURCE, SPECSOUR
 *
 *     *Options:*
 *
 *        **WHAT(1)**
 *           > 0.0: Average beam momentum in GeV/c
 *           ...
 *           *Default* = 200.0 GeV/c momentum
 *        ...
 *        **SDUM**
 *           The beam particle name. ...
 *
 * The text in braces is the canonical keyword (columns 1-8); an optional
 * lowercase suffix spells out the full mnemonic (e.g. `{BEAMPOS}it`). The
 * `*Options:*` block, when present, describes each WHAT field and SDUM; this
 * parser summarises those into structured {@link CardField}s.
 *
 * The schema is intentionally open-ended: future releases will enrich each
 * {@link CardDoc} with additional keys (e.g. conflict rules, exceptional cases)
 * sourced from the manual or curated by hand. Consumers must treat unknown keys
 * gracefully and never assume the field set is closed.
 */

/** A single parameter (WHAT field or SDUM) of a FLUKA command, summarised from the manual. */
export interface CardField {
  /** Field identifier as printed in the manual: `WHAT(1)`..`WHAT(6)` or `SDUM`. */
  readonly id: string;
  /** A concise, Markdown-safe summary of the field's meaning (may be empty if the manual gives none). */
  readonly summary: string;
  /** The field's documented default value, if the manual states one. */
  readonly default?: string;
}

/**
 * Documentation and structured metadata extracted for a single FLUKA command
 * card. Additional keys may be added by later releases — consumers should treat
 * this shape as extensible (see module docs).
 */
export interface CardDoc {
  /** Canonical lookup name: the full mnemonic truncated to 8 columns, upper-case (e.g. `BEAMPOSI`). */
  readonly name: string;
  /** Human-friendly mnemonic as printed in the manual (e.g. `BEAMPOSit`). */
  readonly displayName: string;
  /** Upper-case spellings that should resolve to this card (brace form, full word, 8-char form). */
  readonly aliases: readonly string[];
  /** The introductory description paragraph(s), as Markdown-compatible text (no `See also:` block). */
  readonly description: string;
  /** Related command mnemonics drawn from the manual's `See also:` line, in order. */
  readonly seeAlso: readonly string[];
  /** The card's parameters (WHAT fields / SDUM), ordered WHAT(1)..WHAT(6) then SDUM; empty if the card takes none. */
  readonly fields: readonly CardField[];
  /** A one-line usage skeleton, e.g. `BEAM WHAT(1) WHAT(2) ... SDUM`. */
  readonly template: string;
}

/** Matches a card section header, capturing the brace keyword and its lowercase suffix. */
const HEADER_RE = /^7\.22\.\d+\}\s*\{([A-Z0-9-]+)\}([a-z]*)\s*$/;
/** Matches the underline of dashes printed beneath a header. */
const UNDERLINE_RE = /^-+\s*$/;
/** Matches the start of the per-WHAT option list (possibly indented), which ends the intro description. The colon is optional (one card prints `*Options*`). */
const OPTIONS_RE = /^\s*\*Options:?\*/;
/** Matches the `See also:` line, capturing any text following the colon on the same line. */
const SEE_ALSO_RE = /^\s*See also:\s*(.*)$/;
/** Matches any numbered section header (used to delimit one card section from the next). */
const SECTION_RE = /^\d+(?:\.\d+)*\}/;
/** Matches a field sub-header inside `*Options:*`, capturing the field id (`WHAT(n)` or `SDUM`). */
const FIELD_HEADER_RE = /^\s*\*\*(WHAT\(\d\)|SDUM)\*\*\s*$/;
/** Matches a per-field `*Default* = value` line, capturing the value. */
const FIELD_DEFAULT_RE = /^\s*\*Default\*\s*=\s*(.+?)\s*$/;
/** Matches column-1 markers that terminate the `*Options:*` block (notes / "not requested" default). */
const OPTIONS_END_RE = /^\*(Notes|Default|See also)\b/;

/** Maximum length of a field summary before it is truncated on a word boundary. */
const SUMMARY_MAX_LEN = 240;

/**
 * Removes a trailing carriage return so CRLF manuals parse like LF ones.
 *
 * @param line - A raw line that may end with `\r`.
 */
function stripCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

/**
 * Strips the manual's lightweight markup (bold/italic `*`, LaTeX `\sigma`-style
 * escapes, leading bullets) to leave plain prose suitable for a one-line summary.
 *
 * @param text - Raw manual text, possibly multi-line.
 */
function stripMarkup(text: string): string {
  return text
    .replace(/\*\*/g, '') // bold delimiters
    .replace(/\*/g, '') // remaining emphasis / bullet stars
    .replace(/\\([A-Za-z]+)/g, '$1') // \sigma, \phi, ... -> sigma, phi
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Collapses runs of three or more newlines into a blank-line separator and
 * trims surrounding whitespace, keeping the hover compact.
 *
 * @param text - Raw multi-line description text.
 */
function normalizeDescription(text: string): string {
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Truncates a summary to {@link SUMMARY_MAX_LEN} on a word boundary, appending
 * an ellipsis when the text was cut.
 *
 * @param text - The already-stripped summary text.
 */
function truncateSummary(text: string): string {
  if (text.length <= SUMMARY_MAX_LEN) {
    return text;
  }
  const cut = text.slice(0, SUMMARY_MAX_LEN);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd() + '…';
}

/**
 * Builds the set of upper-case lookup aliases for a card from its manual header.
 *
 * @param braceBase - The keyword inside the braces (e.g. `BEAMPOS`).
 * @param suffix - The lowercase mnemonic suffix (e.g. `it`); may be empty.
 * @returns The canonical name and the de-duplicated alias list.
 */
function buildNames(braceBase: string, suffix: string): { name: string; aliases: string[] } {
  const fullWord = (braceBase + suffix).toUpperCase();
  const truncated = fullWord.slice(0, 8);
  const aliases = Array.from(new Set([braceBase.toUpperCase(), fullWord, truncated]));
  return { name: truncated, aliases };
}

/** Sort rank for canonical field ordering: WHAT(1)..WHAT(6) then SDUM. */
function fieldRank(id: string): number {
  const match = /^WHAT\((\d)\)$/.exec(id);
  return match ? Number(match[1]) : 7;
}

/**
 * Extracts the comma/space-separated command mnemonics from a `See also:` block.
 * Card mnemonics are upper-case (optionally with a lowercase suffix), so tokens
 * are matched as two-or-more capitals followed by letters/digits/hyphens.
 *
 * @param text - The gathered `See also:` text (one or more lines joined).
 * @returns The de-duplicated mnemonics in first-seen order.
 */
function parseSeeAlso(text: string): string[] {
  const tokens = stripMarkup(text).match(/\b[A-Z]{2,}[A-Za-z0-9-]*\b/g);
  if (!tokens) {
    return [];
  }
  return Array.from(new Set(tokens));
}

/**
 * Summarises a single field's body lines into a concise summary plus its
 * documented default, separating the `*Default* = ...` line from the prose.
 *
 * @param bodyLines - The raw lines between a field header and the next field.
 * @returns The field summary and optional default value.
 */
function summarizeField(bodyLines: readonly string[]): { summary: string; default?: string } {
  let defaultValue: string | undefined;
  const prose: string[] = [];
  for (const line of bodyLines) {
    const def = FIELD_DEFAULT_RE.exec(line);
    if (def) {
      defaultValue = stripMarkup(def[1]);
      continue;
    }
    prose.push(line);
  }
  const summary = truncateSummary(stripMarkup(prose.join('\n')));
  return defaultValue !== undefined ? { summary, default: defaultValue } : { summary };
}

/**
 * Parses the parameter fields from a card section's `*Options:*` block. Only the
 * first description of each field id is kept (cards with several option modes —
 * e.g. continuation cards — repeat field headers; richer conflict handling is
 * deferred to later metadata work). The result is ordered WHAT(1)..WHAT(6), SDUM.
 *
 * @param sectionLines - The lines of one card section.
 * @param optionsIndex - Index (within the section) of the `*Options:*` line.
 * @returns The parsed fields in canonical order.
 */
function parseFields(sectionLines: readonly string[], optionsIndex: number): CardField[] {
  const fields: CardField[] = [];
  const seen = new Set<string>();

  let i = optionsIndex + 1;
  while (i < sectionLines.length) {
    const header = FIELD_HEADER_RE.exec(sectionLines[i]);
    if (!header) {
      i++;
      continue;
    }
    const id = header[1];

    const body: string[] = [];
    let j = i + 1;
    for (; j < sectionLines.length; j++) {
      const line = sectionLines[j];
      if (FIELD_HEADER_RE.test(line) || OPTIONS_END_RE.test(line)) {
        break;
      }
      body.push(line);
    }

    if (!seen.has(id)) {
      seen.add(id);
      fields.push({ id, ...summarizeField(body) });
    }
    i = j;
  }

  fields.sort((a, b) => fieldRank(a.id) - fieldRank(b.id));
  return fields;
}

/**
 * Gathers the `See also:` mnemonics for a card section, handling both inline
 * (`See also: A, B`) and block forms (a `See also:` line followed by indented
 * mnemonics).
 *
 * @param sectionLines - The lines of one card section.
 * @param seeAlsoIndex - Index (within the section) of the `See also:` line.
 * @returns The parsed mnemonics, or an empty array.
 */
function gatherSeeAlso(sectionLines: readonly string[], seeAlsoIndex: number): string[] {
  const inline = SEE_ALSO_RE.exec(sectionLines[seeAlsoIndex]);
  const parts: string[] = inline && inline[1] ? [inline[1]] : [];

  // For the block form, collect the following non-empty, non-marker lines.
  if (parts.length === 0 || !/[A-Za-z]/.test(parts[0])) {
    for (let i = seeAlsoIndex + 1; i < sectionLines.length; i++) {
      const line = sectionLines[i].trim();
      if (line === '') {
        if (parts.length > 0) {
          break;
        }
        continue;
      }
      if (line.startsWith('*') || OPTIONS_RE.test(sectionLines[i])) {
        break;
      }
      parts.push(line);
    }
  }
  return parseSeeAlso(parts.join(' '));
}

/**
 * Parses one card section into a {@link CardDoc}.
 *
 * @param sectionLines - All lines from the card's header up to (but excluding)
 *   the next card/section header.
 * @returns The structured card documentation.
 */
function parseSection(sectionLines: readonly string[]): CardDoc {
  const header = HEADER_RE.exec(sectionLines[0]) as RegExpExecArray;
  const { name, aliases } = buildNames(header[1], header[2]);

  // Description starts after the header and its optional dashed underline.
  let start = 1;
  if (start < sectionLines.length && UNDERLINE_RE.test(sectionLines[start])) {
    start++;
  }

  let optionsIndex = -1;
  let seeAlsoIndex = -1;
  const descLines: string[] = [];
  for (let i = start; i < sectionLines.length; i++) {
    const line = sectionLines[i];
    if (OPTIONS_RE.test(line)) {
      optionsIndex = i;
      break;
    }
    if (seeAlsoIndex === -1 && SEE_ALSO_RE.test(line)) {
      seeAlsoIndex = i;
      continue; // exclude the See also block from the description prose
    }
    if (seeAlsoIndex === -1) {
      descLines.push(line);
    }
  }
  // A See also block may itself appear inside the options scan window above;
  // also look for it once more if options were found first without one.
  if (seeAlsoIndex === -1) {
    for (let i = start; i < sectionLines.length; i++) {
      if (SEE_ALSO_RE.test(sectionLines[i])) {
        seeAlsoIndex = i;
        break;
      }
    }
  }

  const seeAlso = seeAlsoIndex >= 0 ? gatherSeeAlso(sectionLines, seeAlsoIndex) : [];
  const fields = optionsIndex >= 0 ? parseFields(sectionLines, optionsIndex) : [];
  const template =
    fields.length > 0
      ? `${header[1] + header[2]} ${fields.map((f) => f.id).join(' ')}`
      : header[1] + header[2];

  return {
    name,
    displayName: header[1] + header[2],
    aliases,
    description: normalizeDescription(descLines.join('\n')),
    seeAlso,
    fields,
    template
  };
}

/**
 * Parses the full FLUKA manual text and returns the documentation for every
 * command card found in section 7.22.
 *
 * @param manualText - The entire contents of `FLUKA_Manual.txt`.
 * @returns One {@link CardDoc} per documented command, in manual order.
 */
export function parseCardDocs(manualText: string): CardDoc[] {
  const lines = manualText.split('\n').map(stripCr);
  const docs: CardDoc[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (!HEADER_RE.test(lines[i])) {
      continue;
    }
    // The section runs until the next numbered section header (the next card,
    // or the chapter that follows the last card). Notes use `1.` not `1}`, so
    // they never match SECTION_RE and stay within the section.
    let end = i + 1;
    while (end < lines.length && !SECTION_RE.test(lines[end])) {
      end++;
    }
    docs.push(parseSection(lines.slice(i, end)));
    i = end - 1;
  }

  return docs;
}

/**
 * Indexes a list of card docs by every alias, upper-cased, for fast lookup.
 *
 * @param docs - The parsed card documentation.
 * @returns A map from each upper-case alias to its card doc.
 */
export function indexCardDocs(docs: readonly CardDoc[]): Map<string, CardDoc> {
  const index = new Map<string, CardDoc>();
  for (const doc of docs) {
    for (const alias of doc.aliases) {
      index.set(alias, doc);
    }
  }
  return index;
}

/**
 * Resolves the card doc for a token a user is hovering, case-insensitively.
 * Falls back to the 8-column truncation so both short and long spellings of a
 * keyword resolve (e.g. `BEAMPOS`, `BEAMPOSI` and `BEAMPOSIT`).
 *
 * @param index - A lookup map produced by {@link indexCardDocs}.
 * @param token - The raw hovered token (any case).
 * @returns The matching card doc, or `undefined` if the token is not a command.
 */
export function lookupCardDoc(index: Map<string, CardDoc>, token: string): CardDoc | undefined {
  const upper = token.toUpperCase();
  return index.get(upper) ?? index.get(upper.slice(0, 8));
}
