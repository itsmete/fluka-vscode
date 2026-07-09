/**
 * Pure (VS Code-independent) collector for the names a FLUKA input *defines about
 * itself*: its geometry region names and the materials it declares.
 *
 * The manual's catalogues cannot supply these — a region is whatever the author
 * called it — yet they are exactly what a user wants completed in a region or
 * material field. They are gathered by scanning the document, and are advisory
 * only: nothing is ever rejected for not appearing here.
 *
 * Regions live in the second section of a combinatorial geometry block:
 *
 *     GEOBEGIN                              COMBNAME
 *         0    0
 *         SPH ball  0.0 0.0 0.0 10.0        <- body definitions
 *     END
 *     REG1         5 +ball                  <- region definitions (name in column 1)
 *     END
 *     GEOEND
 *
 * Materials are the SDUM of each MATERIAL and COMPOUND card, which *define* a
 * name rather than reference a pre-defined one.
 */
import { canonicalCardName, CARD_KEYWORDS, FLUKA_COLUMNS, stripInlineComment } from './flukaAnalysis';

/** The names an input file defines about itself. */
export interface DocumentNames {
  /** Geometry region names, in declaration order. */
  readonly regions: readonly string[];
  /** Material and compound names declared by MATERIAL / COMPOUND cards. */
  readonly materials: readonly string[];
}

/** A FLUKA name as it may appear in column 1 of a region line or in an SDUM. */
const NAME_RE = /^[A-Za-z][A-Za-z0-9_.+-]{0,7}$/;

/** Number of `END` lines that close the body section before regions begin. */
const BODY_SECTION_END = 1;
/** Number of `END` lines after which the region section is closed. */
const REGION_SECTION_END = 2;

/** Appends `name` to `into` if it is a plausible FLUKA name not already present. */
function addName(into: string[], name: string): void {
  if (name !== '' && NAME_RE.test(name) && !into.includes(name)) {
    into.push(name);
  }
}

/**
 * Scans a FLUKA input and returns the region and material names it defines.
 *
 * The scan is deliberately forgiving: an unrecognised geometry layout simply
 * yields fewer names, never a wrong diagnostic, because these names only feed
 * completion suggestions.
 *
 * @param text - The entire document text (LF or CRLF).
 * @returns The regions and materials the document declares.
 */
export function collectDocumentNames(text: string): DocumentNames {
  const regions: string[] = [];
  const materials: string[] = [];

  let inGeometry = false;
  let endsSeen = 0;

  for (const raw of text.split('\n')) {
    const line = stripInlineComment(raw.endsWith('\r') ? raw.slice(0, -1) : raw);
    if (line.startsWith('*')) {
      continue;
    }
    const card = canonicalCardName(line.slice(0, FLUKA_COLUMNS.CARD_END).trim().toUpperCase());

    if (card === 'GEOBEGIN') {
      inGeometry = true;
      endsSeen = 0;
      continue;
    }
    if (card === 'GEOEND') {
      inGeometry = false;
      continue;
    }

    if (inGeometry) {
      if (line.trim().toUpperCase() === 'END') {
        endsSeen++;
        continue;
      }
      // Region names occupy column 1 of the section between the two END lines.
      if (endsSeen === BODY_SECTION_END && endsSeen < REGION_SECTION_END && /^[A-Za-z]/.test(line)) {
        addName(regions, line.split(/\s+/)[0]);
      }
      continue;
    }

    if ((card === 'MATERIAL' || card === 'COMPOUND') && CARD_KEYWORDS.has(card)) {
      addName(materials, line.slice(FLUKA_COLUMNS.SDUM_START, FLUKA_COLUMNS.MAX_LENGTH).trim());
    }
  }

  return { regions, materials };
}
