/**
 * Unit tests for the pure quick-fix helpers (numeric nearest-code, sign
 * stripping, integer rounding). Plain Node, no VS Code. Run via
 * `npm run test:quickfix`.
 */
import * as assert from 'assert';
import {
  fieldBoxAtColumn,
  nearestNumbers,
  padFieldValue,
  roundedInt,
  withoutLeadingSign
} from '../../src/providers/quickFixHelpers';

/** A named test case, run sequentially with a shared pass/fail tally. */
interface Case {
  readonly name: string;
  readonly run: () => void;
}

const USRBDX_CODES = [1, -1, 2, -2, 11, 9, 12, 8, 101, 99, 102, 98, 111, 109, 112, 108];

const CASES: readonly Case[] = [
  {
    name: 'nearestNumbers orders by absolute distance and caps results',
    run: () => {
      assert.deepStrictEqual(nearestNumbers(5, USRBDX_CODES, 3), [2, 8, 1]);
      assert.deepStrictEqual(nearestNumbers(100, USRBDX_CODES, 2), [99, 101]);
      assert.strictEqual(nearestNumbers(0, USRBDX_CODES, 3).length, 3);
    }
  },
  {
    name: 'nearestNumbers breaks ties by the smaller value',
    run: () => {
      // 0 is equidistant from -1 and 1; the smaller (-1) comes first.
      assert.deepStrictEqual(nearestNumbers(0, [1, -1], 2), [-1, 1]);
    }
  },
  {
    name: 'withoutLeadingSign strips a single leading sign only',
    run: () => {
      assert.strictEqual(withoutLeadingSign('-3.5'), '3.5');
      assert.strictEqual(withoutLeadingSign('+12'), '12');
      assert.strictEqual(withoutLeadingSign('2.7'), '2.7');
      assert.strictEqual(withoutLeadingSign('-1.0E-3'), '1.0E-3');
    }
  },
  {
    name: 'roundedInt rounds to the nearest integer string',
    run: () => {
      assert.strictEqual(roundedInt(13.5), '14');
      assert.strictEqual(roundedInt(13.4), '13');
      assert.strictEqual(roundedInt(-2.6), '-3');
    }
  },
  {
    name: 'fieldBoxAtColumn maps a column to its fixed-column field',
    run: () => {
      assert.deepStrictEqual(fieldBoxAtColumn(0), { start: 0, width: 8 }); // card name
      assert.deepStrictEqual(fieldBoxAtColumn(5), { start: 0, width: 8 });
      assert.deepStrictEqual(fieldBoxAtColumn(10), { start: 10, width: 10 }); // WHAT(1)
      assert.deepStrictEqual(fieldBoxAtColumn(15), { start: 10, width: 10 });
      assert.deepStrictEqual(fieldBoxAtColumn(20), { start: 20, width: 10 }); // WHAT(2)
      assert.deepStrictEqual(fieldBoxAtColumn(65), { start: 60, width: 10 }); // WHAT(6)
      assert.deepStrictEqual(fieldBoxAtColumn(70), { start: 70, width: 10 }); // SDUM
      assert.deepStrictEqual(fieldBoxAtColumn(79), { start: 70, width: 10 });
    }
  },
  {
    name: 'padFieldValue fills the field and declines overflow',
    run: () => {
      assert.strictEqual(padFieldValue('5', 10, 'right'), '         5');
      assert.strictEqual(padFieldValue('PROTON', 10, 'left'), 'PROTON    ');
      assert.strictEqual(padFieldValue('MATERIAL', 8, 'left'), 'MATERIAL');
      assert.strictEqual(padFieldValue('TOOLONGVALUE', 8, 'left'), undefined);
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
  console.error(`\n${failures} of ${CASES.length} quickFixHelpers tests failed.`);
  process.exit(1);
}
// eslint-disable-next-line no-console -- test harness output
console.log(`\nOK: ${CASES.length} quickFixHelpers tests passed.`);
