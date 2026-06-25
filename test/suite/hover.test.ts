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
  },
  {
    name: 'extracts BEAM parameters in canonical order with defaults',
    run: () => {
      const beam = lookupCardDoc(index, 'BEAM');
      assert.ok(beam);
      assert.deepStrictEqual(
        beam.fields.map((f) => f.id),
        ['WHAT(1)', 'WHAT(2)', 'WHAT(3)', 'WHAT(4)', 'WHAT(5)', 'WHAT(6)', 'SDUM']
      );
      const what1 = beam.fields[0];
      assert.match(what1.summary, /momentum/i, 'WHAT(1) summary lost its meaning');
      assert.match(what1.default ?? '', /200/, 'WHAT(1) default not captured');
      const sdum = beam.fields[6];
      assert.strictEqual(sdum.default, 'PROTON');
    }
  },
  {
    name: 'builds a usage template listing each parameter id',
    run: () => {
      const beam = lookupCardDoc(index, 'BEAM');
      assert.ok(beam);
      assert.strictEqual(
        beam.template,
        'BEAM WHAT(1) WHAT(2) WHAT(3) WHAT(4) WHAT(5) WHAT(6) SDUM'
      );
    }
  },
  {
    name: 'parses the See also list into related mnemonics',
    run: () => {
      const beam = lookupCardDoc(index, 'BEAM');
      assert.ok(beam);
      assert.deepStrictEqual(beam.seeAlso, ['BEAMAXES', 'BEAMPOSit', 'SOURCE', 'SPECSOUR']);
    }
  },
  {
    name: 'cards without parameters expose a bare template and no fields',
    run: () => {
      const geoend = lookupCardDoc(index, 'GEOEND');
      assert.ok(geoend);
      assert.strictEqual(geoend.fields.length, 0);
      assert.strictEqual(geoend.template, 'GEOEND');
    }
  },
  {
    name: 'every metadata field is well-formed and markup-free',
    run: () => {
      for (const doc of docs) {
        assert.ok(doc.template.startsWith(doc.displayName), `${doc.name} template does not lead with its name`);
        let lastRank = 0;
        for (const field of doc.fields) {
          assert.match(field.id, /^(WHAT\(\d\)|SDUM)$/, `${doc.name} has a malformed field id ${field.id}`);
          assert.ok(!field.summary.includes('**'), `${doc.name} ${field.id} leaked bold markup`);
          const rank = field.id === 'SDUM' ? 7 : Number(field.id.slice(5, 6));
          assert.ok(rank >= lastRank, `${doc.name} fields are out of order at ${field.id}`);
          lastRank = rank;
        }
      }
    }
  },
  {
    name: 'compacts every summary to a preview-friendly length',
    run: () => {
      for (const doc of docs) {
        for (const field of doc.fields) {
          // <= hard cap plus the single ellipsis character a truncation may add.
          assert.ok(
            field.summary.length <= 211,
            `${doc.name} ${field.id} summary is too long (${field.summary.length})`
          );
          assert.ok(
            !/\bDefault…?$/i.test(field.summary),
            `${doc.name} ${field.id} summary trails off on a Default label`
          );
        }
      }
    }
  },
  {
    name: 'does not split decimals or > 0.0 notation when compacting',
    run: () => {
      const beam = lookupCardDoc(index, 'BEAM');
      assert.ok(beam);
      const what2 = beam.fields[1];
      // A naive `.`-splitter would mangle "0.0" / "2.355" into stray fragments.
      assert.ok(what2.summary.startsWith('> 0.0:'), `WHAT(2) lost its leading notation: ${what2.summary}`);
      assert.match(what2.summary, /momentum spread/i);
    }
  },
  {
    name: 'captures a default value that wraps across lines',
    run: () => {
      const material = lookupCardDoc(index, 'MATERIAL');
      assert.ok(material);
      const what6 = material.fields[5];
      assert.match(what6.default ?? '', /natural isotopic composition/, 'multi-line default was truncated early');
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
