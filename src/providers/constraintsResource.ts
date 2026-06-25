import * as fs from 'fs';
import * as path from 'path';
import { CardConstraint } from './flukaConstraints';

/** Path, relative to the extension root, of the generated card constraints. */
const CONSTRAINTS_RESOURCE = path.join('resources', 'fluka-constraints.json');

/**
 * Loads the generated FLUKA card constraints that ship in the extension's
 * `resources` directory.
 *
 * @param extensionPath - The absolute path to the extension root.
 * @returns The parsed card constraints array.
 * @throws If the resource file is missing or contains invalid JSON.
 */
export function loadConstraints(extensionPath: string): CardConstraint[] {
  const resourcePath = path.join(extensionPath, CONSTRAINTS_RESOURCE);
  const raw = fs.readFileSync(resourcePath, 'utf8');
  return JSON.parse(raw) as CardConstraint[];
}
