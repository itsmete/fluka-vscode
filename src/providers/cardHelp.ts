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
import { CardConstraint, FieldConstraint, FlukaValueSet } from './flukaConstraints';
import { CardDoc } from './manualParser';

/** Placeholder shown when the manual provides no summary for a field. */
const NO_SUMMARY = '_(see manual)_';

/** How many enumerated options are listed before the rest are elided. */
const MAX_LISTED_OPTIONS = 8;

/** Human-readable name for each nominal-value catalogue. */
const VALUE_SET_LABEL: Readonly<Record<FlukaValueSet, string>> = {
  particle: 'particle names',
  scoring: 'scored quantities',
  family: 'particle families',
  material: 'material names',
  region: 'region names'
};

/** Joins a list, eliding the tail once it grows past {@link MAX_LISTED_OPTIONS}. */
function briefList(items: readonly (string | number)[]): string {
  return items.length <= MAX_LISTED_OPTIONS
    ? items.join(', ')
    : `${items.slice(0, MAX_LISTED_OPTIONS).join(', ')}, …`;
}

/**
 * Renders what a field accepts, from its curated constraint: a closed keyword or
 * code set, and the nominal-value catalogues it draws names from. Returns `''`
 * when nothing is documented. Requiredness is rendered separately, next to the
 * field id, since it describes the field rather than its values.
 */
function acceptsClause(field: FieldConstraint | undefined): string {
  if (!field) {
    return '';
  }
  const parts: string[] = [];
  if (field.allowed && field.allowed.length > 0) {
    parts.push(`one of ${briefList(field.allowed)}`);
  }
  if (field.allowedNumbers && field.allowedNumbers.length > 0) {
    parts.push(`code ${briefList(field.allowedNumbers)}`);
  }
  if (field.values && field.values.length > 0) {
    parts.push(field.values.map((set) => VALUE_SET_LABEL[set]).join(' or '));
  }
  return parts.length > 0 ? ` _(accepts: ${parts.join('; ')})_` : '';
}

/**
 * Builds the full Markdown help for a card: heading, description, a fenced
 * usage template, the parameter list, and any related commands.
 *
 * @param doc - The card documentation to render.
 * @param constraint - The card's curated constraint, when available. Each
 *   parameter then also states what it accepts (option set, numeric codes, the
 *   catalogues it names, whether it is required).
 * @returns A Markdown string (newline-separated) ready for `vscode.MarkdownString`.
 */
export function buildCardHelp(doc: CardDoc, constraint?: CardConstraint): string {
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
      const rule = constraint?.fields?.find((candidate) => candidate.id === field.id);
      const summary = field.summary || NO_SUMMARY;
      const def = field.default ? ` _(default: ${field.default})_` : '';
      const required = rule?.required ? ' _(required)_' : '';
      out.push(`- **${field.id}**${required} — ${summary}${def}${acceptsClause(rule)}`);
    }
  }

  if (doc.seeAlso.length > 0) {
    out.push('', `**See also:** ${doc.seeAlso.join(', ')}`);
  }

  return out.join('\n');
}
