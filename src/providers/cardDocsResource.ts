import * as fs from 'fs';
import * as path from 'path';
import { CardDoc } from './manualParser';

/** Path, relative to the extension root, of the generated card documentation. */
const CARD_DOCS_RESOURCE = path.join('resources', 'fluka-cards.json');

/**
 * Loads the generated FLUKA card documentation that ships in the extension's
 * `resources` directory.
 *
 * @param extensionPath - The absolute path to the extension root.
 * @returns The parsed card documentation array.
 * @throws If the resource file is missing or contains invalid JSON.
 */
export function loadCardDocs(extensionPath: string): CardDoc[] {
  const resourcePath = path.join(extensionPath, CARD_DOCS_RESOURCE);
  const raw = fs.readFileSync(resourcePath, 'utf8');
  return JSON.parse(raw) as CardDoc[];
}
