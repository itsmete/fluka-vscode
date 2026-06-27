/**
 * Pure (VS Code-independent) helpers for FLUKA completion: deciding when the
 * cursor is in the card-name field and building fixed-column snippet templates
 * for common commands. Kept free of any `vscode` import so the column maths can
 * be unit-tested in plain Node.
 */
import { FLUKA_COLUMNS } from './flukaAnalysis';

/** Width, in columns, of each WHAT field (and of the card-name + blank region). */
const FIELD_WIDTH = 10;

/**
 * Returns `true` when the text before the cursor is a (possibly empty) partial
 * card keyword starting in column 1 — i.e. the cursor is still in the card-name
 * field and card-name completions are appropriate. Once a space or any non-name
 * character appears, the user has moved on to the WHAT fields.
 *
 * @param linePrefix - The text on the current line from column 1 up to the cursor.
 */
export function isCardNameField(linePrefix: string): boolean {
  return /^[A-Za-z0-9-]*$/.test(linePrefix);
}

/**
 * Returns `true` when the cursor line sits inside an open GEOBEGIN…GEOEND
 * geometry block, where the lines are body/region definitions rather than
 * commands and card-name completions are inappropriate.
 *
 * @param precedingLines - The document lines strictly above the cursor, in order.
 */
export function isInsideGeometryBlock(precedingLines: readonly string[]): boolean {
  let inside = false;
  for (const line of precedingLines) {
    const token = line.slice(0, FLUKA_COLUMNS.CARD_END).trim().toUpperCase();
    if (token === 'GEOBEGIN') {
      inside = true;
    } else if (token === 'GEOEND') {
      inside = false;
    }
  }
  return inside;
}

/**
 * Returns `true` when the previous line is a TITLE card, whose following line is
 * the free-text run title — not a place to offer card completions.
 *
 * @param previousLine - The text of the line immediately above the cursor, if any.
 */
export function followsTitleCard(previousLine: string | undefined): boolean {
  return previousLine !== undefined && previousLine.slice(0, FLUKA_COLUMNS.CARD_END).trim().toUpperCase() === 'TITLE';
}

/**
 * Builds a TextMate snippet string that lays a command out across FLUKA's
 * fixed columns: the card name in columns 1-8, the six WHAT fields starting at
 * column 11 (10 columns each), and the SDUM string at column 71. Each supplied
 * field/SDUM becomes a numbered tab stop pre-filled with a sensible default;
 * padding keeps the *initial* layout column-aligned.
 *
 * @param cardName - The command keyword (columns 1-8).
 * @param whats - Default values (or placeholder labels) for the leading WHAT
 *   fields; an empty string yields a bare tab stop.
 * @param sdum - Optional default for the SDUM field at column 71.
 * @returns A snippet string suitable for `vscode.SnippetString`.
 */
export function buildAlignedSnippet(cardName: string, whats: readonly string[], sdum?: string): string {
  let snippet = cardName.padEnd(FLUKA_COLUMNS.WHAT1_START, ' ');
  let visible = FLUKA_COLUMNS.WHAT1_START;
  let tabStop = 1;

  for (const value of whats) {
    snippet += value === '' ? `\${${tabStop}}` : `\${${tabStop}:${value}}`;
    tabStop++;
    const pad = Math.max(0, FIELD_WIDTH - value.length);
    snippet += ' '.repeat(pad);
    visible += value.length + pad;
  }

  if (sdum !== undefined) {
    if (visible < FLUKA_COLUMNS.SDUM_START) {
      snippet += ' '.repeat(FLUKA_COLUMNS.SDUM_START - visible);
    }
    snippet += `\${${tabStop}:${sdum}}`;
    tabStop++;
  }

  return snippet + '$0';
}

/**
 * Fixed-column snippet templates for the most common FLUKA commands, keyed by
 * the canonical (8-column) card name. Cards without a template fall back to a
 * plain keyword insertion in the completion provider.
 */
export const CARD_TEMPLATES: ReadonlyMap<string, string> = new Map([
  // TITLE is followed by a free-text line, so it is not column-aligned.
  ['TITLE', 'TITLE\n${1:Run title}$0'],
  ['BEAM', buildAlignedSnippet('BEAM', ['-50.0'], 'PROTON')],
  ['BEAMPOSI', buildAlignedSnippet('BEAMPOSI', ['0.0', '0.0', '0.0'])],
  ['DEFAULTS', buildAlignedSnippet('DEFAULTS', [], 'PRECISIO')],
  ['ASSIGNMA', buildAlignedSnippet('ASSIGNMA', ['MATERIAL', 'REGION'])],
  ['MATERIAL', buildAlignedSnippet('MATERIAL', ['Z', 'Amass', 'density'], 'MATNAME')],
  ['GEOBEGIN', buildAlignedSnippet('GEOBEGIN', [], 'COMBNAME')],
  ['GEOEND', 'GEOEND$0'],
  ['RANDOMIZ', buildAlignedSnippet('RANDOMIZ', ['1.0'])],
  ['START', buildAlignedSnippet('START', ['5000.0'])],
  ['STOP', 'STOP$0']
]);
