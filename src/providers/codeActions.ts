import * as vscode from 'vscode';
import { loadConstraints } from './constraintsResource';
import { CARD_KEYWORDS, FLUKA_COLUMNS, FLUKA_RULE } from './flukaAnalysis';
import { nearestMatches } from './editDistance';
import {
  CardConstraint,
  CONSTRAINT_RULE,
  effectiveFieldAt,
  FieldConstraint,
  indexConstraints,
  parseFlukaNumber
} from './flukaConstraints';
import { fieldBoxAtColumn, nearestNumbers, padFieldValue, roundedInt, withoutLeadingSign } from './quickFixHelpers';

/** The VS Code language id contributed for FLUKA input files. */
const FLUKA_LANGUAGE_ID = 'fluka';

/** A FLUKA tab stop, in columns, used when expanding a tab to spaces. */
const TAB_WIDTH = 8;

/**
 * Builds a single quick-fix code action that applies one text edit.
 *
 * @param title - The action label shown in the lightbulb menu.
 * @param edit - A callback that mutates the supplied {@link vscode.WorkspaceEdit}.
 * @param diagnostic - The diagnostic this action resolves.
 * @param preferred - Whether this is the preferred (default) fix.
 * @returns The configured code action.
 */
function makeFix(
  title: string,
  edit: (workspaceEdit: vscode.WorkspaceEdit) => void,
  diagnostic: vscode.Diagnostic,
  preferred = false
): vscode.CodeAction {
  const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
  action.diagnostics = [diagnostic];
  action.isPreferred = preferred;
  action.edit = new vscode.WorkspaceEdit();
  edit(action.edit);
  return action;
}

/**
 * Provides quick fixes for the FLUKA diagnostics raised by the diagnostics
 * provider: card-name typos, invalid SDUM options, missing paired cards, the
 * columns 9-10 separator, over-long lines and tab characters.
 */
class FlukaCodeActionProvider implements vscode.CodeActionProvider {
  public static readonly providedKinds = [vscode.CodeActionKind.QuickFix];

  /**
   * @param constraints - The card constraint index, for re-deriving SDUM option
   *   lists and card pairings from a diagnostic's location.
   */
  public constructor(private readonly constraints: Map<string, CardConstraint>) {}

  /**
   * Returns the quick fixes applicable to the FLUKA diagnostics in `context`.
   *
   * @param document - The document being edited.
   * @param _range - The range the lightbulb was requested for (unused; we key off diagnostics).
   * @param context - Carries the diagnostics overlapping the range.
   * @returns The applicable code actions.
   */
  public provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext
  ): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    for (const diagnostic of context.diagnostics) {
      if (diagnostic.source !== 'fluka') {
        continue;
      }
      actions.push(...this.fixesFor(document, diagnostic));
    }
    return actions;
  }

  /**
   * Builds the quick fixes for a single FLUKA diagnostic, dispatching on its code.
   *
   * @param document - The document being edited.
   * @param diagnostic - The diagnostic to resolve.
   * @returns Zero or more code actions.
   */
  private fixesFor(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    switch (diagnostic.code) {
      case CONSTRAINT_RULE.UNKNOWN_CARD:
        return this.suggestionFixes(document, diagnostic, CARD_KEYWORDS, 'card');
      case CONSTRAINT_RULE.ENUM:
        return this.enumFixes(document, diagnostic);
      case CONSTRAINT_RULE.SIGN:
        return this.signFix(document, diagnostic);
      case CONSTRAINT_RULE.INTEGER:
        return this.integerFix(document, diagnostic);
      case CONSTRAINT_RULE.RANGE:
        return this.rangeFix(document, diagnostic);
      case CONSTRAINT_RULE.NOT_AVAILABLE:
        return this.notAvailableFixes(document, diagnostic);
      case CONSTRAINT_RULE.IGNORED_FIELD:
        // Blank the value with equal-length spaces — deleting it would slide the
        // trailing fields/SDUM out of their fixed columns.
        return [
          makeFix(
            'Clear this unused field',
            (e) =>
              e.replace(
                document.uri,
                diagnostic.range,
                ' '.repeat(diagnostic.range.end.character - diagnostic.range.start.character)
              ),
            diagnostic,
            true
          )
        ];
      case CONSTRAINT_RULE.SINGLETON:
        return [
          makeFix(
            'Remove this duplicate card',
            (e) => e.delete(document.uri, document.lineAt(diagnostic.range.start.line).rangeIncludingLineBreak),
            diagnostic,
            true
          )
        ];
      case CONSTRAINT_RULE.PAIR:
        return this.pairFix(document, diagnostic);
      case FLUKA_RULE.BLANK_SEPARATOR:
        return [
          makeFix('Clear columns 9-10 (WHAT separator)', (e) => e.replace(document.uri, diagnostic.range, '  '), diagnostic, true)
        ];
      case FLUKA_RULE.LINE_LENGTH:
        return [
          makeFix(`Truncate to ${FLUKA_COLUMNS.MAX_LENGTH} columns`, (e) => e.delete(document.uri, diagnostic.range), diagnostic, true)
        ];
      case FLUKA_RULE.TAB:
        return this.tabFix(document, diagnostic);
      default:
        return [];
    }
  }

  /**
   * Resolves the *effective* field constraint a diagnostic points at: the card's
   * base field for that column merged with any mode variant active on the line.
   * Using the same mode-aware view as the validator means a short card spelling
   * (e.g. BEAMPOS) resolves to its canonical rules, and a variant that supplies
   * `allowed`/`allowedNumbers`/`min`/`max` automatically yields a replacement fix.
   */
  private fieldFor(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): FieldConstraint | undefined {
    const lineText = document.lineAt(diagnostic.range.start.line).text;
    return effectiveFieldAt(lineText, diagnostic.range.start.character, this.constraints)?.field;
  }

  /**
   * Builds a width-preserving replacement that rewrites the *entire* fixed-column
   * field the diagnostic points at, padded so the value fills it — so a
   * length-changing edit never slides downstream WHAT/SDUM fields out of their
   * columns. Returns `undefined` (fix declined) if the value is wider than the field.
   *
   * @param justify - `'right'` for numeric values (E10.0 convention), `'left'` for names.
   */
  private fieldReplaceFix(
    document: vscode.TextDocument,
    diagnostic: vscode.Diagnostic,
    value: string,
    justify: 'left' | 'right',
    title: string,
    preferred: boolean
  ): vscode.CodeAction | undefined {
    const box = fieldBoxAtColumn(diagnostic.range.start.character);
    const padded = padFieldValue(value, box.width, justify);
    if (padded === undefined) {
      return undefined;
    }
    const line = diagnostic.range.start.line;
    const lineLength = document.lineAt(line).text.length;
    const end = Math.min(box.start + box.width, Math.max(lineLength, box.start));
    const range = new vscode.Range(line, box.start, line, end);
    return makeFix(title, (e) => e.replace(document.uri, range, padded), diagnostic, preferred);
  }

  /**
   * Offers replacements for an invalid option: nearest valid numeric codes when
   * the field is a numeric-code set, otherwise the nearest enumerated keywords.
   */
  private enumFixes(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const current = document.getText(diagnostic.range).trim();
    const field = this.fieldFor(document, diagnostic);
    const value = parseFlukaNumber(current);
    if (value !== undefined && field?.allowedNumbers && field.allowedNumbers.length > 0) {
      return nearestNumbers(value, field.allowedNumbers, 3)
        .map((code, index) =>
          this.fieldReplaceFix(document, diagnostic, String(code), 'right', `Change code to ${code}`, index === 0)
        )
        .filter((action): action is vscode.CodeAction => action !== undefined);
    }
    return this.suggestionFixes(document, diagnostic, field?.allowed ?? [], 'option');
  }

  /**
   * Offers to drop a leading minus so a value satisfies a positivity rule (the
   * only sign restrictions the data declares). Skipped when the value is not a
   * negative number (e.g. a non-zero rule violated by 0 has no obvious fix).
   */
  private signFix(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const current = document.getText(diagnostic.range).trim();
    const value = parseFlukaNumber(current);
    if (value === undefined || value >= 0) {
      return [];
    }
    const fix = this.fieldReplaceFix(
      document,
      diagnostic,
      withoutLeadingSign(current),
      'right',
      'Make value positive (remove minus sign)',
      true
    );
    return fix ? [fix] : [];
  }

  /** Offers to round a non-integer value to the nearest integer. */
  private integerFix(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const value = parseFlukaNumber(document.getText(diagnostic.range).trim());
    if (value === undefined) {
      return [];
    }
    const rounded = roundedInt(value);
    const fix = this.fieldReplaceFix(document, diagnostic, rounded, 'right', `Round to ${rounded}`, true);
    return fix ? [fix] : [];
  }

  /** Offers to clamp an out-of-range value to the violated bound. */
  private rangeFix(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const value = parseFlukaNumber(document.getText(diagnostic.range).trim());
    const field = this.fieldFor(document, diagnostic);
    if (value === undefined || !field) {
      return [];
    }
    const hitMin = field.min !== undefined && value < field.min;
    const bound = hitMin ? field.min : field.max;
    if (bound === undefined) {
      return [];
    }
    const title = `Clamp to ${hitMin ? 'minimum' : 'maximum'} (${bound})`;
    const fix = this.fieldReplaceFix(document, diagnostic, String(bound), 'right', title, true);
    return fix ? [fix] : [];
  }

  /** Offers to remove or comment out a card that FLUKA does not implement. */
  private notAvailableFixes(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const line = diagnostic.range.start.line;
    const fullLine = document.lineAt(line).rangeIncludingLineBreak;
    const start = new vscode.Position(line, 0);
    return [
      makeFix('Remove this card', (e) => e.delete(document.uri, fullLine), diagnostic, true),
      makeFix('Comment out this card', (e) => e.insert(document.uri, start, '*'), diagnostic)
    ];
  }

  /**
   * Offers "did you mean …" replacement fixes for a typo, choosing the nearest
   * valid values to the current token.
   */
  private suggestionFixes(
    document: vscode.TextDocument,
    diagnostic: vscode.Diagnostic,
    candidates: Iterable<string>,
    noun: string
  ): vscode.CodeAction[] {
    const current = document.getText(diagnostic.range).trim();
    const suggestions = nearestMatches(current, candidates, { maxDistance: 100, maxResults: 3 });

    // Rewriting the whole field is only safe when the columns after the token are
    // blank. In free-format input a card name may be followed on the same columns
    // by real WHAT data (`BEM -3.5 2.0`), and padding would overwrite it — there,
    // replace just the token and let the (column-free) line grow.
    const lineText = document.lineAt(diagnostic.range.start.line).text;
    const box = fieldBoxAtColumn(diagnostic.range.start.character);
    const packed = /\S/.test(lineText.slice(diagnostic.range.end.character, box.start + box.width));

    return suggestions
      .map((suggestion, index) => {
        const title = `Change ${noun} to "${suggestion}"`;
        return packed
          ? makeFix(title, (e) => e.replace(document.uri, diagnostic.range, suggestion), diagnostic, index === 0)
          : this.fieldReplaceFix(document, diagnostic, suggestion, 'left', title, index === 0);
      })
      .filter((action): action is vscode.CodeAction => action !== undefined);
  }

  /**
   * Offers to insert the missing paired card (e.g. add GEOEND for GEOBEGIN, or a
   * MATERIAL for a COMPOUND), using the document's own line ending. A GEOEND must
   * terminate the geometry block rather than the file, so it is placed just before
   * the first command card that follows GEOBEGIN; everything else goes at the end.
   */
  private pairFix(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const line = diagnostic.range.start.line;
    const card = document.lineAt(line).text.slice(0, FLUKA_COLUMNS.CARD_END).trim().toUpperCase();
    const pair = this.constraints.get(card)?.pairsWith;
    if (!pair) {
      return [];
    }
    const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    const anchor = pair === 'GEOEND' ? this.geometryEnd(document, line) : undefined;
    const text = anchor ? `${pair}${eol}` : `${eol}${pair}`;
    const position = anchor ?? document.lineAt(document.lineCount - 1).range.end;
    return [makeFix(`Add a ${pair} card`, (e) => e.insert(document.uri, position, text), diagnostic, true)];
  }

  /**
   * Finds where a missing GEOEND belongs: the start of the first command-card line
   * after `geobeginLine`. Body, region and LATTICE/VOXELS lines are part of the
   * geometry, so they are skipped. Returns `undefined` when the geometry runs to
   * the end of the document, in which case the caller appends instead.
   */
  private geometryEnd(document: vscode.TextDocument, geobeginLine: number): vscode.Position | undefined {
    for (let i = geobeginLine + 1; i < document.lineCount; i++) {
      const text = document.lineAt(i).text;
      if (text.startsWith('*')) {
        continue;
      }
      const token = text.slice(0, FLUKA_COLUMNS.CARD_END).trim().toUpperCase();
      if (token !== '' && token !== 'LATTICE' && token !== 'VOXELS' && CARD_KEYWORDS.has(token)) {
        return new vscode.Position(i, 0);
      }
    }
    return undefined;
  }

  /**
   * Offers to replace a tab with the spaces that reach the next FLUKA tab stop.
   * Earlier tabs on the line are expanded first, so the stop is computed from the
   * tab's *visual* column rather than its character index.
   */
  private tabFix(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const lineText = document.lineAt(diagnostic.range.start.line).text;
    const column = diagnostic.range.start.character;
    let visual = 0;
    for (let i = 0; i < column; i++) {
      visual = lineText[i] === '\t' ? visual + (TAB_WIDTH - (visual % TAB_WIDTH)) : visual + 1;
    }
    const spaces = TAB_WIDTH - (visual % TAB_WIDTH);
    return [
      makeFix('Replace tab with spaces', (e) => e.replace(document.uri, diagnostic.range, ' '.repeat(spaces)), diagnostic, true)
    ];
  }
}

/**
 * Registers the FLUKA quick-fix provider. The card constraints are loaded once
 * for SDUM option and pairing suggestions; if unavailable, those fixes are
 * simply not offered while the column/tab fixes keep working.
 *
 * @param context - The extension context owning the registered disposable.
 * @param outputChannel - Channel for surfacing load failures.
 */
export function registerCodeActions(context: vscode.ExtensionContext, outputChannel: vscode.OutputChannel): void {
  let constraints: Map<string, CardConstraint>;
  try {
    constraints = indexConstraints(loadConstraints(context.extensionPath));
  } catch (err) {
    outputChannel.appendLine(`FLUKA: could not load card constraints for quick fixes: ${(err as Error).message}`);
    constraints = new Map();
  }

  context.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(FLUKA_LANGUAGE_ID, new FlukaCodeActionProvider(constraints), {
      providedCodeActionKinds: FlukaCodeActionProvider.providedKinds
    })
  );
}
