/**
 * Unit tests for the pure FLUKA diagnostics analysis layer (`flukaAnalysis`).
 *
 * These run in plain Node (no VS Code) by exercising `analyzeFlukaDocument`
 * directly. Run via `npm run test:diagnostics`. (CLAUDE.md: every provider has
 * its own test file.)
 */
import * as assert from 'assert';
import {
  analyzeFlukaDocument,
  FLUKA_RULE,
  FlukaDiagnostic
} from '../../src/providers/flukaAnalysis';

/** Returns the diagnostics on a given 0-indexed line matching an optional rule code. */
function onLine(diags: FlukaDiagnostic[], line: number, code?: string): FlukaDiagnostic[] {
  return diags.filter((d) => d.line === line && (code === undefined || d.code === code));
}

/** A named test case, run sequentially with a shared pass/fail tally. */
interface Case {
  readonly name: string;
  readonly run: () => void;
}

const CASES: readonly Case[] = [
  {
    name: 'flags a tab character as an error at its column',
    run: () => {
      const diags = analyzeFlukaDocument('BEAM\t-50.0');
      const tabs = onLine(diags, 0, FLUKA_RULE.TAB);
      assert.strictEqual(tabs.length, 1, 'expected exactly one tab diagnostic');
      assert.strictEqual(tabs[0].severity, 'error');
      assert.strictEqual(tabs[0].startCol, 4);
      assert.strictEqual(tabs[0].endCol, 5);
    }
  },
  {
    name: 'flags every tab on a line',
    run: () => {
      const diags = analyzeFlukaDocument('\tBEAM\t');
      assert.strictEqual(onLine(diags, 0, FLUKA_RULE.TAB).length, 2);
    }
  },
  {
    name: 'warns when a non-blank character sits past column 80',
    run: () => {
      const line = 'BEAM'.padEnd(80, ' ') + 'XYZ';
      const diags = analyzeFlukaDocument(line);
      const long = onLine(diags, 0, FLUKA_RULE.LINE_LENGTH);
      assert.strictEqual(long.length, 1);
      assert.strictEqual(long[0].severity, 'warning');
      assert.strictEqual(long[0].startCol, 80);
      assert.strictEqual(long[0].endCol, 83);
    }
  },
  {
    name: 'does not warn for trailing whitespace past column 80',
    run: () => {
      // FLUKA ignores trailing blanks, so a space-padded line is not over-long.
      assert.strictEqual(onLine(analyzeFlukaDocument('BEAM'.padEnd(90, ' ')), 0, FLUKA_RULE.LINE_LENGTH).length, 0);
    }
  },
  {
    name: 'ignores an in-line ! comment for length and tab checks',
    run: () => {
      // Comment text past column 80 must not warn about length.
      const longComment = 'BEAM        -50.0' + ' '.repeat(50) + '! a trailing comment well past column 80 of the line';
      assert.strictEqual(onLine(analyzeFlukaDocument(longComment), 0, FLUKA_RULE.LINE_LENGTH).length, 0);
      // A tab inside the comment (after !) must not be flagged.
      assert.strictEqual(onLine(analyzeFlukaDocument('BEAM      -50.0   ! note\twith tab'), 0, FLUKA_RULE.TAB).length, 0);
    }
  },
  {
    name: 'does not warn for a line of exactly 80 columns',
    run: () => {
      const diags = analyzeFlukaDocument('X'.repeat(80));
      assert.strictEqual(onLine(diags, 0, FLUKA_RULE.LINE_LENGTH).length, 0);
    }
  },
  {
    name: 'flags non-blank columns 9-10 on a command card',
    run: () => {
      //        12345678901  -> columns 9 and 10 carry "XY"
      const diags = analyzeFlukaDocument('BEAM    XY  -50.0');
      const sep = onLine(diags, 0, FLUKA_RULE.BLANK_SEPARATOR);
      assert.strictEqual(sep.length, 1);
      assert.strictEqual(sep[0].severity, 'warning');
      assert.strictEqual(sep[0].startCol, 8);
      assert.strictEqual(sep[0].endCol, 10);
    }
  },
  {
    name: 'accepts a correctly aligned command card',
    run: () => {
      const diags = analyzeFlukaDocument('BEAM        -50.0                                                      PROTON');
      assert.strictEqual(diags.length, 0, `expected no diagnostics, got ${JSON.stringify(diags)}`);
    }
  },
  {
    name: 'does not apply the blank-separator rule to non-command lines',
    run: () => {
      // A region line and a free text line both have content in columns 9-10
      // but are not command cards, so they must not be flagged.
      const diags = analyzeFlukaDocument('BLACK    5 +blkbody -target\nCharged pion fluence around a target');
      assert.strictEqual(onLine(diags, 0, FLUKA_RULE.BLANK_SEPARATOR).length, 0);
      assert.strictEqual(onLine(diags, 1, FLUKA_RULE.BLANK_SEPARATOR).length, 0);
    }
  },
  {
    name: 'does not apply the blank-separator rule to comment lines',
    run: () => {
      const diags = analyzeFlukaDocument('* a comment whose columns 9-10 are letters');
      assert.strictEqual(onLine(diags, 0, FLUKA_RULE.BLANK_SEPARATOR).length, 0);
    }
  },
  {
    name: 'does not apply the columns 9-10 rule to free-format input',
    run: () => {
      // In free format a blank separates the card name from WHAT(1), so a value
      // legally lands in columns 9-10. Fixed format: a layout error. GLOBAL with
      // WHAT(4) = 2 (columns 41-50) selects free format for the whole input.
      const packed = 'DEFAULTS PRECISIO';
      assert.strictEqual(onLine(analyzeFlukaDocument(packed), 0, FLUKA_RULE.BLANK_SEPARATOR).length, 1);

      const globalFree = 'GLOBAL'.padEnd(40, ' ') + '2.0'.padStart(10, ' ');
      const free = analyzeFlukaDocument(`${globalFree}\n${packed}`);
      assert.strictEqual(onLine(free, 1, FLUKA_RULE.BLANK_SEPARATOR).length, 0, 'free-format line was flagged');
    }
  },
  {
    name: 'a FREE card suppresses the columns 9-10 rule until a FIXED card',
    run: () => {
      const diags = analyzeFlukaDocument(['FREE', 'DEFAULTS PRECISIO', 'FIXED', 'DEFAULTS PRECISIO'].join('\n'));
      assert.strictEqual(onLine(diags, 1, FLUKA_RULE.BLANK_SEPARATOR).length, 0, 'free-format line flagged');
      assert.strictEqual(onLine(diags, 3, FLUKA_RULE.BLANK_SEPARATOR).length, 1, 'post-FIXED line not checked');
    }
  },
  {
    name: 'treats CRLF terminators without false line-length warnings',
    run: () => {
      const diags = analyzeFlukaDocument('X'.repeat(80) + '\r\nSTOP');
      assert.strictEqual(onLine(diags, 0, FLUKA_RULE.LINE_LENGTH).length, 0);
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
  console.error(`\n${failures} of ${CASES.length} diagnostics tests failed.`);
  process.exit(1);
}
// eslint-disable-next-line no-console -- test harness output
console.log(`\nOK: ${CASES.length} diagnostics tests passed.`);
