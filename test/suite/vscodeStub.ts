/**
 * A minimal in-memory stand-in for the `vscode` module, plus a fake
 * `TextDocument` and an edit applier.
 *
 * The VS Code-facing providers (`codeActions`, `valueCompletion`, `completion`,
 * `hover`) cannot be exercised by the pure unit tests, yet they are exactly where
 * a wrong edit would corrupt a user's fixed-column file. This stub lets those
 * providers run in plain Node: it is installed into the module loader before the
 * providers are `require`d, records the `WorkspaceEdit` operations they build,
 * and replays them onto the document text so a test can assert the *resulting*
 * columns rather than trusting the provider's intent.
 *
 * Only the surface the providers actually touch is implemented.
 */

/** A 0-indexed position in a document. */
export class Position {
  public constructor(public readonly line: number, public readonly character: number) {}
}

/** A half-open span between two positions. */
export class Range {
  public readonly start: Position;
  public readonly end: Position;

  public constructor(startLine: number | Position, startChar?: number | Position, endLine?: number, endChar?: number) {
    if (startLine instanceof Position && startChar instanceof Position) {
      this.start = startLine;
      this.end = startChar;
    } else {
      this.start = new Position(startLine as number, startChar as number);
      this.end = new Position(endLine as number, endChar as number);
    }
  }
}

/** Severity levels, matching the real enum's ordinals. */
export const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 } as const;

/** A diagnostic as the providers see it. */
export class Diagnostic {
  public source?: string;
  public code?: string;
  public constructor(public readonly range: Range, public readonly message: string, public readonly severity: number) {}
}

/** The kinds of edit a provider can request. */
export type EditOperation =
  | { readonly kind: 'replace'; readonly range: Range; readonly text: string }
  | { readonly kind: 'delete'; readonly range: Range }
  | { readonly kind: 'insert'; readonly position: Position; readonly text: string };

/** Records the edits a code action builds, for replay by {@link applyEdits}. */
export class WorkspaceEdit {
  public readonly operations: EditOperation[] = [];

  public replace(_uri: unknown, range: Range, text: string): void {
    this.operations.push({ kind: 'replace', range, text });
  }
  public delete(_uri: unknown, range: Range): void {
    this.operations.push({ kind: 'delete', range });
  }
  public insert(_uri: unknown, position: Position, text: string): void {
    this.operations.push({ kind: 'insert', position, text });
  }
}

/** A quick-fix action. */
export class CodeAction {
  public diagnostics: Diagnostic[] = [];
  public isPreferred = false;
  public edit?: WorkspaceEdit;
  public constructor(public readonly title: string, public readonly kind: unknown) {}
}

/** The single code-action kind the extension contributes. */
export const CodeActionKind = { QuickFix: 'quickfix' } as const;

/** A single-edit primitive used by completion `additionalTextEdits`. */
export class TextEdit {
  private constructor(public readonly operation: EditOperation) {}
  public static delete(range: Range): TextEdit {
    return new TextEdit({ kind: 'delete', range });
  }
  public static insert(position: Position, text: string): TextEdit {
    return new TextEdit({ kind: 'insert', position, text });
  }
  public static replace(range: Range, text: string): TextEdit {
    return new TextEdit({ kind: 'replace', range, text });
  }
}

/** Completion item kinds the providers reference. */
export const CompletionItemKind = { Keyword: 0, Snippet: 1, Value: 2, Constant: 3, EnumMember: 4 } as const;

/** A completion proposal. */
export class CompletionItem {
  public detail?: string;
  public documentation?: unknown;
  public insertText?: unknown;
  public filterText?: string;
  public sortText?: string;
  public range?: Range;
  public additionalTextEdits?: TextEdit[];
  public constructor(public readonly label: string, public readonly kind: number) {}
}

/** A snippet insertion. */
export class SnippetString {
  public constructor(public readonly value: string) {}
}

/** A markdown string. */
export class MarkdownString {
  public constructor(public readonly value: string) {}
}

/** A hover result. */
export class Hover {
  public constructor(public readonly contents: unknown, public readonly range?: Range) {}
}

/** End-of-line sequences. */
export const EndOfLine = { LF: 1, CRLF: 2 } as const;

/** One line of a {@link FakeDocument}. */
interface DocumentLine {
  readonly text: string;
  readonly range: Range;
  readonly rangeIncludingLineBreak: Range;
}

/**
 * An in-memory `TextDocument`. Line breaks are LF; `getText(range)` and the line
 * accessors behave as VS Code's do for the single-document cases the providers use.
 */
export class FakeDocument {
  public readonly uri = { fsPath: '/fake/test.inp' };
  public readonly languageId = 'fluka';
  public readonly eol = EndOfLine.LF;
  private lines: string[];

  public constructor(text: string) {
    this.lines = text.split('\n');
  }

  public get lineCount(): number {
    return this.lines.length;
  }

  public getText(range?: Range): string {
    if (!range) {
      return this.lines.join('\n');
    }
    return this.lines.join('\n').slice(this.offsetAt(range.start), this.offsetAt(range.end));
  }

  public lineAt(line: number): DocumentLine {
    const text = this.lines[line];
    const isLast = line === this.lines.length - 1;
    return {
      text,
      range: new Range(line, 0, line, text.length),
      rangeIncludingLineBreak: isLast ? new Range(line, 0, line, text.length) : new Range(line, 0, line + 1, 0)
    };
  }

  /** Finds the span of the first match of `regex` on the line that contains `position`. */
  public getWordRangeAtPosition(position: Position, regex: RegExp): Range | undefined {
    const text = this.lines[position.line];
    const matcher = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
    let match: RegExpExecArray | null;
    while ((match = matcher.exec(text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (position.character >= start && position.character <= end) {
        return new Range(position.line, start, position.line, end);
      }
      if (match[0].length === 0) {
        matcher.lastIndex++;
      }
    }
    return undefined;
  }

  /** Converts a position to an absolute offset into the joined text. */
  public offsetAt(position: Position): number {
    let offset = 0;
    for (let i = 0; i < position.line; i++) {
      offset += this.lines[i].length + 1; // +1 for the LF
    }
    return offset + position.character;
  }
}

/**
 * Replays edit operations onto the document text and returns the result. Edits
 * are applied from the end of the document backwards so earlier offsets stay valid
 * — exactly what VS Code guarantees for a set of non-overlapping edits.
 *
 * @param document - The document the operations were computed against.
 * @param operations - The recorded edits, in any order.
 */
export function applyEdits(document: FakeDocument, operations: readonly EditOperation[]): string {
  const text = document.getText();
  const resolved = operations.map((operation) =>
    operation.kind === 'insert'
      ? { start: document.offsetAt(operation.position), end: document.offsetAt(operation.position), text: operation.text }
      : {
          start: document.offsetAt(operation.range.start),
          end: document.offsetAt(operation.range.end),
          text: operation.kind === 'replace' ? operation.text : ''
        }
  );
  resolved.sort((a, b) => b.start - a.start || b.end - a.end);
  let result = text;
  for (const edit of resolved) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  return result;
}

/** Captures the providers registered during `register*()` so tests can drive them. */
export interface RegisteredProviders {
  codeActions?: unknown;
  completion: unknown[];
  hover?: unknown;
}

/** The registration sinks and the module object handed to the providers as `vscode`. */
export interface VsCodeStub {
  readonly registered: RegisteredProviders;
  readonly module: Record<string, unknown>;
}

/**
 * Builds the fake `vscode` module. Registration functions capture the provider
 * instances instead of talking to an editor.
 */
export function createVsCodeStub(): VsCodeStub {
  const registered: RegisteredProviders = { completion: [] };
  const disposable = { dispose: (): void => undefined };

  const module: Record<string, unknown> = {
    Position,
    Range,
    Selection: Range,
    Diagnostic,
    DiagnosticSeverity,
    WorkspaceEdit,
    CodeAction,
    CodeActionKind,
    TextEdit,
    CompletionItem,
    CompletionItemKind,
    SnippetString,
    MarkdownString,
    Hover,
    EndOfLine,
    languages: {
      createDiagnosticCollection: () => ({ set: () => undefined, delete: () => undefined, dispose: () => undefined }),
      registerCodeActionsProvider: (_id: string, provider: unknown) => {
        registered.codeActions = provider;
        return disposable;
      },
      registerCompletionItemProvider: (_id: string, provider: unknown) => {
        registered.completion.push(provider);
        return disposable;
      },
      registerHoverProvider: (_id: string, provider: unknown) => {
        registered.hover = provider;
        return disposable;
      }
    },
    window: {
      createOutputChannel: () => ({ appendLine: () => undefined, dispose: () => undefined })
    },
    workspace: {
      textDocuments: [],
      onDidOpenTextDocument: () => disposable,
      onDidChangeTextDocument: () => disposable,
      onDidCloseTextDocument: () => disposable
    }
  };

  return { registered, module };
}

/**
 * Installs the stub as the resolution of `require('vscode')` for every subsequent
 * module load. Must be called before the providers are required.
 *
 * @param stub - The stub returned by {@link createVsCodeStub}.
 */
export function installVsCodeStub(stub: VsCodeStub): void {
  interface Loader {
    _load(request: string, parent: unknown, isMain: boolean): unknown;
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires -- runtime module patching
  const loader = require('module') as Loader;
  const original = loader._load.bind(loader);
  loader._load = (request: string, parent: unknown, isMain: boolean): unknown =>
    request === 'vscode' ? stub.module : original(request, parent, isMain);
}
