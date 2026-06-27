/**
 * Unit tests for the pure completion helpers (`flukaTemplates`): the
 * card-name-field predicate and the fixed-column snippet builder. These run in
 * plain Node (no VS Code). Run via `npm run test:completion`. (CLAUDE.md: every
 * provider has its own test file.)
 */
import * as assert from 'assert';
import {
  buildAlignedSnippet,
  CARD_TEMPLATES,
  followsTitleCard,
  isCardNameField,
  isInsideGeometryBlock
} from '../../src/providers/flukaTemplates';

/**
 * Strips TextMate snippet syntax to the visible text the editor would show, so
 * column positions can be asserted. `${n:default}` -> `default`, `${n}` -> ``.
 */
function visibleText(snippet: string): string {
  return snippet
    .replace(/\$\{\d+:([^}]*)\}/g, '$1')
    .replace(/\$\{\d+\}/g, '')
    .replace(/\$0/g, '');
}

/** A named test case, run sequentially with a shared pass/fail tally. */
interface Case {
  readonly name: string;
  readonly run: () => void;
}

const CASES: readonly Case[] = [
  {
    name: 'isCardNameField accepts an empty or partial keyword at column 1',
    run: () => {
      assert.strictEqual(isCardNameField(''), true);
      assert.strictEqual(isCardNameField('BE'), true);
      assert.strictEqual(isCardNameField('EMF-'), true);
    }
  },
  {
    name: 'isCardNameField rejects positions past the card-name field',
    run: () => {
      assert.strictEqual(isCardNameField('BEAM '), false);
      assert.strictEqual(isCardNameField('BEAM      -50.0'), false);
      assert.strictEqual(isCardNameField('    SPH'), false);
    }
  },
  {
    name: 'aligns WHAT(1) at column 11 and SDUM at column 71',
    run: () => {
      const vis = visibleText(buildAlignedSnippet('BEAM', ['-50.0'], 'PROTON'));
      assert.ok(vis.startsWith('BEAM'), 'card name not in column 1');
      assert.strictEqual(vis.slice(8, 10), '  ', 'columns 9-10 must be blank');
      assert.strictEqual(vis.slice(10, 15), '-50.0', 'WHAT(1) not at column 11');
      assert.strictEqual(vis.indexOf('PROTON'), 70, 'SDUM not at column 71');
    }
  },
  {
    name: 'aligns successive WHAT fields every 10 columns',
    run: () => {
      const vis = visibleText(buildAlignedSnippet('ASSIGNMA', ['MATERIAL', 'REGION']));
      assert.strictEqual(vis.indexOf('MATERIAL'), 10);
      assert.strictEqual(vis.indexOf('REGION'), 20);
    }
  },
  {
    name: 'places SDUM at column 71 even after three WHAT fields',
    run: () => {
      const vis = visibleText(buildAlignedSnippet('MATERIAL', ['Z', 'Amass', 'density'], 'MATNAME'));
      assert.strictEqual(vis.indexOf('Z'), 10);
      assert.strictEqual(vis.indexOf('Amass'), 20);
      assert.strictEqual(vis.indexOf('density'), 30);
      assert.strictEqual(vis.indexOf('MATNAME'), 70);
    }
  },
  {
    name: 'isInsideGeometryBlock tracks GEOBEGIN/GEOEND nesting',
    run: () => {
      assert.strictEqual(isInsideGeometryBlock(['TITLE', 'BEAM']), false);
      assert.strictEqual(isInsideGeometryBlock(['GEOBEGIN  COMBNAME', '    0    0']), true);
      assert.strictEqual(isInsideGeometryBlock(['GEOBEGIN  COMBNAME', 'GEOEND', 'ASSIGNMA']), false);
    }
  },
  {
    name: 'followsTitleCard detects the free-text line after TITLE',
    run: () => {
      assert.strictEqual(followsTitleCard('TITLE'), true);
      assert.strictEqual(followsTitleCard('BEAM      -50.0'), false);
      assert.strictEqual(followsTitleCard(undefined), false);
    }
  },
  {
    name: 'provides templates for the common beginner commands',
    run: () => {
      for (const name of ['TITLE', 'BEAM', 'BEAMPOSI', 'DEFAULTS', 'ASSIGNMA', 'GEOBEGIN', 'GEOEND', 'START', 'STOP']) {
        assert.ok(CARD_TEMPLATES.has(name), `missing template for ${name}`);
      }
    }
  },
  {
    name: 'BEAM template exposes editable tab stops with defaults',
    run: () => {
      const beam = CARD_TEMPLATES.get('BEAM');
      assert.ok(beam);
      assert.match(beam, /\$\{1:-50\.0\}/);
      assert.match(beam, /\$\{2:PROTON\}/);
      assert.match(beam, /\$0$/);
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
  console.error(`\n${failures} of ${CASES.length} completion tests failed.`);
  process.exit(1);
}
// eslint-disable-next-line no-console -- test harness output
console.log(`\nOK: ${CASES.length} completion tests passed.`);
