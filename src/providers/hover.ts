import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { CardDoc, indexCardDocs, lookupCardDoc } from './manualParser';

/** The VS Code language id contributed for FLUKA input files. */
const FLUKA_LANGUAGE_ID = 'fluka';

/** Path, relative to the extension root, of the generated card documentation. */
const CARD_DOCS_RESOURCE = path.join('resources', 'fluka-cards.json');

/**
 * Matches a FLUKA command token: an upper/lower-case letter followed by letters,
 * digits or hyphens (hyphens are part of names such as `EMF-BIAS`).
 */
const CARD_TOKEN_RE = /[A-Za-z][A-Za-z0-9-]*/;

/**
 * Loads the generated card documentation that ships in the extension's
 * `resources` directory and indexes it for case-insensitive lookup.
 *
 * @param extensionPath - The absolute path to the extension root.
 * @returns A lookup map from upper-case alias to {@link CardDoc}; empty if the
 *   resource is missing or malformed.
 */
function loadCardIndex(extensionPath: string): Map<string, CardDoc> {
  const resourcePath = path.join(extensionPath, CARD_DOCS_RESOURCE);
  const raw = fs.readFileSync(resourcePath, 'utf8');
  const docs = JSON.parse(raw) as CardDoc[];
  return indexCardDocs(docs);
}

/**
 * Renders a card's documentation as a Markdown hover.
 *
 * @param doc - The card documentation to render.
 * @returns A Markdown string with the mnemonic heading and description.
 */
function renderHover(doc: CardDoc): vscode.MarkdownString {
  const markdown = new vscode.MarkdownString();
  markdown.appendMarkdown(`**${doc.displayName}** — FLUKA command\n\n`);
  markdown.appendMarkdown(doc.description);
  return markdown;
}

/**
 * A hover provider that shows a FLUKA command's manual description when the
 * cursor is on a card name. Only the column 1-8 card-name field triggers a
 * hover, so WHAT values and SDUM strings are left alone. Lookup is
 * case-insensitive (CLAUDE.md).
 */
class FlukaHoverProvider implements vscode.HoverProvider {
  /**
   * @param index - The alias→doc lookup map built from the shipped resource.
   */
  public constructor(private readonly index: Map<string, CardDoc>) {}

  /**
   * Provides a hover for a card name under the cursor.
   *
   * @param document - The document being hovered.
   * @param position - The cursor position.
   * @returns A hover with the card description, or `undefined` if the position
   *   is not on a recognised command in the card-name field.
   */
  public provideHover(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.ProviderResult<vscode.Hover> {
    const wordRange = document.getWordRangeAtPosition(position, CARD_TOKEN_RE);
    if (!wordRange || wordRange.start.character !== 0) {
      // Card names live in column 1; ignore tokens elsewhere on the line.
      return undefined;
    }
    const token = document.getText(wordRange);
    const doc = lookupCardDoc(this.index, token);
    if (!doc) {
      return undefined;
    }
    return new vscode.Hover(renderHover(doc), wordRange);
  }
}

/**
 * Registers the FLUKA hover provider. The card documentation resource is loaded
 * once at registration; if it cannot be read, a message is logged and hovers
 * are simply not provided (the rest of the extension keeps working).
 *
 * @param context - The extension context owning the registered disposable.
 * @param outputChannel - Channel for surfacing load failures.
 */
export function registerHover(
  context: vscode.ExtensionContext,
  outputChannel: vscode.OutputChannel
): void {
  let index: Map<string, CardDoc>;
  try {
    index = loadCardIndex(context.extensionPath);
  } catch (err) {
    outputChannel.appendLine(`FLUKA: could not load card documentation: ${(err as Error).message}`);
    return;
  }

  context.subscriptions.push(
    vscode.languages.registerHoverProvider(FLUKA_LANGUAGE_ID, new FlukaHoverProvider(index))
  );
}
