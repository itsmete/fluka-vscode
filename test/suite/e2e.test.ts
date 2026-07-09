/**
 * End-to-end and resource-parity tests. These run in plain Node (no VS Code):
 *  - the flagship fixture `test/fixtures/sample.inp` must produce ZERO
 *    diagnostics through the full pipeline (layout analysis + constraint engine),
 *    locking in a known-good baseline that would have caught the BEAMPOS false
 *    positive and the misaligned MATERIAL card;
 *  - the shipped JSON resources must be byte-identical to what the generators
 *    produce from their TypeScript / manual sources, so a stale resource can
 *    never ship unnoticed.
 * Run via `npm run test:e2e`. (CLAUDE.md: every provider has its own test file.)
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { analyzeFlukaDocument } from '../../src/providers/flukaAnalysis';
import { FLUKA_CONSTRAINTS } from '../../src/data/flukaConstraintData';
import { indexConstraints, validateFlukaConstraints } from '../../src/providers/flukaConstraints';
import { parseCardDocs } from '../../src/providers/manualParser';
import { parseFlukaValues } from '../../src/providers/valueParser';

/** Project root: three levels up from out/test/suite. */
const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

/** Reads a UTF-8 file relative to the project root. */
function read(relative: string): string {
  return fs.readFileSync(path.join(PROJECT_ROOT, relative), 'utf8');
}

/** A named test case, run sequentially with a shared pass/fail tally. */
interface Case {
  readonly name: string;
  readonly run: () => void;
}

const CASES: readonly Case[] = [
  {
    name: 'sample.inp produces zero diagnostics through the full pipeline',
    run: () => {
      const text = read(path.join('test', 'fixtures', 'sample.inp'));
      const diagnostics = [
        ...analyzeFlukaDocument(text),
        ...validateFlukaConstraints(text, indexConstraints(FLUKA_CONSTRAINTS))
      ];
      assert.deepStrictEqual(diagnostics, [], `expected a clean fixture, got: ${JSON.stringify(diagnostics, null, 2)}`);
    }
  },
  {
    name: 'resources/fluka-constraints.json matches its TypeScript source',
    run: () => {
      assert.strictEqual(
        read(path.join('resources', 'fluka-constraints.json')),
        JSON.stringify(FLUKA_CONSTRAINTS, null, 2) + '\n',
        'fluka-constraints.json is stale — run `npm run gen:constraints`'
      );
    }
  },
  {
    name: 'resources/fluka-cards.json matches the parsed manual',
    run: () => {
      assert.strictEqual(
        read(path.join('resources', 'fluka-cards.json')),
        JSON.stringify(parseCardDocs(read('FLUKA_Manual.txt')), null, 2) + '\n',
        'fluka-cards.json is stale — run `npm run gen:docs`'
      );
    }
  },
  {
    name: 'resources/fluka-values.json matches the parsed manual',
    run: () => {
      assert.strictEqual(
        read(path.join('resources', 'fluka-values.json')),
        JSON.stringify(parseFlukaValues(read('FLUKA_Manual.txt')), null, 2) + '\n',
        'fluka-values.json is stale — run `npm run gen:values`'
      );
    }
  }
];

let failures = 0;
for (const testCase of CASES) {
  try {
    testCase.run();
    // eslint-disable-next-line no-console -- test harness output
    console.log(`  ok  ${testCase.name}`);
  } catch (err) {
    failures++;
    // eslint-disable-next-line no-console -- test harness output
    console.error(`  FAIL ${testCase.name}\n       ${(err as Error).message}`);
  }
}

if (failures > 0) {
  // eslint-disable-next-line no-console -- test harness output
  console.error(`\n${failures} of ${CASES.length} e2e tests failed.`);
  process.exit(1);
}
// eslint-disable-next-line no-console -- test harness output
console.log(`\nOK: ${CASES.length} e2e tests passed.`);
