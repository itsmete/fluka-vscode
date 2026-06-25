/**
 * Build-time generator: serialises the curated, typed card constraints in
 * `src/data/flukaConstraintData.ts` to the shipped
 * `resources/fluka-constraints.json`, which the diagnostics provider loads at
 * runtime. Run with `npm run gen:constraints` whenever the constraint data
 * changes. Authoring the rules in TypeScript means the compiler validates their
 * shape before they ever reach the JSON.
 */
import * as fs from 'fs';
import * as path from 'path';
import { FLUKA_CONSTRAINTS } from '../src/data/flukaConstraintData';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const OUTPUT_DIR = path.join(PROJECT_ROOT, 'resources');
const OUTPUT_PATH = path.join(OUTPUT_DIR, 'fluka-constraints.json');

/** Writes the constraint data as formatted JSON. */
function main(): void {
  if (FLUKA_CONSTRAINTS.length === 0) {
    throw new Error('No constraints to write — flukaConstraintData is empty.');
  }
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(FLUKA_CONSTRAINTS, null, 2) + '\n', 'utf8');

  // eslint-disable-next-line no-console -- build script user feedback
  console.log(`Wrote ${FLUKA_CONSTRAINTS.length} card constraints to ${path.relative(PROJECT_ROOT, OUTPUT_PATH)}`);
}

main();
