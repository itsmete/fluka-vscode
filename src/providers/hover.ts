import * as vscode from 'vscode';
import { buildCardHelp } from './cardHelp';
import { loadCardDocs } from './cardDocsResource';
import { loadConstraints } from './constraintsResource';
import { CardConstraint, indexConstraints } from './flukaConstraints';
import { CardDoc, indexCardDocs, lookupCardDoc } from './manualParser';

/** The VS Code language id contributed for FLUKA input files. */
const FLUKA_LANGUAGE_ID = 'fluka';

/**
 * Matches a FLUKA command token: an upper/lower-case letter followed by letters,
 * digits or hyphens (hyphens are part of names such as `EMF-BIAS`).
 */
const CARD_TOKEN_RE = /[A-Za-z][A-Za-z0-9-]*/;

/**
 * Renders a card's documentation as a Markdown hover: heading, description,
 * usage template and per-parameter breakdown (including what each field accepts).
 *
 * @param doc - The card documentation to render.
 * @param constraint - The card's curated constraint, when available.
 * @returns A Markdown string with the full card help.
 */
function renderHover(doc: CardDoc, constraint: CardConstraint | undefined): vscode.MarkdownString {
  return new vscode.MarkdownString(buildCardHelp(doc, constraint));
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
   * @param constraints - The card constraint index, for the "accepts" clauses.
   */
  public constructor(
    private readonly index: Map<string, CardDoc>,
    private readonly constraints: Map<string, CardConstraint>
  ) {}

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
    return new vscode.Hover(renderHover(doc, this.constraints.get(doc.name)), wordRange);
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
    index = indexCardDocs(loadCardDocs(context.extensionPath));
  } catch (err) {
    outputChannel.appendLine(`FLUKA: could not load card documentation: ${(err as Error).message}`);
    return;
  }

  // The constraints only enrich the help text; hovers still work without them.
  let constraints: Map<string, CardConstraint>;
  try {
    constraints = indexConstraints(loadConstraints(context.extensionPath));
  } catch (err) {
    outputChannel.appendLine(`FLUKA: could not load card constraints for hover: ${(err as Error).message}`);
    constraints = new Map();
  }

  context.subscriptions.push(
    vscode.languages.registerHoverProvider(FLUKA_LANGUAGE_ID, new FlukaHoverProvider(index, constraints))
  );
}
