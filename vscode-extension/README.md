# Suzume VS Code Extension (Phase 3)

## Build & Run Locally

```bash
cd vscode-extension
npm install
npm run compile
```

Open `vscode-extension/` in VS Code and press **F5** to launch the Extension Development Host.

## Available Commands

- **Suzume: Sync Active Workspace & Selection** — sends workspace root, active file, selection, open tabs, and compiler diagnostics to `http://127.0.0.1:8000/api/ide/context`.
- **Suzume: Send Workspace Diagnostics** — pushes active language-server errors/warnings to Suzume.
- **Suzume: Propose Code Edit with Diff Preview** — requests a targeted change, opens native `vscode.diff` side-by-side preview, and only applies via `WorkspaceEdit` after explicit approval.
