import * as vscode from 'vscode';
import { loadConstraints } from './constraintsResource';
import { CARD_KEYWORDS, FLUKA_COLUMNS, FLUKA_RULE } from './flukaAnalysis';
import { nearestMatches } from './editDistance';
import {
  CardConstraint,
  CONSTRAINT_RULE,
  FieldConstraint,
  fieldIdAtColumn,
  indexConstraints,
  parseFlukaNumber
} from './flukaConstraints';
import { nearestNumbers, roundedInt, withoutLeadingSign } from './quickFixHelpers';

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
        return [
          makeFix('Clear this field (it is ignored here)', (e) => e.delete(document.uri, diagnostic.range), diagnostic, true)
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
   * Resolves the base field constraint a diagnostic points at, from the card name
   * (columns 1-8) and the column of the diagnostic. Mode-dependent (`allowed`,
   * `allowedNumbers`, `min`/`max`) keys all live on base fields, so this is enough
   * to re-derive replacement options for a quick fix.
   */
  private fieldFor(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): FieldConstraint | undefined {
    const lineText = document.lineAt(diagnostic.range.start.line).text;
    const card = lineText.slice(0, FLUKA_COLUMNS.CARD_END).trim().toUpperCase();
    const fieldId = fieldIdAtColumn(diagnostic.range.start.character);
    return this.constraints.get(card)?.fields?.find((f) => f.id === fieldId);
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
      return nearestNumbers(value, field.allowedNumbers, 3).map((code, index) =>
        makeFix(
          `Change code to ${code}`,
          (e) => e.replace(document.uri, diagnostic.range, String(code)),
          diagnostic,
          index === 0
        )
      );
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
    return [
      makeFix(
        'Make value positive (remove minus sign)',
        (e) => e.replace(document.uri, diagnostic.range, withoutLeadingSign(current)),
        diagnostic,
        true
      )
    ];
  }

  /** Offers to round a non-integer value to the nearest integer. */
  private integerFix(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const value = parseFlukaNumber(document.getText(diagnostic.range).trim());
    if (value === undefined) {
      return [];
    }
    const rounded = roundedInt(value);
    return [
      makeFix(`Round to ${rounded}`, (e) => e.replace(document.uri, diagnostic.range, rounded), diagnostic, true)
    ];
  }

  /** Offers to clamp an out-of-range value to the violated bound. */
  private rangeFix(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const value = parseFlukaNumber(document.getText(diagnostic.range).trim());
    const field = this.fieldFor(document, diagnostic);
    if (value === undefined || !field) {
      return [];
    }
    const bound = field.min !== undefined && value < field.min ? field.min : field.max;
    if (bound === undefined) {
      return [];
    }
    return [
      makeFix(`Set to ${bound}`, (e) => e.replace(document.uri, diagnostic.range, String(bound)), diagnostic, true)
    ];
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
    return suggestions.map((suggestion, index) =>
      makeFix(
        `Change ${noun} to "${suggestion}"`,
        (e) => e.replace(document.uri, diagnostic.range, suggestion),
        diagnostic,
        index === 0
      )
    );
  }

  /**
   * Offers to insert the missing paired card (e.g. add GEOEND for GEOBEGIN) at
   * the end of the document.
   */
  private pairFix(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const card = document.lineAt(diagnostic.range.start.line).text.slice(0, FLUKA_COLUMNS.CARD_END).trim().toUpperCase();
    const pair = this.constraints.get(card)?.pairsWith;
    if (!pair) {
      return [];
    }
    const end = document.lineAt(document.lineCount - 1).range.end;
    return [
      makeFix(`Add a ${pair} card`, (e) => e.insert(document.uri, end, `\n${pair}`), diagnostic, true)
    ];
  }

  /** Offers to replace a tab with spaces up to the next FLUKA tab stop. */
  private tabFix(document: vscode.TextDocument, diagnostic: vscode.Diagnostic): vscode.CodeAction[] {
    const column = diagnostic.range.start.character;
    const spaces = TAB_WIDTH - (column % TAB_WIDTH);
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
