/**
 * Pure parser that harvests FLUKA's *name catalogues* from `FLUKA_Manual.txt`:
 * the particle codes (Section 5.1), the generalised particles used for scoring
 * (Section 5.1), and the pre-defined materials (Sections 5.2.1 and 5.2.2).
 *
 * These are the nominal values a user may type into a name-accepting WHAT or
 * SDUM field (a beam particle, a scored quantity, a material), so the completion
 * provider offers them as suggestions. As with `manualParser.ts`, the manual is a
 * read-only reference parsed at build time by `scripts/generateValues.ts` into
 * `resources/fluka-values.json`; keeping this module free of any `vscode` import
 * lets it be unit-tested in plain Node against the real manual.
 *
 * Each catalogue is printed as an ASCII table introduced by a caption and a `^^^`
 * underline:
 *
 *        Particle codes
 *        ^^^^^^^^^^^^^^
 *
 *        +-----------------+-------+----------------------+------------+
 *        | FLUKA Name      | ID    | Name                 | PDG number |
 *        |=================|=======|======================|============|
 *        | PROTON          | 1     | Proton               | 2212       |
 *        +-----------------+-------+----------------------+------------+
 *
 * A cell may wrap onto following rows, which repeat the borders but leave the
 * name column blank; such rows continue the previous entry's description.
 */

/** A single nominal value a field may take, as documented in the manual. */
export interface FlukaValue {
  /** The FLUKA name, upper-case and at most 8 columns (e.g. `PROTON`, `DOSE-EQ`). */
  readonly name: string;
  /** The numeric identifier the manual pairs with the name, when it gives one. */
  readonly code?: number;
  /** A short description (the manual's own wording), possibly empty. */
  readonly description: string;
}

/** The name catalogues harvested from the manual. */
export interface FlukaValueCatalogue {
  /** Transportable particles (Section 5.1, "Particle codes"). */
  readonly particles: readonly FlukaValue[];
  /** Generalised particles and scored quantities (Section 5.1, scoring only). */
  readonly generalized: readonly FlukaValue[];
  /** Pre-defined materials (Sections 5.2.1 single elements and 5.2.2 ICRU compounds). */
  readonly materials: readonly FlukaValue[];
}

/** Layout of one manual table: its caption plus the 0-based columns to read. */
interface TableSpec {
  /** The caption line printed above the `^^^` underline. */
  readonly caption: string;
  /** 0-based index of the FLUKA-name column. */
  readonly nameColumn: number;
  /** 0-based index of the numeric-code column, or `undefined` when the table has none. */
  readonly codeColumn?: number;
  /** 0-based index of the description column. */
  readonly descriptionColumn: number;
}

const PARTICLE_TABLE: TableSpec = { caption: 'Particle codes', nameColumn: 0, codeColumn: 1, descriptionColumn: 2 };
const GENERALIZED_TABLE: TableSpec = { caption: 'Generalised particles', nameColumn: 0, codeColumn: 1, descriptionColumn: 2 };
const ELEMENT_TABLE: TableSpec = {
  caption: 'Pre-defined single-element FLUKA materials',
  nameColumn: 0,
  codeColumn: 1,
  descriptionColumn: 2
};
const COMPOUND_TABLE: TableSpec = { caption: 'Pre-defined ICRU compounds', nameColumn: 0, descriptionColumn: 1 };

/** Matches the `^^^^` underline printed beneath a table caption. */
const UNDERLINE_RE = /^\s*\^+\s*$/;
/** Matches a table border row (`+----+----+`). */
const BORDER_RE = /^\s*\+[-+]*\+\s*$/;
/** Matches the header separator row (`|====|====|`). */
const HEADER_SEPARATOR_RE = /^\s*\|=[=|]*\|\s*$/;
/** Matches any row of table cells. */
const CELL_ROW_RE = /^\s*\|.*\|\s*$/;
/**
 * A valid FLUKA name: up to 8 columns of upper-case letters, digits and the
 * punctuation the manual's names use — `+`/`-` (`MUON+`, `4-HELIUM`), `&`
 * (`E+&E-`, `AP&AN`, `NUC&PI+-`) and parentheses (`C-(A)BAR`).
 */
const NAME_RE = /^[A-Z0-9][A-Z0-9+&()-]{0,7}$/;
/** Trailing footnote marker printed after a name, e.g. `RAY (2)`. */
const FOOTNOTE_RE = /\s*\(\d+\)\s*$/;
/** Placeholder cells the manual uses for "no value". */
const PLACEHOLDER_RE = /^-*$/;
/** Reserved / non-name rows that must not become suggestions. */
const RESERVED_RE = /^reserved$/i;

/** Removes a trailing carriage return so CRLF manuals parse like LF ones. */
function stripCr(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

/**
 * Splits a table row into its trimmed cells, dropping the empty strings that
 * flank the leading and trailing pipes.
 *
 * @param line - A row of the form `| a | b | c |`.
 */
function splitCells(line: string): string[] {
  const parts = line.trim().split('|');
  return parts.slice(1, -1).map((cell) => cell.trim());
}

/**
 * Returns the raw cell rows of the table introduced by `caption`, or an empty
 * array when the caption is not found. The table starts after the caption's
 * `^^^` underline and runs until the first line that is not part of it.
 *
 * @param lines - The manual lines.
 * @param caption - The exact caption text printed above the underline.
 */
function tableRows(lines: readonly string[], caption: string): string[][] {
  let start = -1;
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].trim() === caption && UNDERLINE_RE.test(lines[i + 1])) {
      start = i + 2;
      break;
    }
  }
  if (start === -1) {
    return [];
  }

  const rows: string[][] = [];
  let seenTable = false;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '') {
      // Blank lines precede the table; once inside, a blank line ends it.
      if (seenTable) {
        break;
      }
      continue;
    }
    if (BORDER_RE.test(line) || HEADER_SEPARATOR_RE.test(line)) {
      seenTable = true;
      continue;
    }
    if (!CELL_ROW_RE.test(line)) {
      break;
    }
    seenTable = true;
    rows.push(splitCells(line));
  }
  return rows;
}

/**
 * Parses one catalogue table into values, joining wrapped description rows and
 * skipping the header, reserved and placeholder rows.
 *
 * @param lines - The manual lines.
 * @param spec - Which table to read and where its columns are.
 * @returns The values in manual order.
 */
function parseTable(lines: readonly string[], spec: TableSpec): FlukaValue[] {
  /** Accumulator whose description grows as wrapped rows are read. */
  interface Entry {
    name: string;
    code?: number;
    description: string;
  }
  const entries: Entry[] = [];

  for (const cells of tableRows(lines, spec.caption)) {
    const name = (cells[spec.nameColumn] ?? '').replace(FOOTNOTE_RE, '').trim();
    const description = (cells[spec.descriptionColumn] ?? '').trim();

    // A continuation row leaves the name blank and wraps the previous description.
    if (name === '') {
      const previous = entries[entries.length - 1];
      if (previous && description !== '') {
        previous.description = `${previous.description} ${description}`.trim();
      }
      continue;
    }
    if (RESERVED_RE.test(name) || !NAME_RE.test(name)) {
      continue; // header row ("FLUKA Name"), a reserved slot, or prose
    }

    const rawCode = spec.codeColumn === undefined ? '' : (cells[spec.codeColumn] ?? '').trim();
    const parsed = rawCode !== '' && !PLACEHOLDER_RE.test(rawCode) ? Number(rawCode) : Number.NaN;
    const entry: Entry = { name, description };
    if (Number.isFinite(parsed)) {
      entry.code = parsed;
    }
    entries.push(entry);
  }

  return entries.map((entry) =>
    entry.code !== undefined
      ? { name: entry.name, code: entry.code, description: entry.description }
      : { name: entry.name, description: entry.description }
  );
}

/**
 * Parses the full FLUKA manual and returns the nominal-value catalogues.
 *
 * @param manualText - The entire contents of `FLUKA_Manual.txt`.
 * @returns The particle, generalised-particle and material catalogues.
 */
export function parseFlukaValues(manualText: string): FlukaValueCatalogue {
  const lines = manualText.split('\n').map(stripCr);
  return {
    particles: parseTable(lines, PARTICLE_TABLE),
    generalized: parseTable(lines, GENERALIZED_TABLE),
    materials: [...parseTable(lines, ELEMENT_TABLE), ...parseTable(lines, COMPOUND_TABLE)]
  };
}
