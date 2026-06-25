/**
 * Pure (VS Code-independent) renderer that turns a {@link CardDoc} into the
 * Markdown help text shown by the hover and completion providers. Keeping it
 * free of any `vscode` import lets the layout be unit-tested in plain Node; the
 * providers simply wrap the returned string in a `vscode.MarkdownString`.
 *
 * The rendered help always includes a usage template (e.g.
 * `BEAM WHAT(1) WHAT(2) ... SDUM`) followed by a per-parameter breakdown, so
 * users see both the fixed-column skeleton and what each field means.
 */
import { CardDoc } from './manualParser';

/** Placeholder shown when the manual provides no summary for a field. */
const NO_SUMMARY = '_(see manual)_';

/**
 * Builds the full Markdown help for a card: heading, description, a fenced
 * usage template, the parameter list, and any related commands.
 *
 * @param doc - The card documentation to render.
 * @returns A Markdown string (newline-separated) ready for `vscode.MarkdownString`.
 */
export function buildCardHelp(doc: CardDoc): string {
  const out: string[] = [`**${doc.displayName}** — FLUKA command`];

  if (doc.description) {
    out.push('', doc.description);
  }

  if (doc.template) {
    out.push('', '**Usage**', '', '```fluka', doc.template, '```');
  }

  if (doc.fields.length > 0) {
    out.push('', '**Parameters**', '');
    for (const field of doc.fields) {
      const summary = field.summary || NO_SUMMARY;
      const def = field.default ? ` _(default: ${field.default})_` : '';
      out.push(`- **${field.id}** — ${summary}${def}`);
    }
  }

  if (doc.seeAlso.length > 0) {
    out.push('', `**See also:** ${doc.seeAlso.join(', ')}`);
  }

  return out.join('\n');
}
