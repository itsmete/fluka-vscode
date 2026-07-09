/**
 * Integration tests for the VS Code-facing providers, driven through an in-memory
 * `vscode` stub (see `vscodeStub.ts`). These are the only tests that exercise the
 * quick-fix and value-completion providers themselves: they build the real
 * diagnostics, ask the real provider for its actions/items, **apply the resulting
 * edits**, and assert the produced text still honours FLUKA's fixed columns.
 *
 * Run via `npm run test:providers`.
 */
import * as assert from 'assert';
import * as path from 'path';
import { FLUKA_CONSTRAINTS } from '../../src/data/flukaConstraintData';
import { analyzeFlukaDocument, FlukaDiagnostic, FLUKA_COLUMNS, FLUKA_RULE } from '../../src/providers/flukaAnalysis';
import { CONSTRAINT_RULE, indexConstraints, validateFlukaConstraints } from '../../src/providers/flukaConstraints';
import {
  applyEdits,
  CodeAction,
  CompletionItem,
  createVsCodeStub,
  Diagnostic,
  DiagnosticSeverity,
  EditOperation,
  FakeDocument,
  installVsCodeStub,
  Position,
  Range
} from './vscodeStub';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const constraints = indexConstraints(FLUKA_CONSTRAINTS);

// The stub must be installed before any provider module is loaded.
const stub = createVsCodeStub();
installVsCodeStub(stub);

/** The subset of a `CodeActionProvider` the tests drive. */
interface CodeActionProviderLike {
  provideCodeActions(document: unknown, range: unknown, context: { diagnostics: Diagnostic[] }): CodeAction[];
}
/** The subset of a `CompletionItemProvider` the tests drive. */
interface CompletionProviderLike {
  provideCompletionItems(document: unknown, position: Position): CompletionItem[] | undefined;
}
/** The subset of a `HoverProvider` the tests drive. */
interface HoverProviderLike {
  provideHover(document: unknown, position: Position): unknown;
}
/** The registration functions the extension exposes. */
type Register = (context: { subscriptions: unknown[]; extensionPath: string }, channel: unknown) => unknown;

const context = { subscriptions: [] as unknown[], extensionPath: PROJECT_ROOT };
const channel = { appendLine: (): void => undefined };

/* eslint-disable @typescript-eslint/no-var-requires -- providers must load after the stub is installed */
(require('../../src/providers/codeActions') as { registerCodeActions: Register }).registerCodeActions(context, channel);
(require('../../src/providers/completion') as { registerCompletion: Register }).registerCompletion(context, channel);
(require('../../src/providers/valueCompletion') as { registerValueCompletion: Register }).registerValueCompletion(
  context,
  channel
);
(require('../../src/providers/hover') as { registerHover: Register }).registerHover(context, channel);
/* eslint-enable @typescript-eslint/no-var-requires */

const codeActionProvider = stub.registered.codeActions as CodeActionProviderLike;
const cardCompletion = stub.registered.completion[0] as CompletionProviderLike;
const valueCompletion = stub.registered.completion[1] as CompletionProviderLike;
const hoverProvider = stub.registered.hover as HoverProviderLike;

/** Pads a card so a WHAT/SDUM value lands in its fixed column. */
function card(name: string, whats: readonly string[] = [], sdum = ''): string {
  let line = name.padEnd(10, ' ');
  for (const what of whats) {
    line += what.padEnd(10, ' ');
  }
  return sdum === '' ? line.trimEnd() : line.padEnd(70, ' ') + sdum;
}

/** Converts a pure diagnostic into the editor-facing shape the providers consume. */
function toVs(diagnostic: FlukaDiagnostic): Diagnostic {
  const result = new Diagnostic(
    new Range(diagnostic.line, diagnostic.startCol, diagnostic.line, diagnostic.endCol),
    diagnostic.message,
    DiagnosticSeverity.Warning
  );
  result.source = 'fluka';
  result.code = diagnostic.code;
  return result;
}

/** Runs the real engine over `text` and returns the diagnostic carrying `code`. */
function diagnosticFor(text: string, code: string): FlukaDiagnostic {
  const found = validateFlukaConstraints(text, constraints).find((d) => d.code === code);
  assert.ok(found, `expected a ${code} diagnostic in:\n${text}`);
  return found;
}

/** Asks the provider for the preferred quick fix resolving `diagnostic`. */
function preferredFix(document: FakeDocument, diagnostic: Diagnostic): CodeAction {
  const actions = codeActionProvider.provideCodeActions(document, diagnostic.range, { diagnostics: [diagnostic] });
  assert.ok(actions.length > 0, `no quick fix offered for ${diagnostic.code}`);
  const preferred = actions.find((action) => action.isPreferred) ?? actions[0];
  assert.ok(preferred.edit, 'quick fix carries no edit');
  return preferred;
}

/** Applies a quick fix and returns the resulting document text. */
function applyFix(document: FakeDocument, action: CodeAction): string {
  return applyEdits(document, action.edit?.operations ?? []);
}

/** Applies a completion item (its range replacement plus any additional edits). */
function applyCompletion(document: FakeDocument, item: CompletionItem): string {
  assert.ok(item.range, 'completion item has no range');
  const operations: EditOperation[] = [{ kind: 'replace', range: item.range, text: String(item.insertText) }];
  for (const edit of item.additionalTextEdits ?? []) {
    operations.push(edit.operation);
  }
  return applyEdits(document, operations);
}

/** The 0-indexed column the SDUM token starts at, or -1 when the line has none. */
function sdumColumn(line: string): number {
  const sdum = line.slice(FLUKA_COLUMNS.SDUM_START, FLUKA_COLUMNS.MAX_LENGTH);
  return sdum.trim() === '' ? -1 : FLUKA_COLUMNS.SDUM_START + (sdum.length - sdum.trimStart().length);
}

/** A named test case, run sequentially with a shared pass/fail tally. */
interface Case {
  readonly name: string;
  readonly run: () => void;
}

const CASES: readonly Case[] = [
  {
    name: 'numeric enum fix rewrites the field without moving SDUM',
    run: () => {
      // 25 is outside the valid binning-code set (0-19), so WHAT(1) is flagged.
      const text = card('USRBIN', ['25.0', 'ENERGY', '21.0'], 'eDep');
      const document = new FakeDocument(text);
      const action = preferredFix(document, toVs(diagnosticFor(text, CONSTRAINT_RULE.ENUM)));
      const fixed = applyFix(document, action);

      assert.strictEqual(fixed.length, text.length, 'line length changed');
      assert.strictEqual(sdumColumn(fixed), sdumColumn(text), 'SDUM moved out of column 71');
      assert.ok(!validateFlukaConstraints(fixed, constraints).some((d) => d.code === CONSTRAINT_RULE.ENUM));
    }
  },
  {
    name: 'card-name typo fix keeps the columns 9-10 separator blank',
    run: () => {
      const text = card('MATERAIL', ['13.0', '', '2.70'], 'ALUMINUM');
      const document = new FakeDocument(text);
      const action = preferredFix(document, toVs(diagnosticFor(text, CONSTRAINT_RULE.UNKNOWN_CARD)));
      const fixed = applyFix(document, action);

      assert.ok(fixed.startsWith('MATERIAL'), `expected the typo corrected, got: ${fixed.slice(0, 12)}`);
      assert.strictEqual(fixed.length, text.length, 'line length changed');
      assert.strictEqual(fixed.slice(FLUKA_COLUMNS.CARD_END, FLUKA_COLUMNS.WHAT1_START), '  ', 'separator not blank');
      assert.strictEqual(sdumColumn(fixed), sdumColumn(text), 'SDUM moved');
      assert.deepStrictEqual(validateFlukaConstraints(fixed, constraints), []);
    }
  },
  {
    name: 'card-name fix does not overwrite packed data in free-format input',
    run: () => {
      // Free format: WHAT(1) sits inside the card-name columns, so padding the
      // field to 8 columns would destroy it. Replace only the token.
      const text = 'BEM -3.5 2.0';
      const document = new FakeDocument(text);
      const action = preferredFix(document, toVs(diagnosticFor(text, CONSTRAINT_RULE.UNKNOWN_CARD)));
      assert.strictEqual(applyFix(document, action), 'BEAM -3.5 2.0', 'free-format WHAT data was clobbered');
    }
  },
  {
    name: 'a shorter replacement still fills its field (sign fix)',
    run: () => {
      // MGNFIELD with a blank SDUM: WHAT(1) must not be negative.
      const text = card('MGNFIELD', ['-30.0', '0.05', '0.1', '0.0', '0.0', '2.0']);
      const document = new FakeDocument(text);
      const action = preferredFix(document, toVs(diagnosticFor(text, CONSTRAINT_RULE.SIGN)));
      const fixed = applyFix(document, action);

      assert.strictEqual(fixed.length, text.length, 'line length changed');
      // WHAT(2) must still begin at column 21 (0-indexed 20).
      assert.strictEqual(fixed.slice(20, 30).trim(), '0.05', 'WHAT(2) shifted');
      assert.ok(!validateFlukaConstraints(fixed, constraints).some((d) => d.code === CONSTRAINT_RULE.SIGN));
    }
  },
  {
    name: 'clearing an unused field blanks it without shifting anything',
    run: () => {
      // SPHE-VOL reads WHAT(1-2); a value in WHAT(3) is silently ignored.
      const text = card('BEAMPOS', ['0.0', '0.0', '7.0'], 'SPHE-VOL');
      const document = new FakeDocument(text);
      const action = preferredFix(document, toVs(diagnosticFor(text, CONSTRAINT_RULE.IGNORED_FIELD)));
      const fixed = applyFix(document, action);

      assert.strictEqual(fixed.length, text.length, 'clearing changed the line length');
      assert.strictEqual(fixed.slice(30, 40).trim(), '', 'WHAT(3) not cleared');
      assert.strictEqual(sdumColumn(fixed), sdumColumn(text), 'SDUM moved');
      assert.ok(!validateFlukaConstraints(fixed, constraints).some((d) => d.code === CONSTRAINT_RULE.IGNORED_FIELD));
    }
  },
  {
    name: 'duplicate singleton fix removes exactly the offending line',
    run: () => {
      const text = [card('DEFAULTS', [], 'PRECISIO'), card('DEFAULTS', [], 'EM-CASCA'), card('STOP')].join('\n');
      const document = new FakeDocument(text);
      const action = preferredFix(document, toVs(diagnosticFor(text, CONSTRAINT_RULE.SINGLETON)));
      const fixed = applyFix(document, action);

      const lines = fixed.split('\n');
      assert.strictEqual(lines.length, 2, `expected the duplicate line removed, got:\n${fixed}`);
      assert.ok(lines[0].includes('PRECISIO'), 'the wrong DEFAULTS was removed');
      assert.ok(!validateFlukaConstraints(fixed, constraints).some((d) => d.code === CONSTRAINT_RULE.SINGLETON));
    }
  },
  {
    name: 'missing GEOEND is inserted at the end of the geometry, not the file',
    run: () => {
      const text = [
        card('GEOBEGIN', [], 'COMBNAME'),
        '    0    0',
        '    SPH ball       0.0 0.0 0.0 10.0',
        'END',
        'REG1         5 +ball',
        'END',
        card('ASSIGNMA', ['VACUUM', 'REG1']),
        card('STOP')
      ].join('\n');
      const document = new FakeDocument(text);
      const action = preferredFix(document, toVs(diagnosticFor(text, CONSTRAINT_RULE.PAIR)));
      const fixed = applyFix(document, action).split('\n');

      assert.strictEqual(fixed[6], 'GEOEND', `GEOEND not placed after the geometry:\n${fixed.join('\n')}`);
      assert.ok(fixed[7].startsWith('ASSIGNMA'), 'GEOEND did not land before the next command card');
      assert.ok(!validateFlukaConstraints(fixed.join('\n'), constraints).some((d) => d.code === CONSTRAINT_RULE.PAIR));
    }
  },
  {
    name: 'tab fix pads to the next stop from the visual column',
    run: () => {
      // Two tabs: the first expands to column 8, "BEAM" reaches 12, so the second
      // tab needs 4 spaces to reach the next stop at 16 — not 8 - (5 % 8) = 3.
      const text = '\tBEAM\t';
      const document = new FakeDocument(text);
      const tabs = analyzeFlukaDocument(text).filter((d) => d.code === FLUKA_RULE.TAB);
      assert.strictEqual(tabs.length, 2);
      const action = preferredFix(document, toVs(tabs[1]));
      const fixed = applyFix(document, action);
      assert.strictEqual(fixed, '\tBEAM    ', `expected 4 spaces, got ${JSON.stringify(fixed)}`);
    }
  },
  {
    name: 'value completion inserts a longer name by absorbing field padding',
    run: () => {
      // Track-length USRBIN: WHAT(2) partially typed as "EN" in columns 21-22.
      const text = card('USRBIN', ['10.0', 'EN', '21.0'], 'eDep');
      const document = new FakeDocument(text);
      const items = valueCompletion.provideCompletionItems(document, new Position(0, 22));
      assert.ok(items && items.length > 0, 'no value completions offered');

      const doseEq = items.find((item) => item.label === 'DOSE-EQ');
      assert.ok(doseEq, 'DOSE-EQ not offered on a track-length USRBIN');
      assert.ok(!items.some((item) => item.label === 'FISSIONS'), 'point-wise-only quantity offered');

      const completed = applyCompletion(document, doseEq);
      assert.strictEqual(completed.length, text.length, 'insertion changed the line length');
      assert.strictEqual(completed.slice(20, 30).trim(), 'DOSE-EQ', 'value not placed in WHAT(2)');
      assert.strictEqual(sdumColumn(completed), sdumColumn(text), 'SDUM pushed out of column 71');
      assert.deepStrictEqual(validateFlukaConstraints(completed, constraints), []);
    }
  },
  {
    name: 'value completion offers particles on BEAM SDUM and materials on ASSIGNMA',
    run: () => {
      const beam = new FakeDocument(card('BEAM', ['-50.0'], 'PRO'));
      const beamItems = beam && valueCompletion.provideCompletionItems(beam, new Position(0, 73));
      assert.ok(beamItems?.some((item) => item.label === 'PROTON'), 'PROTON not offered on BEAM SDUM');
      assert.ok(!beamItems?.some((item) => item.label === 'DOSE-EQ'), 'scored quantity offered on a beam');

      const assign = new FakeDocument(card('ASSIGNMA', ['BER', 'TARGET']));
      const assignItems = valueCompletion.provideCompletionItems(assign, new Position(0, 13));
      assert.ok(assignItems?.some((item) => item.label === 'BERYLLIU'), 'material not offered on ASSIGNMA WHAT(1)');
      // WHAT(2) is a user-defined region: nothing to suggest there.
      assert.strictEqual(valueCompletion.provideCompletionItems(assign, new Position(0, 22)), undefined);
    }
  },
  {
    name: 'value completion stays out of the card name and of comments',
    run: () => {
      const document = new FakeDocument(card('BEAM', ['-50.0'], 'PROTON'));
      assert.strictEqual(valueCompletion.provideCompletionItems(document, new Position(0, 2)), undefined);
      const comment = new FakeDocument('* BEAM PROTON');
      assert.strictEqual(valueCompletion.provideCompletionItems(comment, new Position(0, 12)), undefined);
      const inline = new FakeDocument('BEAM      -50.0     ! PROTON');
      assert.strictEqual(valueCompletion.provideCompletionItems(inline, new Position(0, 25)), undefined);
    }
  },
  {
    name: 'card completion fires in column 1 but not inside a geometry block',
    run: () => {
      const document = new FakeDocument(['BEA', 'GEOBEGIN', 'RPP'].join('\n'));
      const top = cardCompletion.provideCompletionItems(document, new Position(0, 3));
      assert.ok(top && top.some((item) => item.label === 'BEAM'), 'BEAM not offered in the card-name field');
      // Line 2 sits inside an open GEOBEGIN block.
      assert.strictEqual(cardCompletion.provideCompletionItems(document, new Position(2, 3)), undefined);
    }
  },
  {
    name: 'hover renders card help on a card name only',
    run: () => {
      const document = new FakeDocument(card('BEAM', ['-50.0'], 'PROTON'));
      assert.ok(hoverProvider.provideHover(document, new Position(0, 2)), 'no hover on the card name');
      assert.strictEqual(hoverProvider.provideHover(document, new Position(0, 12)), undefined, 'hover on a WHAT value');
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
  console.error(`\n${failures} of ${CASES.length} provider tests failed.`);
  process.exit(1);
}
// eslint-disable-next-line no-console -- test harness output
console.log(`\nOK: ${CASES.length} provider tests passed.`);
