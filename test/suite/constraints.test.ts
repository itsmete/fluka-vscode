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
    name: 'skips a USRBIN continuation card (& in SDUM) — no false positives',
    run: () => {
      // The second card carries mesh bounds, not first-card fields; WHAT(1)=-50
      // must NOT be checked against the binning-code set.
      const first = card('USRBIN', ['10.0', 'ENERGY', '21.0'], 'eDep');
      const cont = card('USRBIN', ['-50.0', '-50.0', '-10.0', '100.0', '100.0', '60.0'], '&');
      assert.deepStrictEqual(codesFor(first + '\n' + cont), []);
    }
  },
  {
    name: 'flags an out-of-range USRBIN binning code and accepts a valid one',
    run: () => {
      assert.ok(codesFor(card('USRBIN', ['25.0', 'ENERGY', '21.0'], 'eDep')).includes(CONSTRAINT_RULE.ENUM));
      assert.deepStrictEqual(codesFor(card('USRBIN', ['11.0', 'ENERGY', '21.0'], 'eDep')), []);
    }
  },
  {
    name: 'flags mode-forbidden USRBIN WHAT(2)/WHAT(1) combinations',
    run: () => {
      // FISSIONS is point-wise only: invalid with track-length binning (WHAT(1) ≥ 10).
      assert.ok(codesFor(card('USRBIN', ['10.0', 'FISSIONS', '21.0'], 'fis')).includes(CONSTRAINT_RULE.ENUM));
      assert.deepStrictEqual(codesFor(card('USRBIN', ['0.0', 'FISSIONS', '21.0'], 'fis')), []);
      // DOSE-EQ is track-length only: invalid with point-wise binning (WHAT(1) < 10).
      assert.ok(codesFor(card('USRBIN', ['0.0', 'DOSE-EQ', '21.0'], 'deq')).includes(CONSTRAINT_RULE.ENUM));
      assert.deepStrictEqual(codesFor(card('USRBIN', ['10.0', 'DOSE-EQ', '21.0'], 'deq')), []);
    }
  },
  {
    name: 'applies MGNFIELD positivity only for a blank (uniform-field) SDUM',
    run: () => {
      // Blank SDUM = uniform field: WHAT(1) (max angle) must not be negative.
      assert.ok(
        codesFor(card('MGNFIELD', ['-1.0', '0.05', '0.1', '0.0', '0.0', '2.0'])).includes(CONSTRAINT_RULE.SIGN)
      );
      assert.deepStrictEqual(codesFor(card('MGNFIELD', ['30.0', '0.05', '0.1', '0.0', '0.0', '2.0'])), []);
      // Non-blank transformation-name SDUM: WHAT(1) is a signed strength → no sign rule.
      assert.deepStrictEqual(codesFor(card('MGNFIELD', ['-1.0', '0.0', '2.0'], 'DIPOLE')), []);
    }
  },
  {
    name: 'accepts any-magnitude USRTRACK/USRCOLL binning sign (no closed code set)',
    run: () => {
      // WHAT(1) sign selects linear (>0) / logarithmic (<0); the magnitude is
      // free, so 2.0 is a valid linear binning and must not be flagged.
      assert.deepStrictEqual(codesFor(card('USRTRACK', ['-1.0', 'NEUTRON', '-21.0', '3.0'])), []);
      assert.deepStrictEqual(codesFor(card('USRTRACK', ['2.0', 'NEUTRON', '-21.0', '3.0'])), []);
      assert.deepStrictEqual(codesFor(card('USRCOLL', ['1.0', 'NEUTRON', '-21.0', '3.0'])), []);
    }
  },
  {
    name: 'accepts AUXSCORE estimator by name or code, flags invalid ones',
    run: () => {
      assert.deepStrictEqual(codesFor(card('AUXSCORE', ['USRBIN', 'PROTON'], 'AMB74')), []);
      assert.deepStrictEqual(codesFor(card('AUXSCORE', ['2.0', 'PROTON'])), []);
      assert.ok(codesFor(card('AUXSCORE', ['9.0', 'PROTON'])).includes(CONSTRAINT_RULE.ENUM));
      assert.ok(codesFor(card('AUXSCORE', ['NOPE', 'PROTON'])).includes(CONSTRAINT_RULE.ENUM));
    }
  },
  {
    name: 'validates new biasing/physics SDUM enums and material ranges',
    run: () => {
      assert.deepStrictEqual(codesFor(card('BIASING', ['1.0', '2.0', '5.0', 'REG1'], 'PRINT')), []);
      assert.ok(codesFor(card('BIASING', ['1.0', '2.0', '5.0', 'REG1'], 'NONSENSE')).includes(CONSTRAINT_RULE.ENUM));
      assert.deepStrictEqual(codesFor(card('LAM-BIAS', [], 'INEPRI')), []);
      assert.ok(codesFor(card('LAM-BIAS', [], 'BOGUS')).includes(CONSTRAINT_RULE.ENUM));
      assert.ok(codesFor(card('MUPHOTON', ['3.0'])).includes(CONSTRAINT_RULE.ENUM));
      assert.deepStrictEqual(codesFor(card('MUPHOTON', ['2.0', '', '', '3.0', 'LEAD'])), []);
      // LOW-BIAS survival probability must be ≤ 1.
      assert.ok(codesFor(card('LOW-BIAS', ['1.0', '5.0', '1.5', 'REG1', 'REG2'])).includes(CONSTRAINT_RULE.RANGE));
      assert.deepStrictEqual(codesFor(card('LOW-BIAS', ['1.0', '5.0', '0.5', 'REG1', 'REG2'])), []);
    }
  },
  {
    name: 'flags a not-implemented card (EXPTRANS) and skips its field checks',
    run: () => {
      assert.deepStrictEqual(codesFor(card('EXPTRANS', ['1.0', '2.0'])), [CONSTRAINT_RULE.NOT_AVAILABLE]);
    }
  },
  {
    name: 'enforces the USRBDX composite WHAT(1) binning-code set',
    run: () => {
      assert.ok(codesFor(card('USRBDX', ['5.0', 'NEUTRON', '-21.0', 'REG1', 'REG2'])).includes(CONSTRAINT_RULE.ENUM));
      assert.deepStrictEqual(codesFor(card('USRBDX', ['11.0', 'NEUTRON', '-21.0', 'REG1', 'REG2'])), []);
      assert.deepStrictEqual(codesFor(card('USRBDX', ['-2.0', 'NEUTRON', '-21.0', 'REG1', 'REG2'])), []);
    }
  },
  {
    name: 'hints (information) when a value lands in a BEAMPOS field unused by the mode',
    run: () => {
      // SPHE-VOL reads WHAT(1-2) only; WHAT(3) and WHAT(4) here are ignored by FLUKA.
      const codes = codesFor(card('BEAMPOSI', ['0.0', '0.0', '0.0', '1.0'], 'SPHE-VOL'));
      assert.ok(codes.includes(CONSTRAINT_RULE.IGNORED_FIELD), 'unused BEAMPOS field not hinted');
      // Blank unused fields are fine, and CART-VOL uses all six WHATs (no hint).
      assert.deepStrictEqual(codesFor(card('BEAMPOSI', ['1.0', '2.0'], 'SPHE-VOL')), []);
      assert.deepStrictEqual(codesFor(card('BEAMPOSI', ['1.0', '2.0', '3.0', '4.0', '5.0', '6.0'], 'CART-VOL')), []);
    }
  },
  {
    name: 'parseFlukaNumber accepts Fortran implicit-exponent reals',
    run: () => {
      assert.strictEqual(parseFlukaNumber('1.5+3'), 1500);
      assert.strictEqual(parseFlukaNumber('6.02-7'), 6.02e-7);
      assert.strictEqual(parseFlukaNumber('-50.0'), -50);
    }
  },
  {
    name: 'recognises the BEAMPOS short form and validates it as BEAMPOSI',
    run: () => {
      // BEAMPOS (7-char) must NOT be flagged unknown and must get BEAMPOSI rules.
      assert.deepStrictEqual(codesFor(card('BEAMPOS', ['0.0', '0.0', '-50.0'])), []);
      const codes = codesFor(card('BEAMPOS', ['0.0', '0.0', '0.0', '1.0'], 'SPHE-VOL'));
      assert.ok(codes.includes(CONSTRAINT_RULE.IGNORED_FIELD), 'alias did not inherit BEAMPOSI variants');
    }
  },
  {
    name: 'accepts GEOBEGIN WHAT(2) = 0.0 (request the default accuracy)',
    run: () => {
      const text = card('GEOBEGIN', ['', '0.0'], 'COMBNAME') + '\n' + card('GEOEND');
      assert.deepStrictEqual(codesFor(text), []);
    }
  },
  {
    name: 'GLOBAL disables checks only when WHAT(4) requests free format',
    run: () => {
      // Fixed-format GLOBAL (WHAT(4) blank): the rest of the document is still checked.
      const fixed = card('GLOBAL', ['20000.0']) + '\n' + card('DEFAULTS', [], 'NOPE');
      assert.ok(codesFor(fixed).includes(CONSTRAINT_RULE.ENUM), 'fixed GLOBAL wrongly disabled checks');
      // GLOBAL WHAT(4)=2 requests free format: column checks are skipped.
      const free = card('GLOBAL', ['', '', '', '2.0']) + '\n' + card('DEFAULTS', [], 'NOPE');
      assert.deepStrictEqual(codesFor(free), []);
    }
  },
  {
    name: 'FREE disables checks until a FIXED card re-enables them',
    run: () => {
      const text = ['FREE', card('DEFAULTS', [], 'NOPE'), 'FIXED', card('MATERIAL', ['13.5'], 'X')].join('\n');
      const codes = codesFor(text);
      assert.ok(!codes.includes(CONSTRAINT_RULE.ENUM), 'free-format DEFAULTS should be skipped');
      assert.ok(codes.includes(CONSTRAINT_RULE.INTEGER), 'post-FIXED MATERIAL should be checked');
    }
  },
  {
    name: 'a FIXED card does not re-enable checks under a free-format GLOBAL',
    run: () => {
      // GLOBAL WHAT(4)=2 applies to the whole input; FIXED only undoes a FREE.
      const text = [card('GLOBAL', ['', '', '', '2.0']), 'FIXED', card('MATERIAL', ['13.5'], 'X')].join('\n');
      assert.deepStrictEqual(codesFor(text), [], 'FIXED wrongly re-enabled column checks');
    }
  },
  {
    name: 'PLOTGEOM suppresses the next line only when its input follows inline',
    run: () => {
      // WHAT(6) blank/0: the PLOTGEOM input follows, so that line is free text.
      assert.deepStrictEqual(codesFor(card('PLOTGEOM') + '\nMATERAIL'), []);
      // WHAT(6) = 21: the input is read from an external file, so the next line
      // is a real command card and its typo must still be reported.
      const external = card('PLOTGEOM', ['', '', '', '', '', '21.0']) + '\nMATERAIL';
      assert.ok(codesFor(external).includes(CONSTRAINT_RULE.UNKNOWN_CARD));
    }
  },
  {
    name: 'strips an in-line ! comment before parsing card fields',
    run: () => {
      // Without stripping, "!density…" lands in WHAT(3) and TYPE-errors on a real field.
      const line = 'MATERIAL'.padEnd(10, ' ') + '13.0'.padEnd(20, ' ') + '!density 2.70 comment';
      assert.deepStrictEqual(codesFor(line), []);
    }
  },
  {
    name: 'does not flag a free-text filename line after OPEN (but does after SCRATCH)',
    run: () => {
      assert.deepStrictEqual(codesFor(card('OPEN', ['21.0'], 'NEW') + '\nrandom.out'), []);
      assert.ok(codesFor(card('OPEN', ['21.0'], 'SCRATCH') + '\nMATERAIL').includes(CONSTRAINT_RULE.UNKNOWN_CARD));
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
