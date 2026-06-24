/**
 * Standalone TextMate grammar verification for the FLUKA grammar.
 *
 * This runs in plain Node (no VS Code / Electron) by driving the same
 * tokenizer VS Code uses — `vscode-textmate` over `vscode-oniguruma`. It loads
 * `syntaxes/fluka.tmLanguage.json`, tokenizes the fixture input and asserts
 * that representative tokens receive the expected scopes. Run via
 * `npm run test:grammar` (CLAUDE.md: grammar changes must be validated with a
 * test file).
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as oniguruma from 'vscode-oniguruma';
import * as vsctm from 'vscode-textmate';

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const GRAMMAR_PATH = path.join(PROJECT_ROOT, 'syntaxes', 'fluka.tmLanguage.json');
const FIXTURE_PATH = path.join(PROJECT_ROOT, 'test', 'fixtures', 'sample.inp');
const WASM_PATH = path.join(PROJECT_ROOT, 'node_modules', 'vscode-oniguruma', 'release', 'onig.wasm');

/** A single assertion: on the given line, a token containing `text` must carry `scope`. */
interface ScopeExpectation {
  readonly line: number;
  readonly text: string;
  readonly scope: string;
}

const EXPECTATIONS: readonly ScopeExpectation[] = [
  { line: 0, text: 'TITLE', scope: 'keyword.control.fluka' },
  { line: 2, text: '*...+', scope: 'comment.line.asterisk.fluka' },
  { line: 4, text: 'BEAM', scope: 'keyword.control.fluka' },
  { line: 4, text: '-50.0', scope: 'constant.numeric.fluka' },
  { line: 4, text: 'PROTON', scope: 'string.unquoted.sdum.fluka' },
  { line: 6, text: 'PRECISIO', scope: 'constant.language.fluka' },
  { line: 7, text: 'GEOBEGIN', scope: 'keyword.control.geometry.fluka' },
  { line: 10, text: 'SPH', scope: 'entity.name.type.body.fluka' },
  { line: 11, text: 'RPP', scope: 'entity.name.type.body.fluka' },
  { line: 12, text: 'XYP', scope: 'entity.name.type.body.fluka' },
  { line: 15, text: 'OR', scope: 'keyword.operator.geometry.fluka' },
  { line: 16, text: '|', scope: 'keyword.operator.geometry.fluka' },
  { line: 18, text: 'GEOEND', scope: 'keyword.control.geometry.fluka' },
  { line: 19, text: 'BLCKHOLE', scope: 'support.constant.material.fluka' },
  { line: 20, text: 'BERYLLIU', scope: 'support.constant.material.fluka' },
  { line: 21, text: 'MATERIAL', scope: 'keyword.control.fluka' }
];

/**
 * Builds the `vscode-textmate` registry backed by the Oniguruma WASM engine.
 *
 * @returns A registry that resolves only the bundled FLUKA grammar.
 */
async function createRegistry(): Promise<vsctm.Registry> {
  const wasmBin = fs.readFileSync(WASM_PATH).buffer;
  await oniguruma.loadWASM(wasmBin);
  const onigLib: vsctm.IOnigLib = {
    createOnigScanner: (sources) => new oniguruma.OnigScanner(sources),
    createOnigString: (str) => new oniguruma.OnigString(str)
  };
  return new vsctm.Registry({
    onigLib: Promise.resolve(onigLib),
    loadGrammar: async (scopeName) => {
      if (scopeName !== 'source.fluka') {
        return null;
      }
      const raw = fs.readFileSync(GRAMMAR_PATH, 'utf8');
      return vsctm.parseRawGrammar(raw, GRAMMAR_PATH);
    }
  });
}

/**
 * Tokenizes the fixture and verifies every scope expectation.
 *
 * @throws AssertionError if the grammar fails to load or a scope is missing.
 */
async function main(): Promise<void> {
  const registry = await createRegistry();
  const grammar = await registry.loadGrammar('source.fluka');
  assert.ok(grammar, 'FLUKA grammar failed to load (check the tmLanguage regexes for Oniguruma compatibility)');

  const lines = fs.readFileSync(FIXTURE_PATH, 'utf8').split(/\r?\n/);
  let ruleStack = vsctm.INITIAL;
  const tokensByLine: vsctm.IToken[][] = [];
  for (const line of lines) {
    const result = grammar.tokenizeLine(line, ruleStack);
    tokensByLine.push(result.tokens);
    ruleStack = result.ruleStack;
  }

  for (const exp of EXPECTATIONS) {
    const line = lines[exp.line];
    const col = line.indexOf(exp.text);
    assert.ok(col >= 0, `Fixture line ${exp.line} does not contain "${exp.text}"`);
    const token = tokensByLine[exp.line].find((t) => col >= t.startIndex && col < t.endIndex);
    assert.ok(token, `No token covers "${exp.text}" on line ${exp.line}`);
    assert.ok(
      token.scopes.includes(exp.scope),
      `Expected "${exp.text}" (line ${exp.line}) to have scope ${exp.scope}, got [${token.scopes.join(', ')}]`
    );
  }

  // eslint-disable-next-line no-console -- this is a test harness, not extension code
  console.log(`OK: ${EXPECTATIONS.length} grammar scope expectations passed.`);
}

main().catch((err) => {
  // eslint-disable-next-line no-console -- surface failure to the test runner
  console.error(err);
  process.exit(1);
});
