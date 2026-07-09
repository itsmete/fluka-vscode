/**
 * Unit tests for the nominal-value catalogues parsed from the manual
 * (`valueParser`) and the field-suggestion logic that drives value completion
 * (`valueSuggestions`). These run in plain Node (no VS Code) against the real
 * `FLUKA_Manual.txt`. Run via `npm run test:values`.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { FLUKA_CONSTRAINTS } from '../../src/data/flukaConstraintData';
import { collectDocumentNames } from '../../src/providers/documentNames';
import { effectiveFieldAt, indexConstraints } from '../../src/providers/flukaConstraints';
import { fieldBoxAtColumn } from '../../src/providers/quickFixHelpers';
import { parseFlukaValues } from '../../src/providers/valueParser';
import { blanksAfterToken, suggestValues, tokenSpanInField } from '../../src/providers/valueSuggestions';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const catalogue = parseFlukaValues(fs.readFileSync(path.join(PROJECT_ROOT, 'FLUKA_Manual.txt'), 'utf8'));
const constraints = indexConstraints(FLUKA_CONSTRAINTS);

/** Pads a card so a WHAT/SDUM value lands in its fixed column. */
function card(name: string, whats: readonly string[] = [], sdum = ''): string {
  let line = name.padEnd(10, ' ');
  for (const what of whats) {
    line += what.padEnd(10, ' ');
  }
  return line.padEnd(70, ' ') + sdum;
}

/** Returns the suggestion names offered at `column` of a card line. */
function namesAt(line: string, column: number): string[] {
  const resolved = effectiveFieldAt(line, column, constraints);
  return resolved ? suggestValues(resolved.field, catalogue).map((s) => s.name) : [];
}

/** A named test case, run sequentially with a shared pass/fail tally. */
interface Case {
  readonly name: string;
  readonly run: () => void;
}

const CASES: readonly Case[] = [
  {
    name: 'parses the three catalogues from the manual',
    run: () => {
      assert.ok(catalogue.particles.length > 50, `too few particles: ${catalogue.particles.length}`);
      assert.strictEqual(catalogue.generalized.length, 59, 'generalised particles lost to a strict name regex');
      // Names carrying '&' or parentheses must survive parsing.
      for (const name of ['NUC&PI+-', 'E+&E-', 'AP&AN', 'C-(A)BAR']) {
        assert.ok(catalogue.generalized.some((g) => g.name === name), `missing generalised particle ${name}`);
      }
      assert.strictEqual(catalogue.materials.length, 37, '25 single elements + 12 ICRU compounds');
      assert.deepStrictEqual(catalogue.particles.find((p) => p.name === 'PROTON'), {
        name: 'PROTON',
        code: 1,
        description: 'Proton'
      });
      assert.strictEqual(catalogue.generalized.find((g) => g.name === 'DOSE-EQ')?.code, 240);
      assert.strictEqual(catalogue.materials.find((m) => m.name === 'BLCKHOLE')?.code, 1);
      assert.ok(catalogue.materials.some((m) => m.name === 'WATER'), 'ICRU compounds missing');
      // Header, reserved and continuation rows must not become suggestions.
      assert.ok(!catalogue.particles.some((p) => /reserved/i.test(p.name)));
      assert.ok(catalogue.particles.every((p) => /^[A-Z0-9][A-Z0-9+-]{0,7}$/.test(p.name)));
    }
  },
  {
    name: 'offers beam particles on BEAM SDUM but no scored quantities',
    run: () => {
      const names = namesAt(card('BEAM', ['-50.0'], 'PROTON'), 72);
      assert.ok(names.includes('PROTON') && names.includes('NEUTRON'), 'particles missing');
      assert.ok(!names.includes('DOSE-EQ'), 'a scored quantity must not be offered on a beam');
    }
  },
  {
    name: 'offers particles and scored quantities on a USRBIN scoring field',
    run: () => {
      const names = namesAt(card('USRBIN', ['10.0', 'ENERGY', '21.0'], 'eDep'), 21);
      assert.ok(names.includes('NEUTRON'), 'particles missing');
      assert.ok(names.includes('ENERGY') && names.includes('DOSE-EQ'), 'scored quantities missing');
    }
  },
  {
    name: 'filters out mode-forbidden values on USRBIN WHAT(2)',
    run: () => {
      // Track-length binning (WHAT(1) >= 10) forbids the point-wise-only quantities.
      const track = namesAt(card('USRBIN', ['10.0', '', '21.0'], 'x'), 21);
      assert.ok(!track.includes('FISSIONS'), 'point-wise-only quantity offered on track-length binning');
      assert.ok(track.includes('DOSE-EQ'), 'track-length quantity should be offered');
      // Point-wise binning (WHAT(1) < 10) forbids the track-length-only quantities.
      const point = namesAt(card('USRBIN', ['0.0', '', '21.0'], 'x'), 21);
      assert.ok(!point.includes('DOSE-EQ'), 'track-only quantity offered on point-wise binning');
      assert.ok(point.includes('FISSIONS'), 'point-wise quantity should be offered');
    }
  },
  {
    name: 'offers pre-defined materials on ASSIGNMA WHAT(1) but not on its region or step fields',
    run: () => {
      assert.ok(namesAt(card('ASSIGNMA', ['BERYLLIU', 'TARGET']), 11).includes('BERYLLIU'));
      assert.deepStrictEqual(namesAt(card('ASSIGNMA', ['BERYLLIU', 'TARGET']), 21), [], 'region field must offer nothing');
      assert.deepStrictEqual(namesAt(card('ASSIGNMA', ['A', 'B', 'C', '1.0']), 41), [], 'step field must offer nothing');
    }
  },
  {
    name: 'DISCARD offers particle families but not scored quantities',
    run: () => {
      const names = namesAt(card('DISCARD', ['NEUTRON']), 11);
      assert.ok(names.includes('NEUTRON'), 'particles missing');
      assert.ok(names.includes('ALL-PART'), 'particle families missing (code 201)');
      // Families whose names carry '&' (codes 207, 213, 214) are handled by DISCARD.
      for (const family of ['NUC&PI+-', 'E+&E-', 'AP&AN']) {
        assert.ok(names.includes(family), `DISCARD family ${family} not offered`);
      }
      assert.ok(!names.includes('ENERGY'), 'ENERGY (code 208) is not handled by DISCARD');
      assert.ok(!names.includes('DOSE-EQ'), 'scored quantities are not handled by DISCARD');
    }
  },
  {
    name: 'EMFCUT offers materials only in the PROD-CUT mode',
    run: () => {
      assert.ok(namesAt(card('EMFCUT', ['1.0', '1.0', '1.0'], 'PROD-CUT'), 41).includes('LEAD'));
      assert.deepStrictEqual(namesAt(card('EMFCUT', ['1.0', '1.0', '1.0'], 'PROMPT'), 41), []);
    }
  },
  {
    name: 'offers enumerated SDUM options and valid numeric codes',
    run: () => {
      assert.ok(namesAt(card('DEFAULTS', [], 'PRECISIO'), 72).includes('PRECISIO'));
      assert.ok(namesAt(card('USRBIN', ['10.0'], 'x'), 11).includes('11'), 'binning codes missing');
    }
  },
  {
    name: 'offers nothing for a field the mode ignores, or an unknown card',
    run: () => {
      // BEAMPOS FLOOD ignores WHAT(2); an ignored field must offer no values.
      assert.deepStrictEqual(namesAt(card('BEAMPOS', ['1.0', '2.0'], 'FLOOD'), 21), []);
      assert.deepStrictEqual(namesAt(card('NOTACARD', ['1.0']), 11), []);
    }
  },
  {
    name: 'collects the region and material names an input defines about itself',
    run: () => {
      const text = [
        card('GEOBEGIN', [], 'COMBNAME'),
        '    0    0',
        '    SPH ball       0.0 0.0 0.0 10.0',
        'END',
        'BLACK        5 +ball',
        'TARGET       5 -ball',
        'END',
        card('GEOEND'),
        card('MATERIAL', ['4.0', '', '1.848'], 'BERYLLIU'),
        card('COMPOUND', ['2.0', 'HYDROGEN', '1.0', 'OXYGEN'], 'MYWATER')
      ].join('\n');
      const names = collectDocumentNames(text);
      assert.deepStrictEqual(names.regions, ['BLACK', 'TARGET'], 'region names not collected');
      assert.deepStrictEqual(names.materials, ['BERYLLIU', 'MYWATER'], 'declared materials not collected');
      // Body names (inside the first END) must not be mistaken for regions.
      assert.ok(!names.regions.includes('SPH'));
    }
  },
  {
    name: 'offers the document own regions on a region field, and its materials first',
    run: () => {
      const names = { regions: ['BLACK', 'TARGET'], materials: ['MYALLOY'] };
      const region = effectiveFieldAt(card('ASSIGNMA', ['LEAD', 'BLA']), 21, constraints);
      assert.ok(region);
      assert.deepStrictEqual(
        suggestValues(region.field, catalogue, names).map((s) => s.name),
        ['BLACK', 'TARGET'],
        'region field should offer only this input\'s regions'
      );

      const material = effectiveFieldAt(card('ASSIGNMA', ['LEA', 'BLACK']), 11, constraints);
      assert.ok(material);
      const offered = suggestValues(material.field, catalogue, names).map((s) => s.name);
      assert.strictEqual(offered[0], 'MYALLOY', 'a locally declared material should be offered first');
      assert.ok(offered.includes('LEAD'), 'pre-defined materials still offered');
    }
  },
  {
    name: 'tokenSpanInField clamps the typed token to its field',
    run: () => {
      const box = fieldBoxAtColumn(11); // WHAT(1): columns 10..19 (0-indexed)
      const line = 'BEAM      PROT      ';
      assert.deepStrictEqual(tokenSpanInField(line, 14, box), { start: 10, end: 14 });
      // A cursor on the blanks after the token yields an empty span, not the token.
      assert.deepStrictEqual(tokenSpanInField(line, 16, box), { start: 16, end: 16 });
      assert.strictEqual(blanksAfterToken(line, 14, box), 6);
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
  console.error(`\n${failures} of ${CASES.length} value-suggestion tests failed.`);
  process.exit(1);
}
// eslint-disable-next-line no-console -- test harness output
console.log(`\nOK: ${CASES.length} value-suggestion tests passed.`);
