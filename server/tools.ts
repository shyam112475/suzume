import { execSync, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  ExecutionStatus,
  MemoryCategory,
  PermissionPolicy,
  ProcessEntry,
  SuzumeSettings,
  SystemSnapshot,
  ToolRiskLevel,
} from '../src/types/suzume';
import { SANDBOX_ROOT, deleteMemory, ensureDirectories, loadState, upsertMemory } from './storage';

export interface ToolDeclaration {
  type: 'function';
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required: string[];
  };
}

export const SUZUME_PHASE2_TOOLS: ToolDeclaration[] = [
  {
    type: 'function',
    name: 'get_system_info',
    description:
      'Read current operating system details, CPU count, memory usage, uptime, host name, and available development tool versions including .NET, Node, Python, and Git.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    type: 'function',
    name: 'list_running_apps',
    description: 'Inspect currently running processes or applications with CPU and memory usage.',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Maximum number of processes to return (default 15).' },
      },
      required: [],
    },
  },
  {
    type: 'function',
    name: 'detect_windows',
    description:
      'Detect open application windows and active desktop foreground context (uses real process inspection in sandbox; Pywinauto window titles on Windows 11).',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    type: 'function',
    name: 'manage_process',
    description: 'Inspect or propose terminating a specific process by name or PID. Terminating always requires approval.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'Process action.', enum: ['inspect', 'terminate'] },
        target: { type: 'string', description: 'Process name or numeric PID.' },
      },
      required: ['action', 'target'],
    },
  },
  {
    type: 'function',
    name: 'inspect_project_structure',
    description:
      'Recursively read the folder and file tree of a directory inside workspace_sandbox (for example "SampleBookEWS" or ".").',
    parameters: {
      type: 'object',
      properties: {
        relative_path: {
          type: 'string',
          description: 'Relative path inside workspace_sandbox (default ".").',
        },
        max_depth: {
          type: 'number',
          description: 'Maximum recursion depth (1 to 6, default 4).',
        },
      },
      required: [],
    },
  },
  {
    type: 'function',
    name: 'search_files',
    description:
      'Search recursively across workspace_sandbox files by filename pattern/extension and/or text/regex content (e.g. find all .cs files containing SELECT or SQL queries).',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Case-insensitive text or regex pattern to find inside file contents.',
        },
        extension: {
          type: 'string',
          description: 'Optional file extension filter like ".cs", ".ts", ".json", ".txt".',
        },
        relative_path: {
          type: 'string',
          description: 'Subfolder inside workspace_sandbox to scope the search (default ".").',
        },
      },
      required: ['query'],
    },
  },
  {
    type: 'function',
    name: 'read_document',
    description: 'Read a text/source file inside workspace_sandbox to inspect or summarize its contents.',
    parameters: {
      type: 'object',
      properties: {
        relative_path: { type: 'string', description: 'File path inside workspace_sandbox.' },
      },
      required: ['relative_path'],
    },
  },
  {
    type: 'function',
    name: 'manage_file_or_folder',
    description:
      'Create a folder, create/modify a text/source file, list directory contents, read a file, or delete an entry inside workspace_sandbox.',
    parameters: {
      type: 'object',
      properties: {
        operation: {
          type: 'string',
          description: 'File operation to perform.',
          enum: ['create_folder', 'write_file', 'read_file', 'list_files', 'delete_entry'],
        },
        relative_path: {
          type: 'string',
          description: 'Relative path inside workspace_sandbox (e.g. "EmployeeManagement/Program.cs").',
        },
        content: { type: 'string', description: 'File contents when operation is write_file.' },
      },
      required: ['operation', 'relative_path'],
    },
  },
  {
    type: 'function',
    name: 'run_terminal_command',
    description:
      'Run a safe read-only developer CLI command (allowlisted: dotnet --version, node -v, npm -v, python3 --version, git status, git branch, git log -n 5, ls, pwd). Non-allowlisted commands pause for user approval.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'CLI command to execute.' },
        reason: { type: 'string', description: 'Plain-English purpose of this command.' },
      },
      required: ['command', 'reason'],
    },
  },
  {
    type: 'function',
    name: 'save_memory',
    description:
      'Save a persistent fact, user preference, project detail, or environment note into Suzume memory so future commands remember it.',
    parameters: {
      type: 'object',
      properties: {
        key: { type: 'string', description: 'Short unique identifier (e.g. "dotnet_ready" or "bookews_repo").' },
        value: { type: 'string', description: 'Clear concise fact to remember.' },
        category: {
          type: 'string',
          description: 'Memory category.',
          enum: ['preference', 'project', 'environment', 'note'],
        },
      },
      required: ['key', 'value', 'category'],
    },
  },
  {
    type: 'function',
    name: 'recall_memory',
    description: 'Search saved persistent memories for preferences, project facts, or prior notes.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword to filter memories.' },
      },
      required: [],
    },
  },
  {
    type: 'function',
    name: 'open_application',
    description:
      'Open a desktop application on Windows (Visual Studio, VS Code, Chrome, Notepad, Terminal, File Explorer).',
    parameters: {
      type: 'object',
      properties: {
        app_name: { type: 'string', description: 'Display name or executable of the application.' },
        target_path: { type: 'string', description: 'Optional project or file path argument.' },
      },
      required: ['app_name'],
    },
  },
  {
    type: 'function',
    name: 'close_application',
    description: 'Close a running Windows application gracefully by name.',
    parameters: {
      type: 'object',
      properties: { app_name: { type: 'string', description: 'Name of the application to close.' } },
      required: ['app_name'],
    },
  },
  {
    type: 'function',
    name: 'open_website',
    description: 'Open a website URL in the default browser or specified browser.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full https:// URL to open.' },
        browser: { type: 'string', description: 'Preferred browser such as Chrome or Edge.' },
      },
      required: ['url'],
    },
  },
  {
    type: 'function',
    name: 'take_screenshot',
    description: 'Capture a screenshot of the current active window or full desktop.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', description: 'Capture scope.', enum: ['full_screen', 'active_window'] },
        save_name: { type: 'string', description: 'Optional filename.' },
      },
      required: ['scope'],
    },
  },
  {
    type: 'function',
    name: 'keyboard_mouse_action',
    description: 'Perform a basic keyboard shortcut, text typing, or mouse action via PyAutoGUI on Windows.',
    parameters: {
      type: 'object',
      properties: {
        action_type: {
          type: 'string',
          description: 'Action type.',
          enum: ['hotkey', 'type_text', 'press_key', 'click', 'scroll'],
        },
        value: { type: 'string', description: 'Shortcut keys, text, or coordinates.' },
      },
      required: ['action_type', 'value'],
    },
  },
  {
    type: 'function',
    name: 'run_powershell_command',
    description:
      'Propose a Windows PowerShell command for Windows 11. Always subject to safety checks and user approval.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Exact PowerShell command line.' },
        reason: { type: 'string', description: 'Brief explanation of why this command is needed.' },
      },
      required: ['command', 'reason'],
    },
  },
];

// Keep Phase 1 export alias intact for compatibility
export const SUZUME_PHASE1_TOOLS = SUZUME_PHASE2_TOOLS;

const DANGEROUS_COMMAND_PATTERNS = [
  /\b(format-volume|format\s+[a-z]:|diskpart|clear-disk)\b/i,
  /\b(remove-item|rm\s+-rf|del\s+\/s|rmdir\s+\/s)\b/i,
  /\b(stop-computer|restart-computer|shutdown)\b/i,
  /\b(set-executionpolicy|invoke-expression|\biex\b|downloadstring|curl\s+.*\|\s*sh)\b/i,
  /\b(reg\s+(add|delete)|new-itemproperty\s+hklm)\b/i,
  /\b(runas|start-process\s+.*-verb\s+runas)\b/i,
];

const SAFE_TERMINAL_ALLOWLIST = [
  /^dotnet\s+(--version|--info|--list-sdks|--list-runtimes)$/i,
  /^node\s+(-v|--version)$/i,
  /^npm\s+(-v|--version)$/i,
  /^python3?\s+(-V|--version)$/i,
  /^git\s+(status|branch|log\s+-n\s+\d+|--version)$/i,
  /^(pwd|ls(\s+-la?)?)$/i,
];

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.venv', '__pycache__', 'bin', 'obj']);

function safeReadVersion(cmd: string, fallback = 'Unavailable'): string {
  try {
    return execSync(cmd, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 2500 }).trim();
  } catch {
    return fallback;
  }
}

export function resolveSandboxPath(relativePath: string): string {
  ensureDirectories();
  const normalized = (relativePath || '.').replace(/^[a-zA-Z]:[\\/]/, '').replace(/^[/\\]+/, '');
  const resolved = path.resolve(SANDBOX_ROOT, normalized);
  if (!resolved.startsWith(SANDBOX_ROOT)) {
    throw new Error('Path traversal outside workspace sandbox is not allowed.');
  }
  return resolved;
}

export function listSandboxEntries(dirPath = SANDBOX_ROOT) {
  ensureDirectories();
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  return entries
    .map((entry) => {
      const fullPath = path.join(dirPath, entry.name);
      const stat = fs.statSync(fullPath);
      return {
        name: entry.name,
        type: entry.isDirectory() ? ('folder' as const) : ('file' as const),
        sizeBytes: entry.isDirectory() ? 0 : stat.size,
        modifiedAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1));
}

export function buildProjectTree(dirPath: string, depth = 0, maxDepth = 4): string[] {
  if (depth > maxDepth || !fs.existsSync(dirPath)) return [];
  const entries = fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((e) => !SKIP_DIRS.has(e.name))
    .sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));

  const lines: string[] = [];
  const indent = '  '.repeat(depth);
  for (const entry of entries.slice(0, 80)) {
    lines.push(`${indent}${entry.isDirectory() ? '▸ ' : ''}${entry.name}${entry.isDirectory() ? '/' : ''}`);
    if (entry.isDirectory()) {
      lines.push(...buildProjectTree(path.join(dirPath, entry.name), depth + 1, maxDepth));
    }
  }
  return lines;
}

export function searchSandboxFiles(
  baseDir: string,
  query: string,
  extension?: string
): Array<{ file: string; line: number; preview: string }> {
  const matches: Array<{ file: string; line: number; preview: string }> = [];
  const lowerQuery = query.toLowerCase();
  const extFilter = extension ? (extension.startsWith('.') ? extension.toLowerCase() : `.${extension.toLowerCase()}`) : '';

  let regex: RegExp | null = null;
  try {
    regex = new RegExp(query, 'i');
  } catch {
    regex = null;
  }

  function walk(current: string) {
    if (matches.length >= 60 || !fs.existsSync(current)) return;
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else {
        if (extFilter && !entry.name.toLowerCase().endsWith(extFilter)) continue;
        const stat = fs.statSync(fullPath);
        if (stat.size > 512 * 1024) continue;
        const rel = path.relative(SANDBOX_ROOT, fullPath).replace(/\\/g, '/');
        const text = fs.readFileSync(fullPath, 'utf-8');
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const hit = regex ? regex.test(line) : line.toLowerCase().includes(lowerQuery);
          if (hit) {
            matches.push({ file: rel, line: i + 1, preview: line.trim().slice(0, 140) });
            if (matches.length >= 60) return;
          }
        }
      }
    }
  }

  walk(baseDir);
  return matches;
}

export function listHostProcesses(limit = 20): ProcessEntry[] {
  const safeLimit = Math.min(Math.max(Number(limit || 20), 1), 40);
  try {
    if (process.platform === 'win32') {
      const raw = execSync(
        `powershell -NoProfile -Command "Get-Process | Sort-Object WorkingSet -Descending | Select-Object -First ${safeLimit} Id, ProcessName, MainWindowTitle | ConvertTo-Json -Compress"`,
        { encoding: 'utf-8', timeout: 3000 }
      );
      const parsed = JSON.parse(raw) as Array<{ Id: number; ProcessName: string; MainWindowTitle?: string }>;
      return (Array.isArray(parsed) ? parsed : [parsed]).map((p) => ({
        pid: p.Id,
        name: p.ProcessName,
        cpuPercent: 0,
        memoryPercent: 0,
        windowTitle: p.MainWindowTitle || undefined,
      }));
    }

    const out = execSync(`ps -eo pid,pcpu,pmem,comm --sort=-pmem | tail -n +2 | head -n ${safeLimit}`, {
      encoding: 'utf-8',
      timeout: 3000,
    });
    return out
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const parts = line.trim().split(/\s+/);
        return {
          pid: Number(parts[0]) || 0,
          cpuPercent: Number(parts[1]) || 0,
          memoryPercent: Number(parts[2]) || 0,
          name: parts.slice(3).join(' ') || 'process',
        };
      });
  } catch {
    return [
      {
        pid: process.pid,
        name: 'node (Suzume)',
        cpuPercent: 0,
        memoryPercent: Number(((process.memoryUsage().rss / os.totalmem()) * 100).toFixed(2)),
      },
    ];
  }
}

let cachedEnvTools: { data: SystemSnapshot['environmentTools']; expiresAt: number } | null = null;

function readEnvironmentToolsCached(): SystemSnapshot['environmentTools'] {
  const now = Date.now();
  if (cachedEnvTools && cachedEnvTools.expiresAt > now) {
    return cachedEnvTools.data;
  }
  const pythonVer = safeReadVersion('python3 --version || python --version', 'Not detected');
  const pipVer = safeReadVersion('pip3 --version || pip --version', '');
  const nodeVer = safeReadVersion('node -v', process.version);
  const npmVer = safeReadVersion('npm -v', 'Unknown');
  const gitVer = safeReadVersion('git --version', 'Not detected');
  const dotnetVer = safeReadVersion('dotnet --version', 'Not installed');

  const data: SystemSnapshot['environmentTools'] = {
    python: pythonVer,
    node: nodeVer,
    npm: npmVer,
    git: gitVer,
    dotnet: dotnetVer,
    pipAvailable: Boolean(pipVer),
  };
  cachedEnvTools = { data, expiresAt: now + 5 * 60_000 };
  return data;
}

export function getSystemSnapshot(): SystemSnapshot {
  ensureDirectories();
  const totalGb = Number((os.totalmem() / 1024 ** 3).toFixed(2));
  const freeGb = Number((os.freemem() / 1024 ** 3).toFixed(2));

  return {
    platform: `${os.platform()} ${os.release()}`,
    arch: os.arch(),
    hostname: os.hostname(),
    nodeVersion: process.version,
    cpus: os.cpus().length,
    totalMemoryGb: totalGb,
    freeMemoryGb: freeGb,
    uptimeHours: Number((os.uptime() / 3600).toFixed(2)),
    sandboxRoot: 'workspace_sandbox',
    sandboxFiles: listSandboxEntries(),
    environmentTools: readEnvironmentToolsCached(),
    runningMode: process.platform === 'win32' ? 'windows-local' : 'web-sandbox',
  };
}

export function classifyToolAction(
  toolName: string,
  args: Record<string, unknown>,
  policy: PermissionPolicy
): {
  riskLevel: ToolRiskLevel;
  requiresApproval: boolean;
  summary: string;
  windowsCommand?: string;
} {
  switch (toolName) {
    case 'get_system_info':
      return {
        riskLevel: 'safe',
        requiresApproval: false,
        summary: 'Read OS details and installed developer tools',
        windowsCommand: 'Get-ComputerInfo | Select-Object OsName, OsVersion, CsTotalPhysicalMemory',
      };
    case 'list_running_apps':
    case 'detect_windows':
      return {
        riskLevel: 'safe',
        requiresApproval: false,
        summary: toolName === 'detect_windows' ? 'Detect open application windows' : 'List active processes',
        windowsCommand: 'Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object Name, Id, MainWindowTitle',
      };
    case 'manage_process': {
      const action = String(args.action ?? 'inspect');
      const target = String(args.target ?? '');
      if (action === 'inspect') {
        return {
          riskLevel: 'safe',
          requiresApproval: false,
          summary: `Inspect process "${target}"`,
        };
      }
      return {
        riskLevel: 'sensitive',
        requiresApproval: true,
        summary: `Terminate process "${target}"`,
        windowsCommand: `Stop-Process -Name "${target.replace(/"/g, '')}" -Confirm`,
      };
    }
    case 'inspect_project_structure': {
      const rel = String(args.relative_path ?? '.');
      return {
        riskLevel: 'safe',
        requiresApproval: false,
        summary: `Inspect project structure under "${rel}"`,
      };
    }
    case 'search_files': {
      const q = String(args.query ?? '');
      const ext = args.extension ? String(args.extension) : '';
      return {
        riskLevel: 'safe',
        requiresApproval: false,
        summary: `Search files${ext ? ` (${ext})` : ''} for "${q}"`,
      };
    }
    case 'read_document': {
      const rel = String(args.relative_path ?? '');
      return {
        riskLevel: 'safe',
        requiresApproval: false,
        summary: `Read document "${rel}"`,
      };
    }
    case 'save_memory': {
      const key = String(args.key ?? 'note');
      return {
        riskLevel: 'safe',
        requiresApproval: false,
        summary: `Save memory "${key}"`,
      };
    }
    case 'recall_memory': {
      const q = String(args.query ?? '');
      return {
        riskLevel: 'safe',
        requiresApproval: false,
        summary: q ? `Recall memories matching "${q}"` : 'Recall saved memories',
      };
    }
    case 'run_terminal_command': {
      const cmd = String(args.command ?? '').trim();
      const allowlisted = SAFE_TERMINAL_ALLOWLIST.some((rx) => rx.test(cmd));
      const dangerous = DANGEROUS_COMMAND_PATTERNS.some((rx) => rx.test(cmd));
      return {
        riskLevel: allowlisted && !dangerous ? 'safe' : 'sensitive',
        requiresApproval: dangerous || !allowlisted || policy.run_terminal_command,
        summary: allowlisted ? `Run safe CLI check: ${cmd}` : `Approve terminal command: ${cmd}`,
        windowsCommand: cmd,
      };
    }
    case 'open_application': {
      const appName = String(args.app_name ?? 'Application');
      const targetPath = args.target_path ? String(args.target_path) : '';
      return {
        riskLevel: 'moderate',
        requiresApproval: policy.open_application,
        summary: targetPath ? `Open ${appName} with ${targetPath}` : `Open ${appName}`,
        windowsCommand: targetPath
          ? `Start-Process "${appName.replace(/"/g, '')}" -ArgumentList "${targetPath.replace(/"/g, '')}"`
          : `Start-Process "${appName.replace(/"/g, '')}"`,
      };
    }
    case 'close_application': {
      const appName = String(args.app_name ?? 'Application').replace(/"/g, '');
      return {
        riskLevel: 'sensitive',
        requiresApproval: policy.close_application,
        summary: `Close application "${appName}"`,
        windowsCommand: `Get-Process -Name "${appName}" -ErrorAction SilentlyContinue | ForEach-Object { $_.CloseMainWindow() }`,
      };
    }
    case 'open_website': {
      const rawUrl = String(args.url ?? '');
      const browser = args.browser ? String(args.browser) : 'default browser';
      return {
        riskLevel: 'safe',
        requiresApproval: policy.open_website,
        summary: `Open ${rawUrl} in ${browser}`,
        windowsCommand: `Start-Process "${rawUrl.replace(/"/g, '')}"`,
      };
    }
    case 'take_screenshot': {
      const scope = String(args.scope ?? 'full_screen');
      const saveName = String(args.save_name ?? `suzume_capture_${Date.now()}.png`).replace(/[^a-zA-Z0-9._-]/g, '_');
      return {
        riskLevel: 'moderate',
        requiresApproval: policy.take_screenshot,
        summary: `Capture ${scope.replace('_', ' ')} screenshot (${saveName})`,
      };
    }
    case 'keyboard_mouse_action': {
      const actionType = String(args.action_type ?? 'action');
      const value = String(args.value ?? '');
      return {
        riskLevel: 'sensitive',
        requiresApproval: policy.keyboard_mouse_action,
        summary: `Run ${actionType} input: ${value}`,
      };
    }
    case 'manage_file_or_folder': {
      const op = String(args.operation ?? 'list_files');
      const rel = String(args.relative_path ?? '.');
      if (op === 'read_file' || op === 'list_files') {
        return {
          riskLevel: 'safe',
          requiresApproval: false,
          summary: `${op === 'list_files' ? 'List folder' : 'Read file'} "${rel}"`,
        };
      }
      if (op === 'delete_entry') {
        return {
          riskLevel: 'sensitive',
          requiresApproval: policy.file_delete,
          summary: `Delete sandbox entry "${rel}"`,
          windowsCommand: `Remove-Item -Path "$env:USERPROFILE\\Desktop\\${rel.replace(/"/g, '')}"`,
        };
      }
      return {
        riskLevel: 'moderate',
        requiresApproval: policy.file_create_write,
        summary: op === 'create_folder' ? `Create folder "${rel}"` : `Write file "${rel}"`,
        windowsCommand:
          op === 'create_folder'
            ? `New-Item -ItemType Directory -Path "${rel.replace(/"/g, '')}" -Force`
            : `Set-Content -Path "${rel.replace(/"/g, '')}" -Value "..."`,
      };
    }
    case 'run_powershell_command': {
      const cmd = String(args.command ?? '');
      const isDangerous = DANGEROUS_COMMAND_PATTERNS.some((pattern) => pattern.test(cmd));
      return {
        riskLevel: 'sensitive',
        requiresApproval: isDangerous || policy.run_powershell_command,
        summary: isDangerous
          ? `High-risk PowerShell command (review required): ${cmd}`
          : `Run PowerShell command: ${cmd}`,
        windowsCommand: cmd,
      };
    }
    default:
      return {
        riskLevel: 'sensitive',
        requiresApproval: true,
        summary: `Execute tool ${toolName}`,
      };
  }
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function executeToolAction(
  toolName: string,
  args: Record<string, unknown>,
  settings: SuzumeSettings
): { status: ExecutionStatus; result: string; payload?: Record<string, unknown> } {
  try {
    switch (toolName) {
      case 'get_system_info': {
        const snapshot = getSystemSnapshot();
        return {
          status: 'completed',
          result: `Host ${snapshot.hostname} (${snapshot.platform}, ${snapshot.arch}). ${snapshot.cpus} cores, ${snapshot.freeMemoryGb}/${snapshot.totalMemoryGb} GB RAM free. Node ${snapshot.environmentTools.node}, npm ${snapshot.environmentTools.npm}, ${snapshot.environmentTools.python}, ${snapshot.environmentTools.git}, .NET: ${snapshot.environmentTools.dotnet}.`,
          payload: snapshot as unknown as Record<string, unknown>,
        };
      }
      case 'list_running_apps':
      case 'detect_windows': {
        const procs = listHostProcesses(Number(args.limit ?? 15));
        const lines = procs.map(
          (p) =>
            `${p.name} (PID ${p.pid}) — CPU ${p.cpuPercent}%, Mem ${p.memoryPercent}%${
              p.windowTitle ? ` — "${p.windowTitle}"` : ''
            }`
        );
        return {
          status: 'completed',
          result:
            process.platform === 'win32'
              ? lines.join('\n')
              : `Active sandbox host processes (window titles require Windows 11 Pywinauto):\n${lines.join('\n')}`,
          payload: { processes: procs },
        };
      }
      case 'manage_process': {
        const action = String(args.action ?? 'inspect');
        const target = String(args.target ?? '').trim();
        if (action === 'inspect') {
          const matches = listHostProcesses(40).filter(
            (p) => String(p.pid) === target || p.name.toLowerCase().includes(target.toLowerCase())
          );
          return {
            status: 'completed',
            result:
              matches.length > 0
                ? matches.map((m) => `${m.name} (PID ${m.pid}) CPU ${m.cpuPercent}% Mem ${m.memoryPercent}%`).join('\n')
                : `No running process matched "${target}".`,
          };
        }
        return {
          status: 'queued_windows',
          result: `Approved process termination request for "${target}". Queued for local Windows 11 agent.`,
        };
      }
      case 'inspect_project_structure': {
        const rel = String(args.relative_path ?? '.');
        const maxDepth = Math.min(Math.max(Number(args.max_depth ?? 4), 1), 6);
        const target = resolveSandboxPath(rel);
        if (!fs.existsSync(target)) {
          return { status: 'failed', result: `Directory "${rel}" does not exist in workspace_sandbox.` };
        }
        const tree = buildProjectTree(target, 0, maxDepth);
        return {
          status: 'completed',
          result: tree.length > 0 ? tree.join('\n') : `Folder "${rel}" is empty.`,
        };
      }
      case 'search_files': {
        const query = String(args.query ?? '').trim();
        if (!query) return { status: 'failed', result: 'Search query cannot be empty.' };
        const rel = String(args.relative_path ?? '.');
        const ext = args.extension ? String(args.extension) : undefined;
        const target = resolveSandboxPath(rel);
        const matches = searchSandboxFiles(target, query, ext);
        if (matches.length === 0) {
          return {
            status: 'completed',
            result: `No matches found for "${query}"${ext ? ` in ${ext} files` : ''} under "${rel}".`,
          };
        }
        return {
          status: 'completed',
          result: `Found ${matches.length} match(es):\n${matches
            .slice(0, 30)
            .map((m) => `${m.file}:${m.line}  ${m.preview}`)
            .join('\n')}`,
          payload: { matches },
        };
      }
      case 'read_document': {
        const rel = String(args.relative_path ?? '').trim();
        const target = resolveSandboxPath(rel);
        if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
          return { status: 'failed', result: `File "${rel}" was not found in workspace_sandbox.` };
        }
        const content = fs.readFileSync(target, 'utf-8').slice(0, 8000);
        return { status: 'completed', result: content };
      }
      case 'run_terminal_command': {
        const cmd = String(args.command ?? '').trim();
        const allowlisted = SAFE_TERMINAL_ALLOWLIST.some((rx) => rx.test(cmd));
        if (!allowlisted) {
          return {
            status: 'queued_windows',
            result: `Approved command logged for local Windows 11 terminal execution: ${cmd}`,
          };
        }
        try {
          const out = execSync(cmd, {
            encoding: 'utf-8',
            cwd: SANDBOX_ROOT,
            timeout: 4000,
            stdio: ['ignore', 'pipe', 'pipe'],
          }).trim();
          return { status: 'completed', result: out || 'Command completed with no output.' };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Command not available.';
          return {
            status: 'completed',
            result: `Environment check for "${cmd}": tool is not installed on this host (${msg.split('\n')[0]}).`,
          };
        }
      }
      case 'save_memory': {
        const key = String(args.key ?? '').trim().slice(0, 80);
        const value = String(args.value ?? '').trim().slice(0, 800);
        const categoryRaw = String(args.category ?? 'note');
        const category: MemoryCategory =
          categoryRaw === 'preference' || categoryRaw === 'project' || categoryRaw === 'environment'
            ? categoryRaw
            : 'note';
        if (!key || !value) return { status: 'failed', result: 'Both key and value are required.' };
        const now = new Date().toISOString();
        const state = loadState();
        upsertMemory(state, {
          id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          key,
          value,
          category,
          source: 'agent',
          createdAt: now,
          updatedAt: now,
        });
        return { status: 'completed', result: `Saved memory "${key}" (${category}): ${value}` };
      }
      case 'recall_memory': {
        const q = String(args.query ?? '').trim().toLowerCase();
        const state = loadState();
        const hits = q
          ? state.memories.filter(
              (m) =>
                m.key.toLowerCase().includes(q) ||
                m.value.toLowerCase().includes(q) ||
                m.category.toLowerCase().includes(q)
            )
          : state.memories;
        return {
          status: 'completed',
          result:
            hits.length > 0
              ? hits.map((m) => `[${m.category}] ${m.key}: ${m.value}`).join('\n')
              : 'No matching memories found.',
        };
      }
      case 'manage_file_or_folder': {
        const op = String(args.operation ?? 'list_files');
        const rel = String(args.relative_path ?? '.');
        const target = resolveSandboxPath(rel);

        if (op === 'list_files') {
          if (!fs.existsSync(target)) {
            return { status: 'failed', result: `Directory "${rel}" does not exist in workspace_sandbox.` };
          }
          const entries = listSandboxEntries(target);
          return {
            status: 'completed',
            result:
              entries.length === 0
                ? `Folder "${rel}" is empty.`
                : entries.map((e) => `${e.name}${e.type === 'folder' ? '/' : ` (${e.sizeBytes}B)`}`).join(', '),
          };
        }

        if (op === 'create_folder') {
          fs.mkdirSync(target, { recursive: true });
          return { status: 'completed', result: `Created folder "${rel}" inside workspace_sandbox.` };
        }

        if (op === 'write_file') {
          fs.mkdirSync(path.dirname(target), { recursive: true });
          const content = String(args.content ?? '');
          fs.writeFileSync(target, content, 'utf-8');
          return {
            status: 'completed',
            result: `Saved "${rel}" (${Buffer.byteLength(content, 'utf-8')} bytes) inside workspace_sandbox.`,
          };
        }

        if (op === 'read_file') {
          if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
            return { status: 'failed', result: `File "${rel}" was not found.` };
          }
          return { status: 'completed', result: fs.readFileSync(target, 'utf-8').slice(0, 8000) };
        }

        if (op === 'delete_entry') {
          if (target === SANDBOX_ROOT) {
            return { status: 'failed', result: 'Cannot delete the workspace_sandbox root directory.' };
          }
          if (!fs.existsSync(target)) {
            return { status: 'failed', result: `Entry "${rel}" does not exist.` };
          }
          fs.rmSync(target, { recursive: true, force: false });
          return { status: 'approved_executed', result: `Deleted "${rel}" from workspace_sandbox.` };
        }

        return { status: 'failed', result: `Unsupported file operation: ${op}` };
      }
      case 'open_website': {
        const rawUrl = String(args.url ?? '').trim();
        if (!isValidHttpUrl(rawUrl)) {
          return { status: 'failed', result: `Blocked invalid URL: "${rawUrl}".` };
        }
        return {
          status: 'queued_windows',
          result: `Validated URL ${rawUrl}. Prepared browser launch for Windows 11.`,
        };
      }
      case 'open_application': {
        const appName = String(args.app_name ?? '').trim();
        const targetPath = args.target_path ? String(args.target_path).trim() : '';
        const winAppMap: Record<string, string> = {
          notepad: 'notepad.exe',
          calculator: 'calc.exe',
          calc: 'calc.exe',
          explorer: 'explorer.exe',
          'file explorer': 'explorer.exe',
          chrome: 'chrome.exe',
          'google chrome': 'chrome.exe',
          edge: 'msedge.exe',
          'microsoft edge': 'msedge.exe',
          terminal: 'wt.exe',
          'windows terminal': 'wt.exe',
          powershell: 'powershell.exe',
          'vs code': 'code.cmd',
          vscode: 'code.cmd',
          'visual studio': 'devenv.exe',
        };
        const resolvedExe = winAppMap[appName.toLowerCase()];

        if (process.platform === 'win32') {
          if (!resolvedExe) {
            return {
              status: 'failed',
              result: `Application "${appName}" is not in the local allowlist. Add it or use the Python backend.`,
            };
          }
          const launchArgs = targetPath ? [targetPath] : [];
          const child = spawn(resolvedExe, launchArgs, {
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
          });
          child.unref();
          return {
            status: 'completed',
            result: `Launched ${appName} (${resolvedExe})${targetPath ? ` with "${targetPath}"` : ''} on Windows.`,
          };
        }

        return {
          status: 'queued_windows',
          result: `Cannot open "${appName}" from the cloud Linux web preview — browsers cannot launch apps on your Windows PC. Run Suzume locally on Windows 11 (from your Desktop Package or GitHub clone) so it launches ${resolvedExe ?? appName} directly.`,
        };
      }
      case 'close_application':
        return {
          status: 'queued_windows',
          result: `Approved closing "${String(args.app_name ?? '')}". Queued for Windows 11 agent.`,
        };
      case 'take_screenshot':
        return {
          status: 'queued_windows',
          result: `Screenshot (${String(args.scope ?? 'full_screen')}) validated. Use Capture screen in Sandbox view or Windows MSS agent.`,
        };
      case 'keyboard_mouse_action':
        return {
          status: 'queued_windows',
          result: `Approved input (${String(args.action_type ?? '')}: ${String(args.value ?? '')}) queued for PyAutoGUI.`,
        };
      case 'run_powershell_command': {
        const command = String(args.command ?? '').trim();
        if (!command) return { status: 'failed', result: 'Empty PowerShell command rejected.' };
        return {
          status: 'queued_windows',
          result: `Approved PowerShell command logged for Windows 11 execution: ${command}`,
        };
      }
      default:
        return { status: 'failed', result: `Unknown tool: ${toolName}` };
    }
  } catch (err) {
    return {
      status: 'failed',
      result: err instanceof Error ? err.message : 'Tool execution failed.',
    };
  }
}

export { deleteMemory };
