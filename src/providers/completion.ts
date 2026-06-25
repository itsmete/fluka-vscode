import * as vscode from 'vscode';
import { buildCardHelp } from './cardHelp';
import { loadCardDocs } from './cardDocsResource';
import { CARD_TEMPLATES, isCardNameField } from './flukaTemplates';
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
function toCompletionItem(doc: CardDoc): vscode.CompletionItem {
  const template = CARD_TEMPLATES.get(doc.name);
  const kind = template ? vscode.CompletionItemKind.Snippet : vscode.CompletionItemKind.Keyword;
  const item = new vscode.CompletionItem(doc.name, kind);

  item.detail = template
    ? `${doc.displayName} — FLUKA command (template)`
    : `${doc.displayName} — FLUKA command`;
  item.documentation = new vscode.MarkdownString(buildCardHelp(doc));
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
   * @param items - The pre-built completion items (one per documented card).
   */
  public constructor(private readonly items: readonly vscode.CompletionItem[]) {}

  /**
   * Provides card-name completions when appropriate.
   *
   * @param document - The document being edited.
   * @param position - The cursor position.
   * @returns The card completions, or `undefined` when the cursor is past the
   *   card-name field.
   */
  public provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.ProviderResult<vscode.CompletionItem[]> {
    const linePrefix = document.lineAt(position.line).text.slice(0, position.character);
    if (!isCardNameField(linePrefix)) {
      return undefined;
    }
    // Replace the partial keyword (from column 1) so snippets land aligned.
    const range = new vscode.Range(position.line, 0, position.line, position.character);
    return this.items.map((item) => {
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
  let items: vscode.CompletionItem[];
  try {
    items = loadCardDocs(context.extensionPath).map(toCompletionItem);
  } catch (err) {
    outputChannel.appendLine(`FLUKA: could not load card documentation: ${(err as Error).message}`);
    return;
  }

  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(FLUKA_LANGUAGE_ID, new FlukaCompletionProvider(items))
  );
}
