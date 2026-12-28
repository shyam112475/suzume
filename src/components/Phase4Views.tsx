import {
  Activity,
  Check,
  Clock,
  Copy,
  GitBranch,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ScrollText,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import type {
  ExecutionLogEntry,
  ExecutionLogLevel,
  GitStatusReport,
  ProcessEntry,
  ScheduledTask,
  ScheduledTaskKind,
  SystemSnapshot,
} from '../types/suzume';

interface AutomationViewProps {
  onNotify: (message: string) => void;
}

type AutomationTab = 'scheduler' | 'git' | 'monitor';
type LogFilter = 'all' | ExecutionLogLevel;

const TASK_KIND_OPTIONS: Array<{ value: ScheduledTaskKind; label: string; hint: string }> = [
  { value: 'system_check', label: 'System resource check', hint: 'Read RAM, CPU cores, uptime, and top processes.' },
  { value: 'git_status', label: 'Git status check', hint: 'Inspect active branch and modified or untracked files.' },
  { value: 'ts_check', label: 'TypeScript check', hint: 'Run npx tsc --noEmit on the workspace.' },
  { value: 'agent_goal', label: 'Autonomous goal reminder', hint: 'Queue a goal note for interactive review in Agent Tasks.' },
];

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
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

function logLevelColor(level: ExecutionLogLevel): string {
  switch (level) {
    case 'error':
      return 'text-red-700 dark:text-red-400';
    case 'warning':
      return 'text-amber-700 dark:text-amber-400';
    case 'approval':
      return 'text-blue-700 dark:text-blue-400';
    case 'task':
      return 'text-emerald-700 dark:text-emerald-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

export function AutomationView({ onNotify }: AutomationViewProps) {
  const [activeTab, setActiveTab] = useState<AutomationTab>('scheduler');
  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [logs, setLogs] = useState<ExecutionLogEntry[]>([]);
  const [git, setGit] = useState<GitStatusReport | null>(null);
  const [system, setSystem] = useState<SystemSnapshot | null>(null);
  const [topProcesses, setTopProcesses] = useState<ProcessEntry[]>([]);

  // Scheduler form state
  const [taskName, setTaskName] = useState('');
  const [taskKind, setTaskKind] = useState<ScheduledTaskKind>('system_check');
  const [taskPayload, setTaskPayload] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState('30');
  const [submittingTask, setSubmittingTask] = useState(false);
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null);

  // Git commit draft state
  const [draftingCommit, setDraftingCommit] = useState(false);
  const [commitDraft, setCommitDraft] = useState<{ message: string; explanation: string } | null>(null);
  const [copiedCommit, setCopiedCommit] = useState(false);

  // Log filter state
  const [logFilter, setLogFilter] = useState<LogFilter>('all');

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/automation/overview');
      if (!res.ok) throw new Error('Failed to load automation overview.');
      const data = (await res.json()) as {
        tasks: ScheduledTask[];
        logs: ExecutionLogEntry[];
        git: GitStatusReport;
        system: SystemSnapshot;
        topProcesses: ProcessEntry[];
      };
      setTasks(data.tasks ?? []);
      setLogs(data.logs ?? []);
      setGit(data.git ?? null);
      setSystem(data.system ?? null);
      setTopProcesses(data.topProcesses ?? []);
    } catch {
      onNotify('Could not refresh automation overview.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleCreateTask = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = taskName.trim();
    if (!trimmedName) return;
    setSubmittingTask(true);
    try {
      const res = await fetch('/api/scheduler', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          kind: taskKind,
          payload: taskPayload.trim() || trimmedName,
          intervalMinutes: Math.max(1, Math.min(1440, Number(intervalMinutes) || 30)),
        }),
      });
      const data = (await res.json()) as { tasks?: ScheduledTask[]; logs?: ExecutionLogEntry[]; error?: string };
      if (!res.ok) {
        onNotify(data.error ?? 'Could not create scheduled task.');
        return;
      }
      if (data.tasks) setTasks(data.tasks);
      if (data.logs) setLogs(data.logs);
      setTaskName('');
      setTaskPayload('');
      onNotify(`Scheduled task "${trimmedName}" created.`);
    } catch {
      onNotify('Failed to reach scheduler service.');
    } finally {
      setSubmittingTask(false);
    }
  };

  const handleToggleTask = async (id: string) => {
    try {
      const res = await fetch(`/api/scheduler/${encodeURIComponent(id)}/toggle`, { method: 'POST' });
      const data = (await res.json()) as { tasks?: ScheduledTask[]; logs?: ExecutionLogEntry[]; error?: string };
      if (!res.ok) {
        onNotify(data.error ?? 'Could not update scheduled task.');
        return;
      }
      if (data.tasks) setTasks(data.tasks);
      if (data.logs) setLogs(data.logs);
    } catch {
      onNotify('Failed to toggle scheduled task.');
    }
  };

  const handleRunTaskNow = async (id: string) => {
    setRunningTaskId(id);
    try {
      const res = await fetch(`/api/scheduler/${encodeURIComponent(id)}/run`, { method: 'POST' });
      const data = (await res.json()) as {
        task?: ScheduledTask;
        tasks?: ScheduledTask[];
        logs?: ExecutionLogEntry[];
        error?: string;
      };
      if (!res.ok) {
        onNotify(data.error ?? 'Scheduled task execution failed.');
        return;
      }
      if (data.tasks) setTasks(data.tasks);
      if (data.logs) setLogs(data.logs);
      onNotify(`Executed "${data.task?.name ?? 'task'}" (${data.task?.lastStatus ?? 'completed'}).`);
    } catch {
      onNotify('Failed to run scheduled task.');
    } finally {
      setRunningTaskId(null);
    }
  };

  const handleDeleteTask = async (id: string) => {
    try {
      const res = await fetch(`/api/scheduler/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = (await res.json()) as { tasks?: ScheduledTask[]; logs?: ExecutionLogEntry[]; error?: string };
      if (!res.ok) {
        onNotify(data.error ?? 'Could not delete scheduled task.');
        return;
      }
      if (data.tasks) setTasks(data.tasks);
      if (data.logs) setLogs(data.logs);
      onNotify('Scheduled task removed.');
    } catch {
      onNotify('Failed to delete scheduled task.');
    }
  };

  const handleDraftCommit = async () => {
    setDraftingCommit(true);
    setCopiedCommit(false);
    try {
      const res = await fetch('/api/git/draft-commit', { method: 'POST' });
      const data = (await res.json()) as {
        message?: string;
        explanation?: string;
        report?: GitStatusReport;
        error?: string;
      };
      if (!res.ok) {
        onNotify(data.error ?? 'Failed to draft commit message.');
        return;
      }
      if (data.report) setGit(data.report);
      setCommitDraft({
        message: data.message ?? 'chore: update workspace',
        explanation: data.explanation ?? '',
      });
      // Reload logs to include the commit draft entry
      const logsRes = await fetch('/api/logs');
      if (logsRes.ok) {
        const logsData = (await logsRes.json()) as { logs: ExecutionLogEntry[] };
        setLogs(logsData.logs ?? []);
      }
    } catch {
      onNotify('Connection error while drafting commit message.');
    } finally {
      setDraftingCommit(false);
    }
  };

  const handleCopyCommit = async () => {
    if (!commitDraft) return;
    try {
      await navigator.clipboard.writeText(commitDraft.message);
      setCopiedCommit(true);
      window.setTimeout(() => setCopiedCommit(false), 1800);
    } catch {
      onNotify('Clipboard access unavailable.');
    }
  };

  const handleClearLogs = async () => {
    try {
      const res = await fetch('/api/logs/clear', { method: 'POST' });
      if (res.ok) {
        setLogs([]);
        onNotify('Execution logs cleared.');
      }
    } catch {
      onNotify('Could not clear execution logs.');
    }
  };

  const filteredLogs = useMemo(() => {
    if (logFilter === 'all') return logs;
    return logs.filter((entry) => entry.level === logFilter);
  }, [logs, logFilter]);

  const enabledTaskCount = useMemo(() => tasks.filter((t) => t.enabled).length, [tasks]);

  const selectedKindHint =
    TASK_KIND_OPTIONS.find((opt) => opt.value === taskKind)?.hint ?? '';

  return (
    <div className="space-y-6">
      {/* Header & segmented tab bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Automation & Monitoring
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {enabledTaskCount} active job{enabledTaskCount === 1 ? '' : 's'}
            <span className="mx-2 text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
            {git?.available ? `${git.branch} (${git.changes.length} changed)` : 'Git unavailable'}
            <span className="mx-2 text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
            {logs.length} log entries
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Automation sections"
            className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-1"
          >
            {(
              [
                { id: 'scheduler', label: 'Scheduler', icon: Clock },
                { id: 'git', label: 'Git Review', icon: GitBranch },
                { id: 'monitor', label: 'Monitor & Logs', icon: Activity },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-8 text-sm text-slate-500 dark:text-slate-400">
          Loading scheduler, repository status, and execution logs...
        </div>
      ) : activeTab === 'scheduler' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Create Task Form */}
          <form
            onSubmit={handleCreateTask}
            className="xl:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Schedule background check
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Jobs run locally on a 60-second tick. Destructive commands are never executed automatically.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sched-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Job name
              </label>
              <input
                id="sched-name"
                type="text"
                required
                value={taskName}
                onChange={(e) => setTaskName(e.target.value)}
                placeholder="e.g. Morning repo health check"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sched-kind"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Check type
              </label>
              <select
                id="sched-kind"
                value={taskKind}
                onChange={(e) => setTaskKind(e.target.value as ScheduledTaskKind)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              >
                {TASK_KIND_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500 dark:text-slate-400">{selectedKindHint}</p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sched-interval"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Interval (minutes)
              </label>
              <input
                id="sched-interval"
                type="number"
                min={1}
                max={1440}
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sched-payload"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Notes or goal prompt
              </label>
              <textarea
                id="sched-payload"
                rows={3}
                value={taskPayload}
                onChange={(e) => setTaskPayload(e.target.value)}
                placeholder="Optional details for this scheduled check..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={submittingTask || !taskName.trim()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2.5 text-sm font-medium text-white transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{submittingTask ? 'Creating...' : 'Create scheduled job'}</span>
            </button>
          </form>

          {/* Task List */}
          <section className="xl:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Scheduled tasks
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {tasks.length} total
              </span>
            </div>

            {tasks.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                No scheduled jobs configured yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {tasks.map((task) => {
                  const kindLabel =
                    TASK_KIND_OPTIONS.find((opt) => opt.value === task.kind)?.label ?? task.kind;
                  const isRunning = runningTaskId === task.id;
                  return (
                    <div key={task.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {task.name}
                            </span>
                            <span
                              className={`text-xs font-medium ${
                                task.enabled
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {task.enabled ? 'Active' : 'Paused'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                            {kindLabel}
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            Every {task.intervalMinutes}m
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            Next: {formatDateTime(task.nextRunAt)}
                            {task.lastRunAt ? (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                Last: {formatDateTime(task.lastRunAt)}
                              </>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleToggleTask(task.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                          >
                            {task.enabled ? (
                              <>
                                <Pause className="w-3.5 h-3.5 shrink-0" />
                                <span>Pause</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5 shrink-0" />
                                <span>Enable</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isRunning}
                            onClick={() => void handleRunTaskNow(task.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Play className="w-3.5 h-3.5 shrink-0" />
                            <span>{isRunning ? 'Running...' : 'Run now'}</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${task.name}`}
                            onClick={() => void handleDeleteTask(task.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {task.payload && task.payload !== task.name ? (
                        <p className="text-xs text-slate-600 dark:text-slate-400">{task.payload}</p>
                      ) : null}

                      {task.lastOutput ? (
                        <div className="rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-xs font-mono text-slate-700 dark:text-slate-300 break-words">
                          <span
                            className={`font-sans font-semibold mr-2 ${
                              task.lastStatus === 'failed'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {task.lastStatus === 'failed' ? 'Failed' : 'Last output'}:
                          </span>
                          {task.lastOutput}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : activeTab === 'git' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Status & Changes */}
          <section className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Repository status (read-only)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {git?.available ? (
                    <>
                      Branch <span className="font-mono text-slate-800 dark:text-slate-200">{git.branch}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="tabular-nums">{git.changes.length} changed file{git.changes.length === 1 ? '' : 's'}</span>
                    </>
                  ) : (
                    git?.error ?? 'No Git repository detected in the workspace.'
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={draftingCommit || !git?.available}
                onClick={() => void handleDraftCommit()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3.5 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{draftingCommit ? 'Drafting...' : 'Draft commit message'}</span>
              </button>
            </div>

            {commitDraft ? (
              <div className="rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/70 dark:bg-blue-950/30 p-4 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-blue-700 dark:text-blue-300">
                      Suggested commit message (review before committing manually)
                    </div>
                    <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 break-words">
                      {commitDraft.message}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyCommit()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-[#121826] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    {copiedCommit ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCommit ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                {commitDraft.explanation ? (
                  <p className="text-xs text-slate-600 dark:text-slate-300">{commitDraft.explanation}</p>
                ) : null}
              </div>
            ) : null}

            {git?.available ? (
              git.changes.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                  Working tree is clean — no uncommitted changes.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-3 font-medium w-16">Status</th>
                        <th className="py-2 font-medium">Path</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                      {git.changes.map((item) => (
                        <tr key={`${item.status}-${item.path}`}>
                          <td className="py-2 pr-3 font-mono font-semibold text-amber-700 dark:text-amber-400">
                            {item.status}
                          </td>
                          <td className="py-2 font-mono text-slate-800 dark:text-slate-200 break-all">
                            {item.path}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : null}

            {git?.diffStat ? (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">Diff summary</div>
                <pre className="rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 p-3 text-xs font-mono text-slate-700 dark:text-slate-300 overflow-x-auto">
                  {git.diffStat}
                </pre>
              </div>
            ) : null}
          </section>

          {/* Recent Commits */}
          <section className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent commits
            </h3>
            {git?.recentCommits && git.recentCommits.length > 0 ? (
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {git.recentCommits.map((line) => (
                  <div
                    key={line}
                    className="py-2.5 first:pt-0 last:pb-0 font-mono text-xs text-slate-700 dark:text-slate-300 break-words"
                  >
                    {line}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No commit history available in this workspace yet.
              </p>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              Suzume never commits, rebases, or pushes automatically. Run Git write commands manually or inside your IDE.
            </p>
          </section>
        </div>
      ) : (
        /* Monitor & Logs Tab */
        <div className="space-y-6">
          {/* Resource Summary Row */}
          {system ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Free memory</div>
                <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  {system.freeMemoryGb} GB
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  of {system.totalMemoryGb} GB total
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">CPU cores</div>
                <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  {system.cpus}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {system.arch}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Host uptime</div>
                <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  {system.uptimeHours}h
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {system.hostname}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Runtime mode</div>
                <div className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1">
                  {system.runningMode === 'windows-local' ? 'Windows local' : 'Web sandbox'}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {system.platform}
                </div>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Execution Logs */}
            <section className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <ScrollText className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Execution logs
                  </h3>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    aria-label="Filter execution logs"
                    value={logFilter}
                    onChange={(e) => setLogFilter(e.target.value as LogFilter)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300"
                  >
                    <option value="all">All levels</option>
                    <option value="info">Info</option>
                    <option value="task">Tasks</option>
                    <option value="approval">Approvals</option>
                    <option value="warning">Warnings</option>
                    <option value="error">Errors</option>
                  </select>
                  <button
                    type="button"
                    disabled={logs.length === 0}
                    onClick={() => void handleClearLogs()}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    Clear logs
                  </button>
                </div>
              </div>

              {filteredLogs.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  No log entries match this filter.
                </p>
              ) : (
                <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70 max-h-[460px] overflow-y-auto pr-1">
                  {filteredLogs.map((entry) => (
                    <div key={entry.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 break-words">
                          <span className={`uppercase text-[10px] font-semibold tracking-wide mr-2 ${logLevelColor(entry.level)}`}>
                            {entry.level}
                          </span>
                          {entry.message}
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                          {formatDateTime(entry.createdAt)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {entry.category}
                      </div>
                      {entry.detail ? (
                        <pre className="text-[11px] font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0B0F17] rounded-lg px-2.5 py-1.5 overflow-x-auto whitespace-pre-wrap break-words">
                          {entry.detail}
                        </pre>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Top Processes */}
            <section className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Top active processes
              </h3>
              {topProcesses.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No process snapshot returned by host OS.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-2 font-medium">Process</th>
                        <th className="py-2 px-2 font-medium text-right">PID</th>
                        <th className="py-2 px-2 font-medium text-right">CPU</th>
                        <th className="py-2 pl-2 font-medium text-right">RAM</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                      {topProcesses.map((proc) => (
                        <tr key={`${proc.pid}-${proc.name}`}>
                          <td className="py-2 pr-2 text-slate-800 dark:text-slate-200 truncate max-w-[160px]">
                            {proc.name}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {proc.pid}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                            {proc.cpuPercent}%
                          </td>
                          <td className="py-2 pl-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                            {proc.memoryPercent}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
