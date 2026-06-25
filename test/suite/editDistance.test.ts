/**
 * Unit tests for the edit-distance helpers that back card-typo detection and
 * the "did you mean" quick fixes. Plain Node, no VS Code. Run via
 * `npm run test:editdistance`.
 */
import * as assert from 'assert';
import { levenshtein, nearestMatches } from '../../src/providers/editDistance';

/** A named test case, run sequentially with a shared pass/fail tally. */
interface Case {
  readonly name: string;
  readonly run: () => void;
}

const CARDS = ['MATERIAL', 'BEAM', 'BEAMPOSI', 'GEOBEGIN', 'GEOEND', 'ASSIGNMA', 'START', 'STOP'];

const CASES: readonly Case[] = [
  {
    name: 'levenshtein basics',
    run: () => {
      assert.strictEqual(levenshtein('BEAM', 'BEAM'), 0);
      assert.strictEqual(levenshtein('BEAN', 'BEAM'), 1);
      assert.strictEqual(levenshtein('MATERAIL', 'MATERIAL'), 2);
      assert.strictEqual(levenshtein('', 'ABC'), 3);
    }
  },
  {
    name: 'nearestMatches finds the obvious typo target',
    run: () => {
      assert.deepStrictEqual(nearestMatches('MATERAIL', CARDS, { maxDistance: 2, maxResults: 3 }), ['MATERIAL']);
      assert.deepStrictEqual(nearestMatches('BEAN', CARDS, { maxDistance: 1, maxResults: 3 }), ['BEAM']);
    }
  },
  {
    name: 'nearestMatches is case-insensitive and preserves candidate casing',
    run: () => {
      assert.deepStrictEqual(nearestMatches('geoend', CARDS, { maxDistance: 1, maxResults: 1 }), ['GEOEND']);
    }
  },
  {
    name: 'nearestMatches returns nothing beyond the distance bound',
    run: () => {
      assert.deepStrictEqual(nearestMatches('XYZZY', CARDS, { maxDistance: 2, maxResults: 3 }), []);
    }
  },
  {
    name: 'nearestMatches caps and orders results by distance',
    run: () => {
      const result = nearestMatches('STAR', CARDS, { maxDistance: 4, maxResults: 2 });
      assert.strictEqual(result[0], 'START'); // distance 1, nearest first
      assert.ok(result.length <= 2);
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
  console.error(`\n${failures} of ${CASES.length} editDistance tests failed.`);
  process.exit(1);
}
// eslint-disable-next-line no-console -- test harness output
console.log(`\nOK: ${CASES.length} editDistance tests passed.`);
