import {
  Camera,
  Check,
  Copy,
  Download,
  FileCode,
  FileText,
  Folder,
  FolderPlus,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import type {
  DesktopPackageFile,
  PendingApprovalAction,
  PermissionPolicy,
  ProcessEntry,
  SuzumeSettings,
  SystemSnapshot,
  ToolActionRecord,
  TtsVoice,
} from '../types/suzume';

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function statusLabel(status: ToolActionRecord['status']): string {
  switch (status) {
    case 'completed':
      return 'Completed';
    case 'awaiting_approval':
      return 'Needs approval';
    case 'approved_executed':
      return 'Approved & run';
    case 'queued_windows':
      return 'Queued for Windows';
    case 'denied':
      return 'Denied';
    case 'failed':
      return 'Failed';
  }
}

function statusTone(status: ToolActionRecord['status']): string {
  switch (status) {
    case 'completed':
    case 'approved_executed':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'awaiting_approval':
      return 'text-amber-700 dark:text-amber-400';
    case 'queued_windows':
      return 'text-blue-700 dark:text-blue-400';
    case 'denied':
    case 'failed':
      return 'text-red-700 dark:text-red-400';
  }
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
    >
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/*                               HISTORY VIEW                                 */
/* -------------------------------------------------------------------------- */

export function HistoryView({
  history,
  onClearHistory,
}: {
  history: ToolActionRecord[];
  onClearHistory: () => void;
}) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.summary.toLowerCase().includes(q) ||
        item.toolName.toLowerCase().includes(q) ||
        (item.windowsCommand ?? '').toLowerCase().includes(q) ||
        (item.result ?? '').toLowerCase().includes(q)
      );
    });
  }, [history, query, statusFilter]);

  const filters: Array<{ id: string; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'completed', label: 'Completed' },
    { id: 'queued_windows', label: 'Windows queue' },
    { id: 'awaiting_approval', label: 'Pending' },
    { id: 'denied', label: 'Denied' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Command History
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Audit trail of every tool action parsed by Suzume, including generated Windows commands.
          </p>
        </div>
        {history.length > 0 ? (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear history
          </button>
        ) : null}
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg overflow-x-auto">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === f.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <label className="relative block w-full md:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter commands..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121826] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
        </label>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No tool actions recorded yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-md mx-auto">
              Issue a voice or text command such as "Create a folder named TestProject on my desktop" or "What is running on my computer?" to inspect its execution record here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 whitespace-nowrap">Time</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4 whitespace-nowrap">Tool</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">Windows command</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-xs">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors align-top"
                  >
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatTime(item.createdAt)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {item.summary}
                      </div>
                      {item.result ? (
                        <div className="text-slate-500 dark:text-slate-400 mt-1 max-w-xl leading-relaxed">
                          {item.result}
                        </div>
                      ) : null}
                      {item.windowsCommand ? (
                        <pre className="mt-2 p-2 rounded-md bg-slate-100 dark:bg-[#0B0F17] text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto max-w-xl">
                          {item.windowsCommand}
                        </pre>
                      ) : null}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {item.toolName}
                    </td>
                    <td className={`py-3 px-4 font-medium whitespace-nowrap ${statusTone(item.status)}`}>
                      {statusLabel(item.status)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {item.windowsCommand ? (
                        <CopyButton text={item.windowsCommand} label="Copy" />
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                             PERMISSIONS VIEW                               */
/* -------------------------------------------------------------------------- */

const POLICY_ITEMS: Array<{
  key: keyof PermissionPolicy;
  title: string;
  description: string;
  risk: string;
}> = [
  {
    key: 'run_powershell_command',
    title: 'Run PowerShell commands',
    description: 'Require explicit approval before passing any PowerShell command to Windows.',
    risk: 'Sensitive',
  },
  {
    key: 'run_terminal_command',
    title: 'Allowlisted terminal checks',
    description: 'Ask even for safe read-only CLI checks such as dotnet --version or git status.',
    risk: 'Low',
  },
  {
    key: 'manage_process',
    title: 'Manage or stop processes',
    description: 'Always require explicit confirmation before stopping running system processes.',
    risk: 'Sensitive',
  },
  {
    key: 'file_delete',
    title: 'Delete files or folders',
    description: 'Always confirm before removing files or directories inside the workspace.',
    risk: 'Sensitive',
  },
  {
    key: 'close_application',
    title: 'Close desktop applications',
    description: 'Confirm before sending close signals to running Windows applications.',
    risk: 'Sensitive',
  },
  {
    key: 'keyboard_mouse_action',
    title: 'Keyboard and mouse input',
    description: 'Confirm before dispatching automated typing, hotkeys, or mouse clicks.',
    risk: 'Sensitive',
  },
  {
    key: 'open_application',
    title: 'Open desktop applications',
    description: 'Ask before launching applications such as Visual Studio, Chrome, or Terminal.',
    risk: 'Moderate',
  },
  {
    key: 'file_create_write',
    title: 'Create folders or write files',
    description: 'Ask before creating directories or saving text files in the sandbox.',
    risk: 'Moderate',
  },
  {
    key: 'take_screenshot',
    title: 'Capture screenshots',
    description: 'Confirm before taking active window or full desktop screenshots.',
    risk: 'Moderate',
  },
  {
    key: 'open_website',
    title: 'Open websites',
    description: 'Confirm before launching validated https:// URLs in the browser.',
    risk: 'Low',
  },
];

export function PermissionsView({
  pendingApprovals,
  settings,
  onResolveApproval,
  onUpdatePolicy,
}: {
  pendingApprovals: PendingApprovalAction[];
  settings: SuzumeSettings;
  onResolveApproval: (id: string, decision: 'approve' | 'deny') => void;
  onUpdatePolicy: (key: keyof PermissionPolicy, value: boolean) => void;
}) {
  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Permissions & Approvals
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Control which actions Suzume may run immediately and which require your explicit sign-off. Destructive PowerShell commands are always flagged for manual review.
        </p>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Pending approvals ({pendingApprovals.length})
          </h3>
        </div>

        {pendingApprovals.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] px-6 py-10 flex items-center gap-4">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No actions waiting for review
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Sensitive requests such as PowerShell commands, closing apps, or deleting files will pause here until you approve or deny them.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {pendingApprovals.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-amber-300 dark:border-amber-700/70 bg-white dark:bg-[#121826] p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                      Awaiting approval · {item.riskLevel} risk · {item.toolName}
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.summary}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Requested by: "{item.userPrompt}" · {formatTime(item.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onResolveApproval(item.id, 'deny')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      Deny
                    </button>
                    <button
                      type="button"
                      onClick={() => onResolveApproval(item.id, 'approve')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve
                    </button>
                  </div>
                </div>
                {item.windowsCommand ? (
                  <pre className="p-3 rounded-lg bg-slate-100 dark:bg-[#0B0F17] text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto">
                    {item.windowsCommand}
                  </pre>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Approval policies
        </h3>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] divide-y divide-slate-200 dark:divide-slate-800">
          {POLICY_ITEMS.map((item) => {
            const checked = settings.requireApproval[item.key];
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                    <span>{item.title}</span>
                    <span className="text-xs font-normal text-slate-400">· {item.risk}</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.description}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  onClick={() => onUpdatePolicy(item.key, !checked)}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${
                    checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      checked ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                               SANDBOX VIEW                                 */
/* -------------------------------------------------------------------------- */

export function SandboxView({
  snapshot,
  processes,
  onRefresh,
  screenshotUrl,
  onCaptureScreen,
}: {
  snapshot: SystemSnapshot | null;
  processes: ProcessEntry[];
  onRefresh: () => void;
  screenshotUrl: string | null;
  onCaptureScreen: () => void;
}) {
  const [newFolder, setNewFolder] = useState('');
  const [newFileName, setNewFileName] = useState('');
  const [newFileBody, setNewFileBody] = useState('');
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string>('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleCreateFolder = async (e: FormEvent) => {
    e.preventDefault();
    const name = newFolder.trim();
    if (!name) return;
    setFeedback(null);
    const res = await fetch('/api/sandbox/folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok) {
      setFeedback(data.error ?? 'Could not create folder.');
      return;
    }
    setNewFolder('');
    setFeedback(`Created folder "${name}".`);
    onRefresh();
  };

  const handleCreateFile = async (e: FormEvent) => {
    e.preventDefault();
    const name = newFileName.trim();
    if (!name) return;
    setFeedback(null);
    const res = await fetch('/api/sandbox/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, content: newFileBody }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok) {
      setFeedback(data.error ?? 'Could not create file.');
      return;
    }
    setNewFileName('');
    setNewFileBody('');
    setFeedback(`Saved file "${name}".`);
    onRefresh();
  };

  const handleInspect = async (name: string) => {
    const res = await fetch(`/api/sandbox?path=${encodeURIComponent(name)}`);
    const data = (await res.json()) as { kind?: string; content?: string; entries?: Array<{ name: string; type: string }> };
    setPreviewPath(name);
    if (data.kind === 'file') {
      setPreviewText(data.content ?? '');
    } else if (data.kind === 'folder') {
      setPreviewText(
        data.entries && data.entries.length > 0
          ? data.entries.map((entry) => `${entry.type === 'folder' ? '[DIR]' : '[FILE]'} ${entry.name}`).join('\n')
          : '(Empty folder)'
      );
    }
  };

  const handleDelete = async (name: string) => {
    const res = await fetch(`/api/sandbox?path=${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (res.ok) {
      if (previewPath === name) {
        setPreviewPath(null);
        setPreviewText('');
      }
      setFeedback(`Deleted "${name}".`);
      onRefresh();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            System & Sandbox
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Live host metrics, detected development toolchain, and the safe local folder where voice file commands run inside the web preview.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onCaptureScreen}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" />
            Capture screen
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {snapshot ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Host runtime</div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 truncate">
              {snapshot.runningMode === 'windows-local' ? 'Windows local' : 'Linux web sandbox'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
              {snapshot.platform} · {snapshot.arch}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Memory available</div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              {snapshot.freeMemoryGb} / {snapshot.totalMemoryGb} GB
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {snapshot.cpus} CPU cores · Up {snapshot.uptimeHours}h
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Node & Git</div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              Node {snapshot.environmentTools.node}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
              npm {snapshot.environmentTools.npm} · {snapshot.environmentTools.git}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Python & .NET</div>
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 tabular-nums truncate">
              {snapshot.environmentTools.python}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
              .NET: {snapshot.environmentTools.dotnet}
            </div>
          </div>
        </div>
      ) : null}

      {screenshotUrl ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
              Latest browser screen capture
            </span>
            <a
              href={screenshotUrl}
              download={`suzume-capture-${Date.now()}.png`}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              <Download className="w-3.5 h-3.5" />
              Save PNG
            </a>
          </div>
          <img
            src={screenshotUrl}
            alt="Captured screen preview"
            className="w-full max-h-80 object-contain rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]"
          />
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              workspace_sandbox
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {snapshot?.sandboxFiles.length ?? 0} items
            </span>
          </div>

          <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 flex-1">
            {(snapshot?.sandboxFiles ?? []).map((entry) => (
              <div
                key={entry.name}
                className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => void handleInspect(entry.name)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                >
                  {entry.type === 'folder' ? (
                    <Folder className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {entry.name}
                  </span>
                </button>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {entry.type === 'folder' ? 'Folder' : `${entry.sizeBytes} B`}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleDelete(entry.name)}
                    aria-label={`Delete ${entry.name}`}
                    className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {previewPath ? (
            <div className="border-t border-slate-200 dark:border-slate-800 p-4 bg-slate-50 dark:bg-[#0B0F17]">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                Preview: {previewPath}
              </div>
              <pre className="text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-40 overflow-auto">
                {previewText}
              </pre>
            </div>
          ) : null}
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-6">
          {feedback ? (
            <div className="text-xs text-blue-700 dark:text-blue-400 font-medium">{feedback}</div>
          ) : null}

          <form onSubmit={(e) => void handleCreateFolder(e)} className="space-y-2.5">
            <label className="text-xs font-semibold text-slate-900 dark:text-slate-100 block">
              Create folder
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={newFolder}
                onChange={(e) => setNewFolder(e.target.value)}
                placeholder="TestProject"
                className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          </form>

          <form onSubmit={(e) => void handleCreateFile(e)} className="space-y-2.5">
            <label className="text-xs font-semibold text-slate-900 dark:text-slate-100 block">
              Write text file
            </label>
            <input
              type="text"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="notes/checklist.txt"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
            />
            <textarea
              rows={4}
              value={newFileBody}
              onChange={(e) => setNewFileBody(e.target.value)}
              placeholder="File contents..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs resize-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Save file
            </button>
          </form>
        </div>
      </div>

      {/* Live Process Monitor (Phase 2) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Running processes
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {processes.length} active
          </span>
        </div>
        {processes.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            No process data loaded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-5 font-medium">PID</th>
                  <th className="py-2.5 px-5 font-medium">Process</th>
                  <th className="py-2.5 px-5 font-medium text-right">CPU %</th>
                  <th className="py-2.5 px-5 font-medium text-right">Memory %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {processes.map((proc) => (
                  <tr key={`${proc.pid}-${proc.name}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {proc.pid}
                    </td>
                    <td className="py-2.5 px-5 font-medium text-slate-900 dark:text-slate-100">
                      {proc.name}
                      {proc.windowTitle ? (
                        <span className="text-slate-400 font-normal ml-2">— {proc.windowTitle}</span>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {proc.cpuPercent.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {proc.memoryPercent.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                           DESKTOP PACKAGE VIEW                             */
/* -------------------------------------------------------------------------- */

export function DesktopPackageView({ files }: { files: DesktopPackageFile[] }) {
  const [selectedPath, setSelectedPath] = useState<string>(files[0]?.path ?? 'README.md');
  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleDownload = (file: DesktopPackageFile) => {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.path.split('/').pop() || 'file.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Windows 11 Phase 1 Package
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Complete modular Python 3.12+ FastAPI backend, Faster-Whisper STT, Edge TTS, Windows automation services, Electron shell, and PowerShell launcher created in this workspace.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
            Source files ({files.length})
          </div>
          <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70 max-h-[580px] overflow-y-auto">
            {files.map((file) => {
              const active = file.path === activeFile?.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-mono font-medium text-slate-900 dark:text-slate-100">
                    <FileCode
                      className={`w-3.5 h-3.5 shrink-0 ${
                        active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{file.path}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                    {file.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] overflow-hidden flex flex-col">
          {activeFile ? (
            <>
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {activeFile.path}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {activeFile.description}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <CopyButton text={activeFile.content} />
                  <button
                    type="button"
                    onClick={() => handleDownload(activeFile)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                </div>
              </div>
              <pre className="p-4 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-[#0B0F17] overflow-auto flex-1 max-h-[540px]">
                {activeFile.content}
              </pre>
            </>
          ) : (
            <div className="p-10 text-center text-sm text-slate-500">
              No package files loaded yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                              SETTINGS VIEW                                 */
/* -------------------------------------------------------------------------- */

const VOICE_OPTIONS: Array<{ value: TtsVoice; label: string }> = [
  { value: 'Kore', label: 'Kore — Calm & crisp' },
  { value: 'Zephyr', label: 'Zephyr — Warm & natural' },
  { value: 'Puck', label: 'Puck — Bright & energetic' },
  { value: 'Charon', label: 'Charon — Steady & low' },
  { value: 'Fenrir', label: 'Fenrir — Clear & direct' },
];

export function SettingsView({
  settings,
  onSaveSettings,
  onTestVoice,
  testingVoice,
}: {
  settings: SuzumeSettings;
  onSaveSettings: (patch: Partial<SuzumeSettings>) => void;
  onTestVoice: () => void;
  testingVoice: boolean;
}) {
  return (
    <div className="space-y-8 max-w-3xl">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Settings</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Configure wake-word activation, voice output, model speed, and appearance. Server AI credentials are managed automatically in Secrets.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-6 space-y-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Voice & activation
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Wake word
            </span>
            <input
              type="text"
              value={settings.wakeWord}
              onChange={(e) => onSaveSettings({ wakeWord: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Activation mode
            </span>
            <select
              value={settings.activationMode}
              onChange={(e) =>
                onSaveSettings({
                  activationMode: e.target.value as SuzumeSettings['activationMode'],
                })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
            >
              <option value="push_to_talk">Push-to-talk</option>
              <option value="wake_word">Wake word ("{settings.wakeWord}")</option>
              <option value="continuous">Continuous listening</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Speech output engine
            </span>
            <select
              value={settings.ttsProvider}
              onChange={(e) =>
                onSaveSettings({ ttsProvider: e.target.value as SuzumeSettings['ttsProvider'] })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
            >
              <option value="gemini">Neural TTS (High clarity WAV)</option>
              <option value="browser">Browser Speech Synthesis (Instant)</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Assistant voice
            </span>
            <select
              value={settings.ttsVoice}
              onChange={(e) => onSaveSettings({ ttsVoice: e.target.value as TtsVoice })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
            >
              {VOICE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoSpeak}
              onChange={(e) => onSaveSettings({ autoSpeak: e.target.checked })}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            Speak assistant responses automatically
          </label>
          <button
            type="button"
            onClick={onTestVoice}
            disabled={testingVoice}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <Volume2 className="w-3.5 h-3.5" />
            {testingVoice ? 'Speaking...' : 'Test voice'}
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-6 space-y-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Reasoning & workspace
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              AI reasoning model
            </span>
            <select
              value={settings.aiModel}
              onChange={(e) =>
                onSaveSettings({ aiModel: e.target.value as SuzumeSettings['aiModel'] })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
            >
              <option value="gemini-helium">Balanced fast reasoning</option>
              <option value="gemini-3.5-flash-lite">Low-latency lightweight</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Windows project directory hint
            </span>
            <input
              type="text"
              value={settings.projectRootHint}
              onChange={(e) => onSaveSettings({ projectRootHint: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm font-mono"
            />
          </label>
        </div>

        <div className="flex items-center justify-between pt-2">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Appearance
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Switch between crisp light and low-glare dark desktop themes.
            </div>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => onSaveSettings({ theme: 'light' })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                settings.theme === 'light'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Light
            </button>
            <button
              type="button"
              onClick={() => onSaveSettings({ theme: 'dark' })}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                settings.theme === 'dark'
                  ? 'bg-slate-900 text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              Dark
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
