/**
 * Build-time generator: parses the read-only `FLUKA_Manual.txt` reference and
 * writes a compact `resources/fluka-values.json` holding the nominal-value
 * catalogues (particles, generalised particles, pre-defined materials) that the
 * value-completion provider offers inside name-accepting WHAT/SDUM fields.
 *
 * Run with `npm run gen:values` whenever the manual or the parser changes. The
 * manual is only read here — never written (CLAUDE.md: never modify FLUKA_Manual.txt).
 */
import * as fs from 'fs';
import * as path from 'path';
import { parseFlukaValues } from '../src/providers/valueParser';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const MANUAL_PATH = path.join(PROJECT_ROOT, 'FLUKA_Manual.txt');
const OUTPUT_DIR = path.join(PROJECT_ROOT, 'resources');
const OUTPUT_PATH = path.join(OUTPUT_DIR, 'fluka-values.json');

/** Reads the manual, parses the value catalogues and writes the JSON resource. */
function main(): void {
  const catalogue = parseFlukaValues(fs.readFileSync(MANUAL_PATH, 'utf8'));

  if (catalogue.particles.length === 0 || catalogue.generalized.length === 0 || catalogue.materials.length === 0) {
    throw new Error('Parsed an empty value catalogue — the manual table format may have changed.');
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(catalogue, null, 2) + '\n', 'utf8');

  // eslint-disable-next-line no-console -- build script user feedback
  console.log(
    `Wrote ${catalogue.particles.length} particles, ${catalogue.generalized.length} generalised particles ` +
      `and ${catalogue.materials.length} materials to ${path.relative(PROJECT_ROOT, OUTPUT_PATH)}`
  );
}

main();
