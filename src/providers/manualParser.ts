/**
 * Pure parser that extracts per-card documentation from `FLUKA_Manual.txt`.
 *
 * The manual is a read-only reference and is *not* shipped with the extension
 * (see `.vscodeignore`). Instead, `scripts/generateCardDocs.ts` runs this parser
 * at build time and writes a compact `resources/fluka-cards.json`, which the
 * hover provider loads at runtime. Keeping the parser free of any `vscode`
 * import lets it be unit-tested in plain Node against the real manual.
 *
 * Each command is documented under a header of the form:
 *
 *     7.22.4} {BEAM}
 *     --------------
 *     Defines several beam characteristics: ...
 *
 * The text in braces is the canonical keyword (columns 1-8); an optional
 * lowercase suffix spells out the full mnemonic (e.g. `{BEAMPOS}it`).
 */

/** Documentation extracted for a single FLUKA command card. */
export interface CardDoc {
  /** Canonical lookup name: the full mnemonic truncated to 8 columns, upper-case (e.g. `BEAMPOSI`). */
  readonly name: string;
  /** Human-friendly mnemonic as printed in the manual (e.g. `BEAMPOSit`). */
  readonly displayName: string;
  /** Upper-case spellings that should resolve to this card (brace form, full word, 8-char form). */
  readonly aliases: readonly string[];
  /** The introductory description paragraph(s), as Markdown-compatible text. */
  readonly description: string;
}

/** Matches a card section header, capturing the brace keyword and its lowercase suffix. */
const HEADER_RE = /^7\.22\.\d+\}\s*\{([A-Z0-9-]+)\}([a-z]*)\s*$/;
/** Matches the underline of dashes printed beneath a header. */
const UNDERLINE_RE = /^-+\s*$/;
/** Matches the start of the per-WHAT option list (possibly indented), which ends the intro description. */
const OPTIONS_RE = /^\s*\*Options:\*/;
/** Matches any numbered section header (used to stop at the next section / chapter). */
const SECTION_RE = /^\d+(?:\.\d+)*\}/;

/**
 * Removes a trailing carriage return so CRLF manuals parse like LF ones.
 *
 * @param line - A raw line that may end with `\r`.
 */
function stripCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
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
    const header = HEADER_RE.exec(lines[i]);
    if (!header) {
      continue;
    }
    const braceBase = header[1];
    const suffix = header[2];

    // The description starts after the header and its dashed underline.
    let start = i + 1;
    if (start < lines.length && UNDERLINE_RE.test(lines[start])) {
      start++;
    }

    const descLines: string[] = [];
    for (let j = start; j < lines.length; j++) {
      const line = lines[j];
      if (OPTIONS_RE.test(line)) {
        break;
      }
      // Stop at the next section/chapter header (but never on the very first line).
      if (j > start && SECTION_RE.test(line)) {
        break;
      }
      descLines.push(line);
    }

    const { name, aliases } = buildNames(braceBase, suffix);
    docs.push({
      name,
      displayName: braceBase + suffix,
      aliases,
      description: normalizeDescription(descLines.join('\n'))
    });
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
