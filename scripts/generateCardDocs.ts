/**
 * Build-time generator: parses the read-only `FLUKA_Manual.txt` reference and
 * writes a compact `resources/fluka-cards.json` that ships with the extension.
 *
 * The manual itself is excluded from the package (see `.vscodeignore`); this
 * pre-parsed JSON is what the hover provider loads at runtime. Run with
 * `npm run gen:docs` whenever the manual or the parser changes. The manual is
 * only read here — never written (CLAUDE.md: never modify FLUKA_Manual.txt).
 */
import * as fs from 'fs';
import * as path from 'path';
import { parseCardDocs } from '../src/providers/manualParser';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const MANUAL_PATH = path.join(PROJECT_ROOT, 'FLUKA_Manual.txt');
const OUTPUT_DIR = path.join(PROJECT_ROOT, 'resources');
const OUTPUT_PATH = path.join(OUTPUT_DIR, 'fluka-cards.json');

/** Reads the manual, parses card docs and writes the JSON resource. */
function main(): void {
  const manualText = fs.readFileSync(MANUAL_PATH, 'utf8');
  const docs = parseCardDocs(manualText);

  if (docs.length === 0) {
    throw new Error('Parsed zero card docs — the manual format may have changed.');
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(docs, null, 2) + '\n', 'utf8');

  // eslint-disable-next-line no-console -- build script user feedback
  console.log(`Wrote ${docs.length} card docs to ${path.relative(PROJECT_ROOT, OUTPUT_PATH)}`);
}

main();
