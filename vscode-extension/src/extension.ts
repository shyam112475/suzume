import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import * as vscode from 'vscode';

const SUZUME_API = process.env.SUZUME_BACKEND_URL || 'http://127.0.0.1:8000';

interface ProposedPatchResponse {
  id: string;
  target_file: string;
  explanation: string;
  original_snippet: string;
  proposed_snippet: string;
}

async function postJson<T>(endpoint: string, body: unknown): Promise<T> {
  const res = await fetch(`${SUZUME_API}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Suzume backend returned ${res.status}: ${await res.text()}`);
  }
  return (await res.json()) as T;
}

function collectDiagnosticsSummary() {
  const all = vscode.languages.getDiagnostics();
  const items: Array<{ file: string; line: number; severity: string; message: string }> = [];
  for (const [uri, diagnostics] of all) {
    for (const d of diagnostics.slice(0, 20)) {
      items.push({
        file: vscode.workspace.asRelativePath(uri),
        line: d.range.start.line + 1,
        severity: vscode.DiagnosticSeverity[d.severity],
        message: d.message,
      });
    }
  }
  return items.slice(0, 60);
}

export function activate(context: vscode.ExtensionContext): void {
  const syncContext = vscode.commands.registerCommand('suzume.syncContext', async () => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    const editor = vscode.window.activeTextEditor;
    const selection = editor ? editor.document.getText(editor.selection) : '';

    try {
      await postJson('/api/ide/context', {
        ide: 'vscode',
        workspace_root: folder?.uri.fsPath ?? '',
        active_file: editor ? vscode.workspace.asRelativePath(editor.document.uri) : '',
        selected_text: selection.slice(0, 6000),
        open_files: vscode.window.visibleTextEditors.map((e) =>
          vscode.workspace.asRelativePath(e.document.uri)
        ),
        diagnostics: collectDiagnosticsSummary(),
      });
      vscode.window.showInformationMessage('Suzume synced active workspace context.');
    } catch (err) {
      vscode.window.showErrorMessage(`Suzume sync failed: ${String(err)}`);
    }
  });

  const sendDiagnostics = vscode.commands.registerCommand('suzume.sendDiagnostics', async () => {
    const diagnostics = collectDiagnosticsSummary();
    try {
      await postJson('/api/ide/diagnostics', { ide: 'vscode', diagnostics });
      vscode.window.showInformationMessage(`Sent ${diagnostics.length} diagnostic(s) to Suzume.`);
    } catch (err) {
      vscode.window.showErrorMessage(`Failed to send diagnostics: ${String(err)}`);
    }
  });

  const proposeEdit = vscode.commands.registerCommand('suzume.proposeEdit', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage('Open a file before requesting a Suzume code edit.');
      return;
    }

    const instruction = await vscode.window.showInputBox({
      prompt: 'Describe the change Suzume should propose for this file',
      placeHolder: 'Add try/catch error handling and structured logging',
    });
    if (!instruction) return;

    const fullText = editor.document.getText();
    const relPath = vscode.workspace.asRelativePath(editor.document.uri);
    const selectedText = editor.document.getText(editor.selection) || fullText;

    try {
      const patch = await postJson<ProposedPatchResponse>('/api/ide/propose-edit', {
        target_file: relPath,
        instruction,
        original_content: selectedText,
      });

      const updatedContent = fullText.includes(patch.original_snippet)
        ? fullText.replace(patch.original_snippet, patch.proposed_snippet)
        : patch.proposed_snippet;

      const tmpPath = path.join(os.tmpdir(), `suzume-proposed-${path.basename(relPath)}`);
      fs.writeFileSync(tmpPath, updatedContent, 'utf-8');
      await vscode.commands.executeCommand(
        'vscode.diff',
        editor.document.uri,
        vscode.Uri.file(tmpPath),
        `Suzume Proposed Edit: ${relPath}`
      );

      const choice = await vscode.window.showInformationMessage(
        patch.explanation,
        { modal: false },
        'Apply Edit',
        'Discard'
      );

      if (choice === 'Apply Edit') {
        const edit = new vscode.WorkspaceEdit();
        const fullRange = new vscode.Range(
          editor.document.positionAt(0),
          editor.document.positionAt(fullText.length)
        );
        edit.replace(editor.document.uri, fullRange, updatedContent);
        await vscode.workspace.applyEdit(edit);
        await editor.document.save();
        vscode.window.showInformationMessage(`Applied and saved Suzume edit to ${relPath}.`);
      }
    } catch (err) {
      vscode.window.showErrorMessage(`Suzume edit proposal failed: ${String(err)}`);
    }
  });

  context.subscriptions.push(syncContext, sendDiagnostics, proposeEdit);
}

export function deactivate(): void {}
