import * as vscode from 'vscode';
import { analyzeFlukaDocument, FlukaDiagnostic, FlukaSeverity } from './flukaAnalysis';

/** The VS Code language id contributed for FLUKA input files. */
const FLUKA_LANGUAGE_ID = 'fluka';

/**
 * Maps a {@link FlukaSeverity} to the corresponding `vscode.DiagnosticSeverity`.
 *
 * @param severity - The layer-independent severity produced by the analysis.
 * @returns The matching VS Code severity.
 */
function toVsSeverity(severity: FlukaSeverity): vscode.DiagnosticSeverity {
  switch (severity) {
    case 'error':
      return vscode.DiagnosticSeverity.Error;
    case 'warning':
      return vscode.DiagnosticSeverity.Warning;
    case 'information':
      return vscode.DiagnosticSeverity.Information;
  }
}

/**
 * Converts a pure {@link FlukaDiagnostic} into a `vscode.Diagnostic`.
 *
 * @param diagnostic - The analysis result to convert.
 * @returns An editor-ready diagnostic carrying the source and rule code.
 */
function toVsDiagnostic(diagnostic: FlukaDiagnostic): vscode.Diagnostic {
  const range = new vscode.Range(
    diagnostic.line,
    diagnostic.startCol,
    diagnostic.line,
    diagnostic.endCol
  );
  const result = new vscode.Diagnostic(range, diagnostic.message, toVsSeverity(diagnostic.severity));
  result.source = 'fluka';
  result.code = diagnostic.code;
  return result;
}

/**
 * Recomputes diagnostics for a document and publishes them to the collection.
 * Non-FLUKA documents are ignored.
 *
 * @param document - The document to analyse.
 * @param collection - The diagnostic collection to update.
 */
function refreshDiagnostics(
  document: vscode.TextDocument,
  collection: vscode.DiagnosticCollection
): void {
  if (document.languageId !== FLUKA_LANGUAGE_ID) {
    return;
  }
  const diagnostics = analyzeFlukaDocument(document.getText()).map(toVsDiagnostic);
  collection.set(document.uri, diagnostics);
}

/**
 * Registers the FLUKA diagnostics provider: it validates fixed-column rules
 * (tabs, line length, the columns 9-10 blank separator) on open, on edit, and
 * clears them on close. All disposables are registered on the extension
 * context so VS Code releases them automatically.
 *
 * @param context - The extension context owning the registered disposables.
 * @returns The diagnostic collection (also pushed onto `context.subscriptions`).
 */
export function registerDiagnostics(
  context: vscode.ExtensionContext
): vscode.DiagnosticCollection {
  const collection = vscode.languages.createDiagnosticCollection('fluka');
  context.subscriptions.push(collection);

  // Validate documents that are already open when the extension activates.
  for (const document of vscode.workspace.textDocuments) {
    refreshDiagnostics(document, collection);
  }

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((document) => refreshDiagnostics(document, collection)),
    vscode.workspace.onDidChangeTextDocument((event) => refreshDiagnostics(event.document, collection)),
    vscode.workspace.onDidCloseTextDocument((document) => collection.delete(document.uri))
  );

  return collection;
}
