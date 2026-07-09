import * as vscode from 'vscode';
import { registerCodeActions } from './providers/codeActions';
import { registerCompletion } from './providers/completion';
import { registerDiagnostics } from './providers/diagnostics';
import { registerHover } from './providers/hover';
import { registerValueCompletion } from './providers/valueCompletion';

/**
 * The shared output channel for the FLUKA extension. All diagnostic and
 * lifecycle logging must go here — `console.log` is forbidden in production
 * code (see CLAUDE.md). Created on activation, disposed on deactivation.
 */
let outputChannel: vscode.OutputChannel | undefined;

/**
 * Entry point invoked by VS Code when the extension is activated.
 *
 * In PHASE 1 this only wires up the output channel and lifecycle logging.
 * Later phases register the diagnostics, hover and completion providers here,
 * always pushing their disposables onto `context.subscriptions` so VS Code can
 * clean them up automatically.
 *
 * @param context - The extension context provided by VS Code. Used to register
 *   disposables; no global state is kept outside of it.
 */
export function activate(context: vscode.ExtensionContext): void {
  outputChannel = vscode.window.createOutputChannel('FLUKA');
  context.subscriptions.push(outputChannel);

  registerDiagnostics(context, outputChannel);
  registerHover(context, outputChannel);
  registerCompletion(context, outputChannel);
  registerValueCompletion(context, outputChannel);
  registerCodeActions(context, outputChannel);

  outputChannel.appendLine('FLUKA extension activated.');
}

/**
 * Entry point invoked by VS Code when the extension is deactivated.
 *
 * Disposables registered on `context.subscriptions` are released by VS Code
 * automatically; this hook only clears the module-level reference.
 */
export function deactivate(): void {
  outputChannel?.appendLine('FLUKA extension deactivated.');
  outputChannel = undefined;
}
