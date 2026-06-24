/**
 * Unit tests for the FLUKA manual parser and card lookup that back the hover
 * provider. These run in plain Node (no VS Code): they parse the real
 * `FLUKA_Manual.txt` and exercise case-insensitive lookup. Run via
 * `npm run test:hover`. (CLAUDE.md: every provider has its own test file.)
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import {
  CardDoc,
  indexCardDocs,
  lookupCardDoc,
  parseCardDocs
} from '../../src/providers/manualParser';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const MANUAL_PATH = path.join(PROJECT_ROOT, 'FLUKA_Manual.txt');

const docs: CardDoc[] = parseCardDocs(fs.readFileSync(MANUAL_PATH, 'utf8'));
const index = indexCardDocs(docs);

/** A named test case, run sequentially with a shared pass/fail tally. */
interface Case {
  readonly name: string;
  readonly run: () => void;
}

const CASES: readonly Case[] = [
  {
    name: 'parses all 98 documented command cards',
    run: () => {
      assert.strictEqual(docs.length, 98);
    }
  },
  {
    name: 'extracts the BEAM description',
    run: () => {
      const beam = lookupCardDoc(index, 'BEAM');
      assert.ok(beam, 'BEAM not found');
      assert.strictEqual(beam.displayName, 'BEAM');
      assert.match(beam.description, /Defines several beam characteristics/);
    }
  },
  {
    name: 'looks up cards case-insensitively',
    run: () => {
      const lower = lookupCardDoc(index, 'beam');
      const upper = lookupCardDoc(index, 'BEAM');
      assert.ok(lower && upper);
      assert.strictEqual(lower.name, upper.name);
    }
  },
  {
    name: 'resolves the brace, 8-char and full spellings of BEAMPOSit',
    run: () => {
      const brace = lookupCardDoc(index, 'BEAMPOS');
      const eight = lookupCardDoc(index, 'BEAMPOSI');
      const full = lookupCardDoc(index, 'BEAMPOSIT');
      assert.ok(brace && eight && full, 'a BEAMPOS spelling did not resolve');
      assert.strictEqual(brace.name, 'BEAMPOSI');
      assert.strictEqual(eight.name, 'BEAMPOSI');
      assert.strictEqual(full.name, 'BEAMPOSI');
      assert.strictEqual(brace.displayName, 'BEAMPOSit');
    }
  },
  {
    name: 'resolves a hyphenated keyword',
    run: () => {
      const doc = lookupCardDoc(index, 'WW-THRES');
      assert.ok(doc, 'WW-THRES not found');
      assert.strictEqual(doc.displayName, 'WW-THRESh');
    }
  },
  {
    name: 'returns undefined for non-command tokens',
    run: () => {
      assert.strictEqual(lookupCardDoc(index, 'PROTON'), undefined);
      assert.strictEqual(lookupCardDoc(index, 'blkbody'), undefined);
    }
  },
  {
    name: 'every card has a non-empty description and at least one alias',
    run: () => {
      for (const doc of docs) {
        assert.ok(doc.description.length > 0, `${doc.name} has an empty description`);
        assert.ok(doc.aliases.length > 0, `${doc.name} has no aliases`);
        assert.ok(!/\*Options:\*/.test(doc.description), `${doc.name} leaked the options list`);
      }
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
  console.error(`\n${failures} of ${CASES.length} hover tests failed.`);
  process.exit(1);
}
// eslint-disable-next-line no-console -- test harness output
console.log(`\nOK: ${CASES.length} hover tests passed.`);
