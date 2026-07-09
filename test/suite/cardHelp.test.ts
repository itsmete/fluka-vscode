/**
 * Unit tests for the pure card-help renderer shared by the hover and completion
 * providers. These run in plain Node (no VS Code): they parse the real
 * `FLUKA_Manual.txt`, render a couple of cards and assert the Markdown layout.
 * Run via `npm run test:cardhelp`. (CLAUDE.md: every provider has its own test.)
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { FLUKA_CONSTRAINTS } from '../../src/data/flukaConstraintData';
import { buildCardHelp } from '../../src/providers/cardHelp';
import { indexConstraints } from '../../src/providers/flukaConstraints';
import { CardDoc, indexCardDocs, lookupCardDoc, parseCardDocs } from '../../src/providers/manualParser';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const MANUAL_PATH = path.join(PROJECT_ROOT, 'FLUKA_Manual.txt');

const index = indexCardDocs(parseCardDocs(fs.readFileSync(MANUAL_PATH, 'utf8')));

/** Looks a card up or fails the test if it is missing. */
function require_(name: string): CardDoc {
  const doc = lookupCardDoc(index, name);
  assert.ok(doc, `${name} not found`);
  return doc;
}

/** A named test case, run sequentially with a shared pass/fail tally. */
interface Case {
  readonly name: string;
  readonly run: () => void;
}

const constraints = indexConstraints(FLUKA_CONSTRAINTS);

const CASES: readonly Case[] = [
  {
    name: 'states what each field accepts when a constraint is supplied',
    run: () => {
      const beam = buildCardHelp(require_('BEAM'), constraints.get('BEAM'));
      assert.match(beam, /\*\*WHAT\(1\)\*\* _\(required\)_ —/, 'requiredness not marked on the field id');
      assert.match(beam, /\*\*SDUM\*\* — .*_\(accepts: particle names\)_/, 'SDUM value set not stated');
      assert.ok(!/accepts: required/.test(beam), 'requiredness leaked into the accepts clause');

      const assign = buildCardHelp(require_('ASSIGNMA'), constraints.get('ASSIGNMA'));
      assert.match(assign, /\*\*WHAT\(1\)\*\* — .*_\(accepts: material names\)_/);
      assert.match(assign, /\*\*WHAT\(2\)\*\* — .*_\(accepts: region names\)_/);

      const defaults = buildCardHelp(require_('DEFAULTS'), constraints.get('DEFAULTS'));
      assert.match(defaults, /accepts: one of PRECISIO, /, 'closed SDUM set not listed');

      const usrbin = buildCardHelp(require_('USRBIN'), constraints.get('USRBIN'));
      assert.match(usrbin, /accepts: code 0, 1, 2, /, 'numeric code set not listed');
      assert.match(usrbin, /accepts: particle names or scored quantities/, 'scoring catalogues not stated');
    }
  },
  {
    name: 'omits the accepts clause when no constraint is supplied',
    run: () => {
      assert.ok(!buildCardHelp(require_('BEAM')).includes('_(accepts:'), 'accepts clause rendered without a constraint');
    }
  },
  {
    name: 'renders heading, description and a fenced usage template',
    run: () => {
      const help = buildCardHelp(require_('BEAM'));
      assert.match(help, /^\*\*BEAM\*\* — FLUKA command/, 'missing heading');
      assert.match(help, /Defines several beam characteristics/, 'missing description');
      assert.match(help, /\*\*Usage\*\*/, 'missing Usage section');
      assert.match(
        help,
        /```fluka\nBEAM WHAT\(1\) WHAT\(2\) WHAT\(3\) WHAT\(4\) WHAT\(5\) WHAT\(6\) SDUM\n```/,
        'missing fenced template'
      );
    }
  },
  {
    name: 'renders a parameter bullet per field with its default',
    run: () => {
      const help = buildCardHelp(require_('BEAM'));
      assert.match(help, /\*\*Parameters\*\*/, 'missing Parameters section');
      assert.match(help, /- \*\*WHAT\(1\)\*\* — .*momentum/i, 'WHAT(1) bullet missing or empty');
      assert.match(help, /- \*\*SDUM\*\* — .*_\(default: PROTON\)_/, 'SDUM default not rendered');
    }
  },
  {
    name: 'renders a See also footer',
    run: () => {
      const help = buildCardHelp(require_('BEAM'));
      assert.match(help, /\*\*See also:\*\* BEAMAXES, BEAMPOSit, SOURCE, SPECSOUR/);
    }
  },
  {
    name: 'omits Parameters for a card that takes none',
    run: () => {
      const help = buildCardHelp(require_('GEOEND'));
      assert.ok(!/\*\*Parameters\*\*/.test(help), 'GEOEND should have no Parameters section');
      assert.match(help, /```fluka\nGEOEND\n```/, 'bare template missing');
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
  console.error(`\n${failures} of ${CASES.length} cardHelp tests failed.`);
  process.exit(1);
}
// eslint-disable-next-line no-console -- test harness output
console.log(`\nOK: ${CASES.length} cardHelp tests passed.`);
