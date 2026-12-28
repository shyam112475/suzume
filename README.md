# Suzume — AI-Powered Windows Desktop Voice Assistant (Phases 1–4 Complete)

Suzume is a modular AI-powered Windows desktop voice assistant and software development agent built across **4 interconnected phases**.

## Environment Inspection (Current Sandbox)

- **Host OS**: Linux container (gVisor) — web preview sandbox
- **Node.js**: `v22.24.0`
- **npm**: `10.9.9`
- **Git**: `2.34.1`
- **Python**: `3.11.2` (`pip` not pre-installed in sandbox)
- **.NET SDK**: Not installed in sandbox

Because the preview container runs Linux without a Windows desktop session, Suzume delivers two cohesive layers:

1. **Live Interactive Web Console & Floating Assistant** (`src/` + `server.ts` + `server/`) — runnable immediately on port `3000` with microphone capture, animated audio waveform, Web Speech API + Gemini transcription fallback, Gemini tool calling, Neural TTS playback, multi-step Agent Tasks, persistent Memory, Coding Agent diff/rollback studio, Autonomous Scheduler, read-only Git Review, Execution Logs, System Monitor, and sandboxed file management inside `workspace_sandbox/`.
2. **Windows 11 Local Desktop Backend, Electron Shell & IDE Integrations** (`backend/` + `electron/` + `vscode-extension/` + `visual-studio-integration/` + `scripts/`) — ready to run and package directly on Windows 11 with Python 3.12+, FastAPI, SQLite, Faster-Whisper, Edge TTS, PyAutoGUI, Pywinauto, MSS screenshots, psutil, and explicit PowerShell approval gates.

## Folder Structure

```text
.
├── backend/                     # Python 3.12+ FastAPI local backend (v4.0.0)
│   ├── main.py                  # REST API routes (commands, agent, coding, IDE, git, scheduler, logs)
│   ├── config.py                # Pydantic settings
│   ├── requirements.txt         # Pinned dependencies
│   ├── models/schemas.py        # Typed Pydantic schemas
│   └── services/
│       ├── ai_service.py        # Provider-agnostic AI planner (OpenAI / Gemini)
│       ├── agent_orchestrator.py# Multi-step agent loop with approval pausing
│       ├── coding_agent.py      # Diff generation, backups, rollback, symbol indexing
│       ├── database.py          # SQLite persistence (history, approvals, settings)
│       ├── execution_logger.py  # Phase 4 SQLite execution logger
│       ├── file_system.py       # Guarded project inspection, search, reads & writes
│       ├── git_service.py       # Phase 4 read-only Git inspection service
│       ├── ide_bridge.py        # Local IDE context & diagnostics bridge
│       ├── memory_service.py    # SQLite persistent memory service
│       ├── permissions.py       # Risk scoring & dangerous command blocker
│       ├── scheduler.py         # Phase 4 background SQLite task scheduler
│       ├── task_planner.py      # Structured AI task planner
│       ├── terminal_service.py  # Allowlisted CLI runner
│       ├── voice_service.py     # Faster-Whisper STT & Edge TTS
│       ├── window_monitor.py    # Pywinauto window & psutil process detection
│       └── windows_automation.py# App launch/close, files, MSS, PyAutoGUI, PowerShell
├── electron/
│   ├── main.cjs                 # Floating Windows desktop shell + global hotkey
│   └── preload.cjs              # Secure contextBridge preload
├── vscode-extension/            # VS Code Extension (native diff & WorkspaceEdit)
├── visual-studio-integration/   # Visual Studio 2022 EnvDTE/MSBuild bridge
├── scripts/
│   ├── start_suzume.ps1         # Windows 11 bootstrap & launcher script
│   └── package_windows.ps1      # Phase 4 PyInstaller + Electron packaging script
├── server/
│   ├── agent.ts                 # Multi-step Gemini agent orchestrator
│   ├── automation.ts            # Phase 4 scheduler, read-only git, commit drafts, logs
│   ├── coding.ts                # Diff proposals, backups, rollback, symbol index, build checks
│   ├── storage.ts               # Persistent JSON state & sandbox initializer
│   └── tools.ts                 # Tool schemas, safety classifier, OS & sandbox engine
├── server.ts                    # Express server + Gemini Interactions API routes
├── src/
│   ├── App.tsx                  # Full workspace shell & live voice controller
│   ├── types/suzume.ts          # Shared TypeScript interfaces
│   └── components/
│       ├── FloatingAssistant.tsx# Compact floating assistant widget
│       ├── WaveformVisualizer.tsx# HiDPI Web Audio AnalyserNode waveform canvas
│       ├── Phase2Views.tsx      # Agent Tasks & Memory views
│       ├── Phase3Views.tsx      # Coding Agent (Edits & Diffs, Symbols, IDE & Build)
│       ├── Phase4Views.tsx      # Automation & Monitoring (Scheduler, Git, Logs)
│       └── Views.tsx            # History, Permissions, Sandbox, Package & Settings
└── workspace_sandbox/           # Safe directory containing SampleBookEWS/ C# project
```

## Windows 11 Setup & Packaging

1. **Prerequisites**: Python 3.12+, Node.js 20+, Git, and optionally .NET SDK 8+ for C# builds.
2. **Backend environment**:
   ```powershell
   cd backend
   py -3.12 -m venv ..\.venv
   ..\.venv\Scripts\activate
   pip install -r requirements.txt
   ```
3. **Configure `backend/.env`** (never commit secrets):
   ```env
   AI_PROVIDER=openai
   OPENAI_API_KEY=your_key_here
   OPENAI_MODEL=gpt-4o-mini
   TTS_VOICE=en-US-AriaNeural
   WHISPER_MODEL=base.en
   ```
4. **Launch Suzume locally**:
   ```powershell
   .\scripts\start_suzume.ps1 -InstallDeps
   ```
5. **Optional Electron floating window**:
   Install locally (`npm install -D electron`) and run `npx electron electron/main.cjs`. Press `Ctrl+Shift+Space` to toggle the floating window.
6. **Package for Windows 11 distribution**:
   ```powershell
   .\scripts\package_windows.ps1
   ```
   Produces `release\backend\suzume-backend` via PyInstaller and optionally builds the Windows installer via `electron-builder` when `electron-builder` is installed locally.

## Phase Status

- [x] **Phase 1**: Voice Assistant Foundation, Live Waveform, Floating Widget, Tool Calling, Permission Approvals, Sandbox File Engine, Python FastAPI Windows Backend, Electron Shell.
- [x] **Phase 2**: Multi-step AI Agent Orchestrator & Task Planner, Persistent Memory, Recursive Project Inspection, File Search, Safe Allowlisted Terminal Checks, Live Process & Window Detection, Sample C# ASP.NET Core project (`SampleBookEWS/`).
- [x] **Phase 3**: AI Coding Agent with targeted before/after diff preview, approval gate, and snapshot rollback; symbol & reference explorer; TypeScript & honest .NET build checks; VS Code Extension; Visual Studio 2022 C# bridge.
- [x] **Phase 4**: Autonomous Background Scheduler, Read-Only Git Review with AI-drafted conventional commit messages, Structured Execution Logs & Resource Monitor, Python Phase 4 services (`execution_logger.py`, `git_service.py`, `scheduler.py`), Windows packaging script (`scripts/package_windows.ps1`), and complete documentation.

## Security & Safety Checklist

- Sensitive/destructive tool calls (PowerShell execution, file deletion, process control, closing apps, keyboard/mouse input) require explicit **Approve / Deny** confirmation.
- Terminal execution uses an allowlist for safe read-only commands and blocks dangerous shell patterns.
- Sandbox file operations validate paths to prevent directory traversal outside `workspace_sandbox/`.
- Git integration is strictly **read-only** (`branch`, `status`, `diff --stat`, `log`); Suzume never auto-commits, rebases, or pushes.
- Scheduled background jobs are limited to non-destructive checks (`system_check`, `git_status`, `ts_check`, and goal reminders).
- API keys live exclusively in server-side environment variables and are never exposed in client UI or source files.
