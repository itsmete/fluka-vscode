import * as vscode from 'vscode';
import { buildCardHelp } from './cardHelp';
import { loadCardDocs } from './cardDocsResource';
import { loadConstraints } from './constraintsResource';
import { CardConstraint, indexConstraints } from './flukaConstraints';
import { CARD_TEMPLATES, followsTitleCard, isCardNameField, isInsideGeometryBlock } from './flukaTemplates';
import { CardDoc } from './manualParser';

/** The VS Code language id contributed for FLUKA input files. */
const FLUKA_LANGUAGE_ID = 'fluka';

/**
 * Builds the completion item for a single card. Cards with a known template are
 * offered as snippets (kind Snippet); the rest insert just the keyword.
 *
 * @param doc - The card documentation backing the item.
 * @returns A completion item carrying documentation and insertion text.
 */
function toCompletionItem(doc: CardDoc, constraint: CardConstraint | undefined): vscode.CompletionItem {
  const template = CARD_TEMPLATES.get(doc.name);
  const kind = template ? vscode.CompletionItemKind.Snippet : vscode.CompletionItemKind.Keyword;
  const item = new vscode.CompletionItem(doc.name, kind);

  item.detail = template
    ? `${doc.displayName} — FLUKA command (template)`
    : `${doc.displayName} — FLUKA command`;
  item.documentation = new vscode.MarkdownString(buildCardHelp(doc, constraint));
  item.insertText = template ? new vscode.SnippetString(template) : doc.name;
  // Filter/sort on the canonical name so typed prefixes (incl. hyphens) match.
  item.filterText = doc.name;
  return item;
}

/**
 * Completion provider for FLUKA command keywords. Card-name completions are
 * offered only while the cursor is in the column 1-8 card-name field; common
 * commands are inserted as fixed-column snippet templates.
 */
class FlukaCompletionProvider implements vscode.CompletionItemProvider {
  /**
   * @param docs - The documented cards backing the completions. Items are built
   *   fresh per request (not cached) so their per-request `range` is never shared
   *   across invocations.
   * @param constraints - The card constraint index, for the "accepts" clauses.
   */
  public constructor(
    private readonly docs: readonly CardDoc[],
    private readonly constraints: Map<string, CardConstraint>
  ) {}

  /**
   * Provides card-name completions when appropriate: the cursor must be in the
   * column 1-8 card-name field, and not on a geometry body/region line or the
   * free-text line following a TITLE.
   *
   * @param document - The document being edited.
   * @param position - The cursor position.
   * @returns The card completions, or `undefined` when completions do not apply.
   */
  public provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.ProviderResult<vscode.CompletionItem[]> {
    const linePrefix = document.lineAt(position.line).text.slice(0, position.character);
    if (!isCardNameField(linePrefix)) {
      return undefined;
    }
    const precedingLines: string[] = [];
    for (let i = 0; i < position.line; i++) {
      precedingLines.push(document.lineAt(i).text);
    }
    if (isInsideGeometryBlock(precedingLines) || followsTitleCard(precedingLines[position.line - 1])) {
      return undefined;
    }
    // Replace the partial keyword (from column 1) so snippets land aligned. Items
    // are built fresh so their range is not shared between requests.
    const range = new vscode.Range(position.line, 0, position.line, position.character);
    return this.docs.map((doc) => {
      const item = toCompletionItem(doc, this.constraints.get(doc.name));
      item.range = range;
      return item;
    });
  }
}

/**
 * Registers the FLUKA completion provider. Card documentation is loaded once at
 * registration; if it cannot be read, a message is logged and completions are
 * simply not provided.
 *
 * @param context - The extension context owning the registered disposable.
 * @param outputChannel - Channel for surfacing load failures.
 */
export function registerCompletion(
  context: vscode.ExtensionContext,
  outputChannel: vscode.OutputChannel
): void {
  let docs: CardDoc[];
  try {
    docs = loadCardDocs(context.extensionPath);
  } catch (err) {
    outputChannel.appendLine(`FLUKA: could not load card documentation: ${(err as Error).message}`);
    return;
  }

  // The constraints only enrich the item documentation; completions work without them.
  let constraints: Map<string, CardConstraint>;
  try {
    constraints = indexConstraints(loadConstraints(context.extensionPath));
  } catch (err) {
    outputChannel.appendLine(`FLUKA: could not load card constraints for completion: ${(err as Error).message}`);
    constraints = new Map();
  }

  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(FLUKA_LANGUAGE_ID, new FlukaCompletionProvider(docs, constraints))
  );
}
