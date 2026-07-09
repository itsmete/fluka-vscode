import * as fs from 'fs';
import * as path from 'path';
import { FlukaValueCatalogue } from './valueParser';

/** Path, relative to the extension root, of the generated nominal-value catalogues. */
const VALUES_RESOURCE = path.join('resources', 'fluka-values.json');

/**
 * Loads the generated FLUKA nominal-value catalogues (particles, generalised
 * particles, pre-defined materials) that ship in the extension's `resources`
 * directory.
 *
 * @param extensionPath - The absolute path to the extension root.
 * @returns The parsed value catalogues.
 * @throws If the resource file is missing or contains invalid JSON.
 */
export function loadValues(extensionPath: string): FlukaValueCatalogue {
  const resourcePath = path.join(extensionPath, VALUES_RESOURCE);
  return JSON.parse(fs.readFileSync(resourcePath, 'utf8')) as FlukaValueCatalogue;
}
