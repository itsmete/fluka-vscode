import * as vscode from 'vscode';
import { loadConstraints } from './constraintsResource';
import { loadValues } from './valueResource';
import { CardConstraint, effectiveFieldAt, indexConstraints } from './flukaConstraints';
import { collectDocumentNames } from './documentNames';
import { FLUKA_COLUMNS } from './flukaAnalysis';
import { fieldBoxAtColumn } from './quickFixHelpers';
import { FlukaValueCatalogue } from './valueParser';
import { blanksAfterToken, suggestValues, SuggestionKind, tokenSpanInField, ValueSuggestion } from './valueSuggestions';

/** The VS Code language id contributed for FLUKA input files. */
const FLUKA_LANGUAGE_ID = 'fluka';

/** Human-readable label for each suggestion source, shown in the item detail. */
const KIND_LABEL: Readonly<Record<SuggestionKind, string>> = {
  option: 'option',
  code: 'code',
  particle: 'particle',
  scoring: 'scored quantity',
  family: 'particle family',
  material: 'material',
  region: 'region'
};

/**
 * Maps a suggestion source onto a completion-item icon: enumerated keywords and
 * codes read as enum members, catalogue names as values/constants.
 */
function iconFor(kind: SuggestionKind): vscode.CompletionItemKind {
  switch (kind) {
    case 'option':
    case 'code':
      return vscode.CompletionItemKind.EnumMember;
    case 'material':
      return vscode.CompletionItemKind.Constant;
    case 'region':
      return vscode.CompletionItemKind.Reference;
    default:
      return vscode.CompletionItemKind.Value;
  }
}

/**
 * Offers the nominal values a card's WHAT/SDUM field accepts — beam particles,
 * scored quantities, pre-defined materials, enumerated SDUM options and valid
 * numeric codes — while the cursor sits inside that field.
 *
 * The suggestions are mode-aware: they come from the *effective* field constraint
 * (base merged with the variant selected by the card's SDUM or selector WHAT), so
 * a value the validator would immediately reject is never offered.
 *
 * Insertion is width-preserving: a completion longer than the token it replaces
 * absorbs the field's padding blanks rather than pushing the following fields out
 * of their fixed columns.
 */
class FlukaValueCompletionProvider implements vscode.CompletionItemProvider {
  /**
   * @param constraints - The card constraint index (supplies each field's value sets).
   * @param catalogue - The nominal-value catalogues parsed from the manual.
   */
  public constructor(
    private readonly constraints: Map<string, CardConstraint>,
    private readonly catalogue: FlukaValueCatalogue
  ) {}

  /**
   * Provides value completions for the field under the cursor.
   *
   * @param document - The document being edited.
   * @param position - The cursor position.
   * @returns The value completions, or `undefined` when the cursor is not in a
   *   field that has a documented value set.
   */
  public provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.ProviderResult<vscode.CompletionItem[]> {
    const lineText = document.lineAt(position.line).text;
    const column = position.character;

    // Comments (full-line `*` and everything after an in-line `!`) hold no fields.
    const bang = lineText.indexOf('!');
    if (lineText.startsWith('*') || (bang !== -1 && column > bang)) {
      return undefined;
    }
    // Columns 1-10 are the card name and its blank separator; the card-name
    // completion provider owns that region.
    if (column < FLUKA_COLUMNS.WHAT1_START) {
      return undefined;
    }

    const resolved = effectiveFieldAt(lineText, column, this.constraints);
    if (!resolved) {
      return undefined;
    }
    // Region and material names the input defines itself cannot come from the
    // manual, so they are collected from the document on each request.
    const suggestions = suggestValues(resolved.field, this.catalogue, collectDocumentNames(document.getText()));
    if (suggestions.length === 0) {
      return undefined;
    }

    const box = fieldBoxAtColumn(column);
    const span = tokenSpanInField(lineText, column, box);
    const range = new vscode.Range(position.line, span.start, position.line, span.end);
    const blanks = blanksAfterToken(lineText, span.end, box);

    return suggestions.map((suggestion, index) =>
      this.toItem(suggestion, index, resolved.field.id, range, span.end - span.start, blanks, position.line)
    );
  }

  /**
   * Builds one completion item, keeping the field's total width unchanged.
   *
   * @param tokenLength - Length of the token the completion replaces.
   * @param blanks - Padding blanks available after the token, inside the field.
   */
  private toItem(
    suggestion: ValueSuggestion,
    index: number,
    fieldId: string,
    range: vscode.Range,
    tokenLength: number,
    blanks: number,
    line: number
  ): vscode.CompletionItem {
    const item = new vscode.CompletionItem(suggestion.name, iconFor(suggestion.kind));
    const label = KIND_LABEL[suggestion.kind];
    item.detail = suggestion.code !== undefined ? `${fieldId} — ${label} ${suggestion.code}` : `${fieldId} — ${label}`;
    if (suggestion.description !== '') {
      item.documentation = new vscode.MarkdownString(suggestion.description);
    }
    item.insertText = suggestion.name;
    item.filterText = suggestion.name;
    // Preserve the manual's ordering rather than VS Code's alphabetical default.
    item.sortText = String(index).padStart(4, '0');
    item.range = range;

    // Absorb (or restore) padding so the field keeps its width and the following
    // WHAT/SDUM fields stay in their columns.
    const growth = suggestion.name.length - tokenLength;
    if (growth > 0 && blanks > 0) {
      const consumed = Math.min(growth, blanks);
      item.additionalTextEdits = [
        vscode.TextEdit.delete(new vscode.Range(line, range.end.character, line, range.end.character + consumed))
      ];
    } else if (growth < 0) {
      item.additionalTextEdits = [
        vscode.TextEdit.insert(new vscode.Position(line, range.end.character), ' '.repeat(-growth))
      ];
    }
    return item;
  }
}

/**
 * Registers the FLUKA value-completion provider. The constraint index and the
 * value catalogues are loaded once; if either resource is unreadable, a message
 * is logged and value completions are simply not offered.
 *
 * @param context - The extension context owning the registered disposable.
 * @param outputChannel - Channel for surfacing load failures.
 */
export function registerValueCompletion(
  context: vscode.ExtensionContext,
  outputChannel: vscode.OutputChannel
): void {
  let constraints: Map<string, CardConstraint>;
  let catalogue: FlukaValueCatalogue;
  try {
    constraints = indexConstraints(loadConstraints(context.extensionPath));
    catalogue = loadValues(context.extensionPath);
  } catch (err) {
    outputChannel.appendLine(`FLUKA: could not load value catalogues: ${(err as Error).message}`);
    return;
  }

  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      FLUKA_LANGUAGE_ID,
      new FlukaValueCompletionProvider(constraints, catalogue)
    )
  );
}
