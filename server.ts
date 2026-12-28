import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import type {
  ConversationMessage,
  DesktopPackageFile,
  MemoryCategory,
  MemoryEntry,
  PendingApprovalAction,
  SuzumeSettings,
  ToolActionRecord,
  TtsVoice,
} from './src/types/suzume';
import { runAgentTask } from './server/agent';
import {
  appendExecutionLog,
  clearExecutionLogs,
  createScheduledTask,
  draftCommitMessage,
  executeScheduledTaskById,
  inspectGitStatus,
  loadExecutionLogs,
  loadScheduledTasks,
  saveScheduledTasks,
  startBackgroundScheduler,
} from './server/automation';
import {
  applyCodePatch,
  extractProjectSymbols,
  findSymbolReferences,
  generateCodePatchProposal,
  listProjectFiles,
  loadCodePatches,
  rejectCodePatch,
  rollbackCodePatch,
  runBuildCheck,
} from './server/coding';
import {
  DEFAULT_SETTINGS,
  appendMessage,
  appendToolHistory,
  clearHistory,
  deleteMemory,
  ensureDirectories,
  loadState,
  saveState,
  upsertMemory,
} from './server/storage';
import {
  SUZUME_PHASE2_TOOLS,
  classifyToolAction,
  executeToolAction,
  getSystemSnapshot,
  listHostProcesses,
  listSandboxEntries,
  resolveSandboxPath,
} from './server/tools';

const app = express();
app.use(express.json({ limit: '15mb' }));

// Shared server-side Gemini client (defaults)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta client for speech transcription & TTS
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const ALLOWED_VOICES: ReadonlySet<string> = new Set<TtsVoice>([
  'Kore',
  'Puck',
  'Zephyr',
  'Charon',
  'Fenrir',
]);

function buildSystemInstruction(settings: SuzumeSettings, memories: MemoryEntry[]): string {
  const sys = getSystemSnapshot();
  const memorySummary =
    memories.length > 0
      ? memories
          .slice(0, 15)
          .map((m) => `- [${m.category}] ${m.key}: ${m.value}`)
          .join('\n')
      : 'None stored yet.';
  return [
    `You are Suzume, an intelligent, calm, concise Windows 11 desktop voice assistant (Phase 2 Agent).`,
    `Your responses will often be read aloud via text-to-speech, so keep them crisp, natural, and free of excessive markdown symbols.`,
    `Always use the provided tools when the user asks to inspect project structure, search files, read documents, check developer tools, manage files/folders, inspect processes/windows, remember facts, open apps/websites, capture screenshots, or run PowerShell.`,
    `Be strictly honest about execution environment: this live console currently runs in a "${sys.runningMode}" host (${sys.platform}). Real OS info, process inspection, recursive search/reading inside workspace_sandbox, and safe allowlisted CLI checks execute directly; Windows GUI launches, PyAutoGUI inputs, and PowerShell commands are validated and queued for the local Python FastAPI agent.`,
    `Security rules: Never suggest bypassing approvals. Never execute destructive shell commands without explaining the exact risk.`,
    `Configured wake word: "${settings.wakeWord}". Project root hint: "${settings.projectRootHint}".`,
    `Persistent user & project memories:\n${memorySummary}`,
  ].join(' ');
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// Helper: safely collect text from Gemini error objects
function extractErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(raw)) {
    return {
      status: 403,
      message: 'Please check your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(raw)) {
    return {
      status: 429,
      message: 'Gemini API rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  return { status: 500, message: raw || 'Unexpected server error.' };
}

// State endpoints
app.get('/api/state', (_req, res) => {
  const state = loadState();
  res.json(state);
});

app.get('/api/system', (_req, res) => {
  res.json(getSystemSnapshot());
});

app.post('/api/settings', (req, res) => {
  const state = loadState();
  const incoming = req.body as Partial<SuzumeSettings>;
  const nextSettings: SuzumeSettings = {
    ...DEFAULT_SETTINGS,
    ...state.settings,
    ...incoming,
    requireApproval: {
      ...DEFAULT_SETTINGS.requireApproval,
      ...state.settings.requireApproval,
      ...(incoming.requireApproval ?? {}),
    },
  };
  if (!ALLOWED_VOICES.has(nextSettings.ttsVoice)) {
    nextSettings.ttsVoice = 'Kore';
  }
  const next = { ...state, settings: nextSettings };
  saveState(next);
  res.json(next.settings);
});

app.post('/api/history/clear', (_req, res) => {
  const state = loadState();
  const next = clearHistory(state);
  res.json(next);
});

// Sandbox file inspection & basic management endpoints
app.get('/api/sandbox', (req, res) => {
  try {
    const rel = String(req.query.path ?? '.');
    const target = resolveSandboxPath(rel);
    if (!fs.existsSync(target)) {
      res.status(404).json({ error: 'Path not found.' });
      return;
    }
    const stat = fs.statSync(target);
    if (stat.isFile()) {
      res.json({
        kind: 'file',
        path: rel,
        content: fs.readFileSync(target, 'utf-8').slice(0, 16000),
      });
      return;
    }
    res.json({
      kind: 'folder',
      path: rel,
      entries: listSandboxEntries(target),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid path' });
  }
});

app.post('/api/sandbox/folder', (req, res) => {
  try {
    const rel = String(req.body?.name ?? '').trim();
    if (!rel) {
      res.status(400).json({ error: 'Folder name is required.' });
      return;
    }
    const target = resolveSandboxPath(rel);
    fs.mkdirSync(target, { recursive: true });
    res.json({ ok: true, entries: listSandboxEntries() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create folder.' });
  }
});

app.post('/api/sandbox/file', (req, res) => {
  try {
    const rel = String(req.body?.name ?? '').trim();
    const content = String(req.body?.content ?? '');
    if (!rel) {
      res.status(400).json({ error: 'File name is required.' });
      return;
    }
    const target = resolveSandboxPath(rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf-8');
    res.json({ ok: true, entries: listSandboxEntries() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save file.' });
  }
});

app.delete('/api/sandbox', (req, res) => {
  try {
    const rel = String(req.query.path ?? '').trim();
    if (!rel || rel === '.') {
      res.status(400).json({ error: 'Cannot delete sandbox root.' });
      return;
    }
    const target = resolveSandboxPath(rel);
    if (!fs.existsSync(target)) {
      res.status(404).json({ error: 'Entry not found.' });
      return;
    }
    fs.rmSync(target, { recursive: true, force: false });
    res.json({ ok: true, entries: listSandboxEntries() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete entry.' });
  }
});

// Phase 2 Processes, Persistent Memory, and Multi-step Agent Task endpoints
app.get('/api/processes', (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit ?? 20), 1), 40);
  res.json({
    processes: listHostProcesses(limit),
    runningMode: process.platform === 'win32' ? 'windows-local' : 'web-sandbox',
  });
});

app.get('/api/memories', (_req, res) => {
  res.json({ memories: loadState().memories });
});

app.post('/api/memories', (req, res) => {
  const key = String(req.body?.key ?? '').trim().slice(0, 80);
  const value = String(req.body?.value ?? '').trim().slice(0, 800);
  const catRaw = String(req.body?.category ?? 'note');
  const category: MemoryCategory =
    catRaw === 'preference' || catRaw === 'project' || catRaw === 'environment' ? catRaw : 'note';
  if (!key || !value) {
    res.status(400).json({ error: 'Memory key and value are required.' });
    return;
  }
  const now = new Date().toISOString();
  const state = upsertMemory(loadState(), {
    id: req.body?.id ? String(req.body.id) : makeId('mem'),
    key,
    value,
    category,
    source: 'user',
    createdAt: now,
    updatedAt: now,
  });
  res.json({ memories: state.memories });
});

app.delete('/api/memories/:id', (req, res) => {
  const state = deleteMemory(loadState(), req.params.id);
  res.json({ memories: state.memories });
});

app.get('/api/tasks', (_req, res) => {
  res.json({ tasks: loadState().tasks });
});

app.post('/api/tasks/run', async (req, res) => {
  const goal = String(req.body?.goal ?? '').trim();
  if (!goal) {
    res.status(400).json({ error: 'Task goal is required.' });
    return;
  }
  const state = loadState();
  try {
    const result = await runAgentTask(ai, goal, state.settings);
    const updated = loadState();
    res.json({
      task: result.task,
      tasks: updated.tasks,
      pendingApprovals: updated.pendingApprovals,
      commandHistory: updated.commandHistory,
      memories: updated.memories,
      systemSnapshot: getSystemSnapshot(),
    });
  } catch (err) {
    const info = extractErrorMessage(err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/tasks/:id/cancel', (req, res) => {
  const state = loadState();
  const tasks = state.tasks.map((t) =>
    t.id === req.params.id && (t.status === 'running' || t.status === 'planning' || t.status === 'awaiting_approval')
      ? {
          ...t,
          status: 'cancelled' as const,
          updatedAt: new Date().toISOString(),
          steps: t.steps.map((s) =>
            s.status === 'pending' || s.status === 'running' || s.status === 'awaiting_approval'
              ? { ...s, status: 'cancelled' as const }
              : s
          ),
        }
      : t
  );
  saveState({ ...state, tasks });
  res.json({ tasks });
});

// Phase 3 Coding Agent, Diff Review, Symbols, References & Build Check routes
app.get('/api/coding/overview', (_req, res) => {
  res.json({
    files: listProjectFiles('.'),
    symbols: extractProjectSymbols(),
    patches: loadCodePatches(),
  });
});

app.post('/api/coding/propose', async (req, res) => {
  const request = String(req.body?.request ?? '').trim();
  const targetFileHint = req.body?.targetFile ? String(req.body.targetFile).trim() : undefined;
  if (!request) {
    res.status(400).json({ error: 'Coding request is required.' });
    return;
  }
  try {
    const state = loadState();
    const patch = await generateCodePatchProposal(
      ai,
      request,
      targetFileHint,
      state.settings.aiModel || 'gemini-helium'
    );
    res.json({ patch, patches: loadCodePatches() });
  } catch (err) {
    const info = extractErrorMessage(err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/coding/patches/:id/apply', (req, res) => {
  try {
    const result = applyCodePatch(req.params.id);
    res.json({ ...result, files: listProjectFiles('.'), symbols: extractProjectSymbols() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to apply patch.' });
  }
});

app.post('/api/coding/patches/:id/reject', (req, res) => {
  try {
    const result = rejectCodePatch(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to reject patch.' });
  }
});

app.post('/api/coding/patches/:id/rollback', (req, res) => {
  try {
    const result = rollbackCodePatch(req.params.id);
    res.json({ ...result, files: listProjectFiles('.'), symbols: extractProjectSymbols() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to rollback patch.' });
  }
});

app.get('/api/coding/references', (req, res) => {
  const symbol = String(req.query.symbol ?? '').trim();
  if (!symbol) {
    res.status(400).json({ error: 'Symbol query parameter is required.' });
    return;
  }
  res.json({ symbol, references: findSymbolReferences(symbol) });
});

app.post('/api/coding/build', (req, res) => {
  const kind = req.body?.kind === 'dotnet' ? 'dotnet' : 'typescript';
  res.json({ result: runBuildCheck(kind) });
});

// Phase 4: Autonomous Scheduler, Git Review, Execution Logs & System Monitoring
app.get('/api/automation/overview', (_req, res) => {
  res.json({
    tasks: loadScheduledTasks(),
    logs: loadExecutionLogs(),
    git: inspectGitStatus(),
    system: getSystemSnapshot(),
    topProcesses: listHostProcesses(8),
  });
});

app.post('/api/scheduler', (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const kind = req.body?.kind;
  const payload = typeof req.body?.payload === 'string' ? req.body.payload.trim() : '';
  const intervalMinutes = Number(req.body?.intervalMinutes ?? 15);
  const allowedKinds = new Set(['system_check', 'git_status', 'ts_check', 'agent_goal']);
  if (!name || !allowedKinds.has(kind)) {
    res.status(400).json({ error: 'Valid task name and kind are required.' });
    return;
  }
  const tasks = createScheduledTask({
    name,
    kind,
    payload: payload || name,
    intervalMinutes,
  });
  res.json({ tasks, logs: loadExecutionLogs() });
});

app.post('/api/scheduler/:id/toggle', (req, res) => {
  const tasks = loadScheduledTasks();
  const idx = tasks.findIndex((t) => t.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Scheduled task not found.' });
    return;
  }
  const nextEnabled = !tasks[idx].enabled;
  tasks[idx] = {
    ...tasks[idx],
    enabled: nextEnabled,
    nextRunAt: new Date(Date.now() + tasks[idx].intervalMinutes * 60_000).toISOString(),
  };
  saveScheduledTasks(tasks);
  appendExecutionLog(
    'task',
    'scheduler',
    `${nextEnabled ? 'Enabled' : 'Paused'} scheduled task "${tasks[idx].name}".`
  );
  res.json({ tasks, logs: loadExecutionLogs() });
});

app.post('/api/scheduler/:id/run', (req, res) => {
  try {
    const result = executeScheduledTaskById(req.params.id);
    res.json({ ...result, logs: loadExecutionLogs() });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Scheduled task not found.' });
  }
});

app.delete('/api/scheduler/:id', (req, res) => {
  const existing = loadScheduledTasks();
  const target = existing.find((t) => t.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Scheduled task not found.' });
    return;
  }
  const remaining = existing.filter((t) => t.id !== req.params.id);
  saveScheduledTasks(remaining);
  appendExecutionLog('info', 'scheduler', `Removed scheduled task "${target.name}".`);
  res.json({ tasks: remaining, logs: loadExecutionLogs() });
});

app.get('/api/git/status', (_req, res) => {
  res.json({ git: inspectGitStatus() });
});

app.post('/api/git/draft-commit', async (_req, res) => {
  try {
    const currentState = loadState();
    const result = await draftCommitMessage(ai, currentState.settings.aiModel || 'gemini-helium');
    res.json(result);
  } catch (err) {
    appendExecutionLog('error', 'git', 'Failed to draft commit message.', err instanceof Error ? err.message : String(err));
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to generate commit message draft.',
    });
  }
});

app.get('/api/logs', (_req, res) => {
  res.json({ logs: loadExecutionLogs() });
});

app.post('/api/logs/clear', (_req, res) => {
  clearExecutionLogs();
  res.json({ logs: [] });
});

// Phase 1–4 package browser
app.get('/api/desktop-package', (_req, res) => {
  const candidates: Array<{ path: string; language: string; description: string }> = [
    { path: 'README.md', language: 'markdown', description: 'Phase 1–4 complete architecture, Windows 11 setup, security checklist, and packaging.' },
    { path: 'backend/requirements.txt', language: 'text', description: 'Pinned Python 3.12+ dependencies for FastAPI, Whisper, Edge TTS, and Windows automation.' },
    { path: 'backend/main.py', language: 'python', description: 'FastAPI local server exposing command, agent, memory, coding, IDE bridge, voice, and system routes.' },
    { path: 'backend/config.py', language: 'python', description: 'Pydantic settings loader for environment variables and local storage paths.' },
    { path: 'backend/models/schemas.py', language: 'python', description: 'Typed Pydantic request, response, agent task, memory, and permission schemas.' },
    { path: 'backend/services/database.py', language: 'python', description: 'SQLite persistence service for history, memories, tasks, and approval audit logs.' },
    { path: 'backend/services/memory_service.py', language: 'python', description: 'Phase 2 persistent SQLite memory service for preferences, projects, and notes.' },
    { path: 'backend/services/file_system.py', language: 'python', description: 'Phase 2 recursive project inspection, content search, document reading, and guarded writes.' },
    { path: 'backend/services/terminal_service.py', language: 'python', description: 'Phase 2 allowlisted terminal command runner (dotnet, git, node, python) with safety checks.' },
    { path: 'backend/services/window_monitor.py', language: 'python', description: 'Phase 2 active window detector (Pywinauto) and psutil process inspection.' },
    { path: 'backend/services/task_planner.py', language: 'python', description: 'Phase 2 AI task planner generating structured multi-step execution plans.' },
    { path: 'backend/services/agent_orchestrator.py', language: 'python', description: 'Phase 2 multi-step agent loop with tool dispatch, error recovery, and approval pausing.' },
    { path: 'backend/services/coding_agent.py', language: 'python', description: 'Phase 3 diff generator, targeted patch applier, rollback backups, symbol indexing, and .NET build/test.' },
    { path: 'backend/services/ide_bridge.py', language: 'python', description: 'Phase 3 local IDE bridge storing active workspace, open files, selection, and diagnostics.' },
    { path: 'vscode-extension/package.json', language: 'json', description: 'Phase 3 VS Code Extension manifest with Suzume coding commands.' },
    { path: 'vscode-extension/src/extension.ts', language: 'typescript', description: 'Phase 3 VS Code Extension using native diff preview, diagnostics, selection, and WorkspaceEdit.' },
    { path: 'vscode-extension/tsconfig.json', language: 'json', description: 'TypeScript configuration for compiling the VS Code Extension.' },
    { path: 'vscode-extension/README.md', language: 'markdown', description: 'Build and installation guide for the Suzume VS Code Extension.' },
    { path: 'visual-studio-integration/SuzumeVsBridge.cs', language: 'csharp', description: 'Phase 3 Microsoft Visual Studio EnvDTE/MSBuild bridge for solutions, diagnostics, and builds.' },
    { path: 'visual-studio-integration/README.md', language: 'markdown', description: 'Visual Studio 2022 extensibility setup and bridge instructions.' },
    { path: 'backend/services/permissions.py', language: 'python', description: 'Security gatekeeper blocking dangerous commands and enforcing explicit approvals.' },
    { path: 'backend/services/windows_automation.py', language: 'python', description: 'Windows 11 launcher, PowerShell runner, PyAutoGUI input, MSS screenshots, and psutil inspection.' },
    { path: 'backend/services/voice_service.py', language: 'python', description: 'Faster-Whisper speech-to-text and Edge TTS synthesis service.' },
    { path: 'backend/services/ai_service.py', language: 'python', description: 'Provider-agnostic AI command parser supporting OpenAI or Gemini.' },
    { path: 'backend/services/execution_logger.py', language: 'python', description: 'Phase 4 SQLite execution logger tracking tasks, approvals, warnings, and errors.' },
    { path: 'backend/services/git_service.py', language: 'python', description: 'Phase 4 read-only Git inspection service for branch status, diffs, and commit history.' },
    { path: 'backend/services/scheduler.py', language: 'python', description: 'Phase 4 background SQLite task scheduler supporting periodic health and repository checks.' },
    { path: 'electron/main.cjs', language: 'javascript', description: 'Electron desktop shell creating a floating always-on-top Suzume assistant window.' },
    { path: 'electron/preload.cjs', language: 'javascript', description: 'Secure contextBridge preload script exposing minimal window controls.' },
    { path: 'scripts/start_suzume.ps1', language: 'powershell', description: 'Windows 11 startup script launching the Python backend and desktop interface.' },
    { path: 'scripts/package_windows.ps1', language: 'powershell', description: 'Phase 4 Windows 11 packaging script using PyInstaller and Electron build tooling.' },
  ];

  const files: DesktopPackageFile[] = [];
  for (const item of candidates) {
    const absPath = path.resolve(process.cwd(), item.path);
    if (fs.existsSync(absPath)) {
      files.push({
        ...item,
        content: fs.readFileSync(absPath, 'utf-8'),
      });
    }
  }
  res.json({ files });
});

// Speech-to-text transcription using Gemini 3.5 Transcribe
app.post('/api/voice/transcribe', async (req, res) => {
  try {
    const audioBase64 = String(req.body?.audioBase64 ?? '').trim();
    const mimeType = String(req.body?.mimeType ?? 'audio/webm').trim();
    if (!audioBase64) {
      res.status(400).json({ error: 'Audio payload is required.' });
      return;
    }

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: audioBase64,
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: 'Transcribe this spoken voice command accurately into plain text. Do not add quotes or commentary.',
        },
      ],
      store: false,
    });

    const text = (interaction.output_text ?? '').trim();
    res.json({ text });
  } catch (err) {
    const info = extractErrorMessage(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Text-to-Speech using Gemini 3.8 Flash Lite TTS
app.post('/api/voice/tts', async (req, res) => {
  try {
    const text = String(req.body?.text ?? '').trim().slice(0, 1200);
    const requestedVoice = String(req.body?.voice ?? 'Kore');
    const voice = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';

    if (!text) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Calm, crisp, friendly desktop assistant voice',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'en-US',
            voice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'No audio data returned by TTS model.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
    });
  } catch (err) {
    const info = extractErrorMessage(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Core natural language command & dynamic function-calling endpoint
app.post('/api/command', async (req, res) => {
  const prompt = String(req.body?.prompt ?? '').trim();
  const source: 'voice' | 'text' = req.body?.source === 'voice' ? 'voice' : 'text';

  if (!prompt) {
    res.status(400).json({ error: 'Command text cannot be empty.' });
    return;
  }

  let state = loadState();
  const now = new Date().toISOString();
  const userMessage: ConversationMessage = {
    id: makeId('msg-u'),
    role: 'user',
    text: prompt,
    source,
    timestamp: now,
  };
  state = appendMessage(state, userMessage);

  // Fast-path for simple unambiguous app launch commands (runs in milliseconds locally)
  const instantOpenMatch = /^(?:hey\s+suzume[,.\s]+|suzume[,.\s]+)?(?:please\s+)?(?:open|launch|start)\s+(notepad|calculator|calc|explorer|file explorer|chrome|google chrome|edge|microsoft edge|terminal|windows terminal|powershell|vs code|vscode|visual studio)\.?$/i.exec(prompt);
  if (instantOpenMatch) {
    const rawApp = instantOpenMatch[1].trim();
    const args = { app_name: rawApp };
    const classification = classifyToolAction('open_application', args, state.settings.requireApproval);
    const assistantMsgId = makeId('msg-a');
    const actionId = makeId('act');

    if (classification.requiresApproval) {
      const pendingRecord: PendingApprovalAction = {
        id: actionId,
        callId: makeId('call'),
        toolName: 'open_application',
        arguments: args,
        riskLevel: classification.riskLevel,
        summary: classification.summary,
        windowsCommand: classification.windowsCommand,
        status: 'awaiting_approval',
        result: 'Paused waiting for explicit user approval before executing.',
        createdAt: new Date().toISOString(),
        messageId: assistantMsgId,
        userPrompt: prompt,
      };
      const assistantMessage: ConversationMessage = {
        id: assistantMsgId,
        role: 'assistant',
        text: `Please approve "${classification.summary}" before I run it.`,
        source: 'text',
        timestamp: new Date().toISOString(),
        actions: [pendingRecord],
      };
      state = appendMessage(state, assistantMessage);
      state = appendToolHistory(state, [pendingRecord]);
      state = { ...state, pendingApprovals: [pendingRecord, ...state.pendingApprovals] };
      saveState(state);
      res.json({
        userMessage,
        assistantMessage,
        pendingApprovals: state.pendingApprovals,
        commandHistory: state.commandHistory,
        systemSnapshot: getSystemSnapshot(),
      });
      return;
    }

    const outcome = executeToolAction('open_application', args, state.settings);
    const record: ToolActionRecord = {
      id: actionId,
      callId: makeId('call'),
      toolName: 'open_application',
      arguments: args,
      riskLevel: classification.riskLevel,
      summary: classification.summary,
      windowsCommand: classification.windowsCommand,
      status: outcome.status,
      result: outcome.result,
      createdAt: new Date().toISOString(),
      resolvedAt: new Date().toISOString(),
    };
    const replyText =
      outcome.status === 'completed'
        ? `Opened ${rawApp}.`
        : outcome.result;
    const assistantMessage: ConversationMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: replyText,
      source: 'text',
      timestamp: new Date().toISOString(),
      actions: [record],
    };
    state = appendMessage(state, assistantMessage);
    state = appendToolHistory(state, [record]);
    res.json({
      userMessage,
      assistantMessage,
      pendingApprovals: state.pendingApprovals,
      commandHistory: state.commandHistory,
      systemSnapshot: getSystemSnapshot(),
    });
    return;
  }

  // Build concise recent conversation context so follow-ups work naturally
  const recentHistory = state.messages
    .slice(-8, -1)
    .map((m) => `${m.role === 'user' ? 'User' : 'Suzume'}: ${m.text}`)
    .join('\n');

  const contextualPrompt = recentHistory
    ? `Recent conversation context:\n${recentHistory}\n\nCurrent user command: ${prompt}`
    : prompt;

  try {
    const model = state.settings.aiModel || 'gemini-helium';
    const systemInstruction = buildSystemInstruction(state.settings, state.memories);

    const interaction1 = await ai.interactions.create({
      model,
      input: contextualPrompt,
      system_instruction: systemInstruction,
      tools: SUZUME_PHASE2_TOOLS,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const functionCalls = (interaction1.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> =>
        step.type === 'function_call'
    );

    const actions: ToolActionRecord[] = [];
    const newPending: PendingApprovalAction[] = [];
    const assistantMsgId = makeId('msg-a');

    if (functionCalls.length > 0) {
      const DIRECT_TOOLS = new Set([
        'open_application',
        'close_application',
        'open_website',
        'take_screenshot',
        'keyboard_mouse_action',
        'run_powershell_command',
        'save_memory',
      ]);

      const resultSteps = functionCalls.map((call) => {
        const args = (call.arguments ?? {}) as Record<string, unknown>;
        const classification = classifyToolAction(
          call.name,
          args,
          state.settings.requireApproval
        );

        const actionId = makeId('act');
        if (classification.requiresApproval) {
          const pendingRecord: PendingApprovalAction = {
            id: actionId,
            callId: call.id,
            toolName: call.name,
            arguments: args,
            riskLevel: classification.riskLevel,
            summary: classification.summary,
            windowsCommand: classification.windowsCommand,
            status: 'awaiting_approval',
            result: 'Paused waiting for explicit user approval before executing.',
            createdAt: new Date().toISOString(),
            messageId: assistantMsgId,
            userPrompt: prompt,
          };
          actions.push(pendingRecord);
          newPending.push(pendingRecord);
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({
              status: 'awaiting_approval',
              summary: classification.summary,
              note: 'Explain clearly to the user that this action requires their explicit approval via the Approve button before it runs.',
            }),
          };
        }

        const outcome = executeToolAction(call.name, args, state.settings);
        const record: ToolActionRecord = {
          id: actionId,
          callId: call.id,
          toolName: call.name,
          arguments: args,
          riskLevel: classification.riskLevel,
          summary: classification.summary,
          windowsCommand: classification.windowsCommand,
          status: outcome.status,
          result: outcome.result,
          createdAt: new Date().toISOString(),
          resolvedAt: new Date().toISOString(),
        };
        actions.push(record);
        return {
          type: 'function_result' as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(outcome),
        };
      });

      const needsAiSummary = functionCalls.some((call) => {
        const args = (call.arguments ?? {}) as Record<string, unknown>;
        const isDirectWrite =
          call.name === 'manage_file_or_folder' &&
          (args.operation === 'create_folder' || args.operation === 'write_file' || args.operation === 'delete_entry');
        const wasApproval = actions.some((a) => a.callId === call.id && a.status === 'awaiting_approval');
        return !wasApproval && !DIRECT_TOOLS.has(call.name) && !isDirectWrite;
      });

      let replyText = '';
      if (needsAiSummary) {
        // Stateless continuation preserving turn 1 steps & thought signatures
        const interaction2 = await ai.interactions.create({
          model,
          input: [
            { type: 'user_input', content: [{ type: 'text', text: contextualPrompt }] },
            ...(interaction1.steps ?? []),
            ...resultSteps,
          ],
          system_instruction: systemInstruction,
          tools: SUZUME_PHASE2_TOOLS,
          generation_config: { thinking_level: 'low' },
          store: false,
        });
        replyText = (interaction2.output_text ?? '').trim();
      } else {
        // Fast direct response without extra LLM round-trip
        replyText = actions
          .map((a) =>
            a.status === 'awaiting_approval'
              ? `Approval needed: ${a.summary}.`
              : a.result || a.summary
          )
          .join(' ');
      }

      replyText =
        replyText ||
        (newPending.length > 0
          ? `I prepared ${newPending.length} action(s) that require your approval before proceeding.`
          : 'Done.');

      const assistantMessage: ConversationMessage = {
        id: assistantMsgId,
        role: 'assistant',
        text: replyText,
        source: 'text',
        timestamp: new Date().toISOString(),
        actions,
      };

      state = appendMessage(state, assistantMessage);
      state = appendToolHistory(state, actions);
      if (newPending.length > 0) {
        state = {
          ...state,
          pendingApprovals: [...newPending, ...state.pendingApprovals],
        };
        saveState(state);
      }

      res.json({
        userMessage,
        assistantMessage,
        pendingApprovals: state.pendingApprovals,
        commandHistory: state.commandHistory,
        systemSnapshot: getSystemSnapshot(),
      });
      return;
    }

    const replyText =
      (interaction1.output_text ?? '').trim() ||
      'I heard you, but could not generate a response. Please try rephrasing.';

    const assistantMessage: ConversationMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: replyText,
      source: 'text',
      timestamp: new Date().toISOString(),
    };

    state = appendMessage(state, assistantMessage);
    res.json({
      userMessage,
      assistantMessage,
      pendingApprovals: state.pendingApprovals,
      commandHistory: state.commandHistory,
      systemSnapshot: getSystemSnapshot(),
    });
  } catch (err) {
    const info = extractErrorMessage(err);
    const errorMessage: ConversationMessage = {
      id: makeId('msg-e'),
      role: 'system',
      text: info.message,
      source: 'text',
      timestamp: new Date().toISOString(),
      error: info.message,
    };
    state = appendMessage(state, errorMessage);
    res.status(info.status).json({
      error: info.message,
      userMessage,
      errorMessage,
    });
  }
});

// Explicit Approval / Denial endpoint for sensitive actions
app.post('/api/approvals/:id', (req, res) => {
  const actionId = req.params.id;
  const decision = req.body?.decision === 'approve' ? 'approve' : 'deny';
  let state = loadState();
  const pending = state.pendingApprovals.find((item) => item.id === actionId);

  if (!pending) {
    res.status(404).json({ error: 'Pending approval action not found.' });
    return;
  }

  const resolvedAt = new Date().toISOString();
  let updatedRecord: ToolActionRecord;

  if (decision === 'approve') {
    const outcome = executeToolAction(pending.toolName, pending.arguments, state.settings);
    updatedRecord = {
      ...pending,
      status: outcome.status === 'completed' ? 'approved_executed' : outcome.status,
      result: outcome.result,
      resolvedAt,
    };
  } else {
    updatedRecord = {
      ...pending,
      status: 'denied',
      result: 'Denied by user. No command or file modification was executed.',
      resolvedAt,
    };
  }

  const remainingApprovals = state.pendingApprovals.filter((item) => item.id !== actionId);
  const updatedHistory = state.commandHistory.map((item) =>
    item.id === actionId ? updatedRecord : item
  );
  const updatedMessages = state.messages.map((msg) => {
    if (!msg.actions) return msg;
    return {
      ...msg,
      actions: msg.actions.map((act) => (act.id === actionId ? updatedRecord : act)),
    };
  });

  const updatedTasks = state.tasks.map((task) => {
    if (task.id !== pending.taskId) return task;
    const steps = task.steps.map((step) =>
      step.actionId === actionId
        ? {
            ...step,
            status:
              decision === 'deny'
                ? ('cancelled' as const)
                : updatedRecord.status === 'queued_windows'
                  ? ('queued_windows' as const)
                  : updatedRecord.status === 'failed'
                    ? ('failed' as const)
                    : ('completed' as const),
            output: updatedRecord.result,
            finishedAt: resolvedAt,
          }
        : step
    );
    const hasPending = steps.some((s) => s.status === 'awaiting_approval');
    return {
      ...task,
      steps,
      status: hasPending
        ? ('awaiting_approval' as const)
        : decision === 'deny'
          ? ('cancelled' as const)
          : ('completed' as const),
      updatedAt: resolvedAt,
    };
  });

  const summaryMessage: ConversationMessage = {
    id: makeId('msg-sys'),
    role: 'assistant',
    text:
      decision === 'approve'
        ? `Approved: ${updatedRecord.summary}. ${updatedRecord.result ?? ''}`
        : `Cancelled: ${updatedRecord.summary}. Nothing was executed.`,
    source: 'text',
    timestamp: resolvedAt,
    actions: [updatedRecord],
  };

  state = {
    ...state,
    pendingApprovals: remainingApprovals,
    commandHistory: updatedHistory,
    messages: [...updatedMessages, summaryMessage],
    tasks: updatedTasks,
  };
  saveState(state);
  appendExecutionLog(
    'approval',
    'permissions',
    `${decision === 'approve' ? 'Approved' : 'Denied'}: ${updatedRecord.summary}`,
    updatedRecord.result
  );

  res.json({
    resolvedAction: updatedRecord,
    summaryMessage,
    pendingApprovals: state.pendingApprovals,
    commandHistory: state.commandHistory,
    tasks: state.tasks,
    memories: state.memories,
    systemSnapshot: getSystemSnapshot(),
  });
});

async function startServer() {
  ensureDirectories();
  startBackgroundScheduler();
  appendExecutionLog('info', 'server', 'Suzume Phase 4 server started.');
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Suzume server listening on http://localhost:${port}`);
  });
}

void startServer();
