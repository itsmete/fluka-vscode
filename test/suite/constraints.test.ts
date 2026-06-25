/**
 * Unit tests for the FLUKA card constraint engine. These run in plain Node (no
 * VS Code): they exercise the curated constraint data against hand-written input
 * snippets and assert which diagnostics are (and are not) produced. Run via
 * `npm run test:constraints`. (CLAUDE.md: every provider has its own test file.)
 */
import * as assert from 'assert';
import { FLUKA_CONSTRAINTS } from '../../src/data/flukaConstraintData';
import {
  CONSTRAINT_RULE,
  indexConstraints,
  parseFlukaNumber,
  validateFlukaConstraints
} from '../../src/providers/flukaConstraints';
import { FlukaDiagnostic } from '../../src/providers/flukaAnalysis';

const constraints = indexConstraints(FLUKA_CONSTRAINTS);

/** Pads a card so a WHAT/SDUM value lands in its fixed column. */
function card(name: string, whats: readonly string[] = [], sdum = ''): string {
  let line = name.padEnd(10, ' ');
  for (const what of whats) {
    line += what.padEnd(10, ' ');
  }
  line = line.padEnd(70, ' ');
  return line + sdum;
}

/** Validates a single line (with the document context it needs) and returns the codes found. */
function codesFor(text: string): string[] {
  return validateFlukaConstraints(text, constraints).map((d) => d.code);
}

/** A named test case, run sequentially with a shared pass/fail tally. */
interface Case {
  readonly name: string;
  readonly run: () => void;
}

const CASES: readonly Case[] = [
  {
    name: 'parseFlukaNumber accepts FLUKA reals and rejects names',
    run: () => {
      assert.strictEqual(parseFlukaNumber('-50.0'), -50);
      assert.strictEqual(parseFlukaNumber('1.5E3'), 1500);
      assert.strictEqual(parseFlukaNumber('.5'), 0.5);
      assert.strictEqual(parseFlukaNumber('1d-2'), 0.01);
      assert.strictEqual(parseFlukaNumber('PROTON'), undefined);
    }
  },
  {
    name: 'accepts a well-formed BEAM card',
    run: () => {
      const text = card('BEAM', ['-3.5'], 'PROTON') + '\n' + card('GEOBEGIN', [], 'COMBNAME') + '\n' + card('GEOEND');
      assert.deepStrictEqual(codesFor(text), []);
    }
  },
  {
    name: 'flags a blank required BEAM WHAT(1)',
    run: () => {
      const codes = codesFor(card('BEAM', [''], 'PROTON'));
      assert.ok(codes.includes(CONSTRAINT_RULE.REQUIRED), 'missing required WHAT(1) not flagged');
    }
  },
  {
    name: 'flags BEAM WHAT(1) = 0 (must be non-zero)',
    run: () => {
      const codes = codesFor(card('BEAM', ['0.0'], 'PROTON'));
      assert.ok(codes.includes(CONSTRAINT_RULE.SIGN), 'zero momentum/energy not flagged');
    }
  },
  {
    name: 'flags a negative MATERIAL density and accepts a positive one',
    run: () => {
      const bad = codesFor(card('MATERIAL', ['1.0', '', '-2.7'], 'BADMAT'));
      assert.ok(bad.includes(CONSTRAINT_RULE.SIGN), 'negative density not flagged');
      const good = codesFor(card('MATERIAL', ['13.0', '', '2.7'], 'ALUMINUM'));
      assert.deepStrictEqual(good, []);
    }
  },
  {
    name: 'flags a non-integer MATERIAL atomic number',
    run: () => {
      const codes = codesFor(card('MATERIAL', ['13.5'], 'WEIRD'));
      assert.ok(codes.includes(CONSTRAINT_RULE.INTEGER), 'fractional Z not flagged');
    }
  },
  {
    name: 'accepts a name in an ASSIGNMA name-based field',
    run: () => {
      const codes = codesFor(card('ASSIGNMA', ['WATER', 'REG1']));
      assert.deepStrictEqual(codes, [], 'name-based ASSIGNMA should be accepted');
    }
  },
  {
    name: 'flags an unknown DEFAULTS SDUM option',
    run: () => {
      assert.ok(codesFor(card('DEFAULTS', [], 'WHATEVER')).includes(CONSTRAINT_RULE.ENUM));
      assert.deepStrictEqual(codesFor(card('DEFAULTS', [], 'PRECISIO')), []);
    }
  },
  {
    name: 'flags a missing DEFAULTS SDUM',
    run: () => {
      assert.ok(codesFor(card('DEFAULTS')).includes(CONSTRAINT_RULE.REQUIRED));
    }
  },
  {
    name: 'flags an unknown GEOBEGIN format and accepts a known one',
    run: () => {
      const pair = (sdum: string): string => card('GEOBEGIN', [], sdum) + '\n' + card('GEOEND');
      assert.ok(codesFor(pair('NOPENOPE')).includes(CONSTRAINT_RULE.ENUM));
      assert.deepStrictEqual(codesFor(pair('COMBNAME')), []);
    }
  },
  {
    name: 'flags GEOBEGIN without a matching GEOEND',
    run: () => {
      const codes = codesFor(card('GEOBEGIN', [], 'COMBNAME'));
      assert.ok(codes.includes(CONSTRAINT_RULE.PAIR), 'unpaired GEOBEGIN not flagged');
    }
  },
  {
    name: 'flags a duplicated singleton card once, on the second occurrence',
    run: () => {
      const text = card('DEFAULTS', [], 'PRECISIO') + '\n' + card('DEFAULTS', [], 'EM-CASCA');
      const diags = validateFlukaConstraints(text, constraints).filter(
        (d: FlukaDiagnostic) => d.code === CONSTRAINT_RULE.SINGLETON
      );
      assert.strictEqual(diags.length, 1, 'duplicate DEFAULTS should be flagged exactly once');
      assert.strictEqual(diags[0].line, 1, 'duplicate should be flagged on the second occurrence');
    }
  },
  {
    name: 'skips all checks for free-format documents',
    run: () => {
      // A FREE card means columns are no longer authoritative; do not guess.
      const text = 'FREE\n' + card('MATERIAL', ['13.5'], 'X') + '\n' + card('DEFAULTS', [], 'NOPE');
      assert.deepStrictEqual(codesFor(text), []);
    }
  },
  {
    name: 'ignores comment lines and non-card lines',
    run: () => {
      const text = '* MATERIAL 13.5 should be ignored in a comment\nRPP body 1 2 3';
      assert.deepStrictEqual(codesFor(text), []);
    }
  },
  {
    name: 'flags an unknown PHYSICS / EMFCUT / OPEN SDUM option',
    run: () => {
      assert.ok(codesFor(card('PHYSICS', [], 'NONSENSE')).includes(CONSTRAINT_RULE.ENUM));
      assert.deepStrictEqual(codesFor(card('PHYSICS', ['1.0'], 'COALESCE')), []);
      const geo = card('GEOBEGIN', [], 'COMBNAME') + '\n' + card('GEOEND');
      assert.ok(codesFor(card('EMFCUT', ['1.0E-3'], 'BOGUS')).includes(CONSTRAINT_RULE.ENUM));
      assert.deepStrictEqual(codesFor(card('EMFCUT', ['1.0E-3'], 'PROD-CUT') + '\n' + geo).filter((c) => c !== CONSTRAINT_RULE.PAIR), []);
      assert.ok(codesFor(card('OPEN', ['0.0'], 'NEW')).includes(CONSTRAINT_RULE.SIGN));
      assert.ok(codesFor(card('OPEN', ['21.0'], 'BADMODE')).includes(CONSTRAINT_RULE.ENUM));
    }
  },
  {
    name: 'accepts a blank SDUM where the manual allows it (BEAMPOSI, EMFCUT)',
    run: () => {
      // Blank-SDUM variants are valid; the enum check must not fire on blanks.
      assert.deepStrictEqual(codesFor(card('BEAMPOSI', ['0.0', '0.0', '-50.0'])), []);
      assert.deepStrictEqual(codesFor(card('EMFCUT', ['1.0E-3', '1.0E-3'])), []);
    }
  },
  {
    name: 'flags COMPOUND without a MATERIAL, accepts it with one',
    run: () => {
      const lone = card('COMPOUND', ['2.0', 'HYDROGEN', '1.0', 'OXYGEN'], 'WATER');
      assert.ok(codesFor(lone).includes(CONSTRAINT_RULE.PAIR), 'unpaired COMPOUND not flagged');
      const paired = lone + '\n' + card('MATERIAL', ['', '', '1.0'], 'WATER');
      assert.deepStrictEqual(codesFor(paired), []);
    }
  },
  {
    name: 'flags a misspelled card and suggests the right one',
    run: () => {
      const diags = validateFlukaConstraints(card('MATERAIL', ['13.0']), constraints);
      const unknown = diags.find((d) => d.code === CONSTRAINT_RULE.UNKNOWN_CARD);
      assert.ok(unknown, 'misspelled MATERAIL not flagged');
      assert.match(unknown.message, /MATERIAL/, 'did not suggest MATERIAL');
    }
  },
  {
    name: 'does not flag a non-card token with no close match',
    run: () => {
      assert.deepStrictEqual(codesFor(card('XYZZY', ['1.0'])), []);
    }
  },
  {
    name: 'does not flag geometry bodies, region lines or TITLE free text',
    run: () => {
      const text = [
        'TITLE',
        'My benchmark run number 42',
        card('GEOBEGIN', [], 'COMBNAME'),
        'RPP body1     -50.0      50.0     -50.0      50.0       0.0     100.0',
        'SPH ball       0.0       0.0      50.0      10.0',
        'END',
        'REG1         5 +body1 -ball',
        'END',
        card('GEOEND')
      ].join('\n');
      assert.deepStrictEqual(codesFor(text), []);
    }
  },
  {
    name: 'produces no false positives on a broad valid input',
    run: () => {
      const text = [
        card('BEAM', ['-3.5'], 'PROTON'),
        card('BEAMPOSI', ['0.0', '0.0', '-50.0']),
        card('MATERIAL', ['13.0', '', '2.70', '26.0'], 'ALUMINUM'),
        card('ASSIGNMA', ['ALUMINUM', 'REG1']),
        card('MGNFIELD', ['30.0', '0.05', '0.1', '0.0', '0.0', '2.0']),
        card('PHYSICS', ['1.0'], 'COALESCE'),
        card('USRBIN', ['10.0', 'ENERGY', '21.0'], 'eDep'),
        card('RESNUCLE', ['3.0', '-21.0', '30.0', '10.0', 'REG1'], 'resn'),
        card('DCYSCORE', ['1.0', '', '', 'resn'], 'RESNUCLE'),
        card('OPEN', ['21.0'], 'NEW'),
        card('GEOBEGIN', [], 'COMBNAME'),
        card('GEOEND'),
        card('RANDOMIZ', ['1.0']),
        card('START', ['5000.0']),
        card('STOP')
      ].join('\n');
      assert.deepStrictEqual(codesFor(text), []);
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
  console.error(`\n${failures} of ${CASES.length} constraint tests failed.`);
  process.exit(1);
}
// eslint-disable-next-line no-console -- test harness output
console.log(`\nOK: ${CASES.length} constraint tests passed.`);
