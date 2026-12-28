import {
  Check,
  ChevronDown,
  ChevronRight,
  Play,
  Plus,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import type {
  AgentTaskRun,
  AgentTaskStep,
  MemoryCategory,
  MemoryEntry,
} from '../types/suzume';

const SAMPLE_PHASE2_GOALS = [
  'Find all C# files in SampleBookEWS that contain SQL queries and summarize each query.',
  'Read my SampleBookEWS project structure and explain how the application works.',
  'Check the installed .NET, Node, Python, and Git versions and tell me whether my environment is ready.',
  'Create a new ASP.NET Core Web API project named EmployeeManagement inside the sandbox with Program.cs, a model, and a controller.',
];

function formatDate(iso: string): string {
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

function taskStatusLabel(status: AgentTaskRun['status']): string {
  switch (status) {
    case 'planning':
      return 'Planning';
    case 'running':
      return 'Running';
    case 'awaiting_approval':
      return 'Awaiting approval';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
  }
}

function taskStatusTone(status: AgentTaskRun['status']): string {
  switch (status) {
    case 'completed':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'running':
    case 'planning':
      return 'text-blue-700 dark:text-blue-400';
    case 'awaiting_approval':
      return 'text-amber-700 dark:text-amber-400';
    case 'failed':
    case 'cancelled':
      return 'text-red-700 dark:text-red-400';
  }
}

function stepStatusLabel(status: AgentTaskStep['status']): string {
  switch (status) {
    case 'pending':
      return 'Pending';
    case 'running':
      return 'Running';
    case 'completed':
      return 'Completed';
    case 'awaiting_approval':
      return 'Needs approval';
    case 'queued_windows':
      return 'Queued for Windows';
    case 'failed':
      return 'Failed';
    case 'skipped':
      return 'Skipped';
    case 'cancelled':
      return 'Cancelled';
  }
}

/* -------------------------------------------------------------------------- */
/*                             AGENT TASKS VIEW                               */
/* -------------------------------------------------------------------------- */

export function AgentTasksView({
  tasks,
  running,
  onRunTask,
  onCancelTask,
  onResolveApproval,
}: {
  tasks: AgentTaskRun[];
  running: boolean;
  onRunTask: (goal: string) => void;
  onCancelTask: (taskId: string) => void;
  onResolveApproval: (actionId: string, decision: 'approve' | 'deny') => void;
}) {
  const [goalInput, setGoalInput] = useState('');
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  const toggleStep = (id: string) => {
    setExpandedSteps((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = goalInput.trim();
    if (!trimmed || running) return;
    setGoalInput('');
    onRunTask(trimmed);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Agent Tasks
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Run multi-step workflows that inspect projects, search files, read documents, check developer tools, remember facts, and pause for approval before sensitive actions.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-4">
        <form onSubmit={handleSubmit} className="space-y-3">
          <label className="text-xs font-semibold text-slate-900 dark:text-slate-100 block">
            Describe a multi-step goal
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="Find all C# files in SampleBookEWS containing SQL queries..."
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={!goalInput.trim() || running}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {running ? 'Running task...' : 'Run task'}
            </button>
          </div>
        </form>

        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Example Phase 2 workflows
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {SAMPLE_PHASE2_GOALS.map((sample) => (
              <button
                key={sample}
                type="button"
                disabled={running}
                onClick={() => onRunTask(sample)}
                className="text-left px-3 py-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 transition-colors disabled:opacity-50"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Task executions ({tasks.length})
        </h3>

        {tasks.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No multi-step tasks run yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-md mx-auto">
              Pick one of the example workflows above or enter your own goal to watch Suzume plan, invoke tools dynamically, and summarize the outcome.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {tasks.map((task) => (
              <article
                key={task.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className={`font-semibold ${taskStatusTone(task.status)}`}>
                        {taskStatusLabel(task.status)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{task.steps.length} step(s)</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatDate(task.createdAt)}</span>
                    </div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {task.goal}
                    </h4>
                  </div>

                  {(task.status === 'running' ||
                    task.status === 'planning' ||
                    task.status === 'awaiting_approval') ? (
                    <button
                      type="button"
                      onClick={() => onCancelTask(task.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      Cancel
                    </button>
                  ) : null}
                </div>

                {task.summary ? (
                  <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-[#0B0F17]/60 border-b border-slate-200 dark:border-slate-800 text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {task.summary}
                  </div>
                ) : null}

                {task.steps.length > 0 ? (
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                    {task.steps.map((step) => {
                      const isOpen = Boolean(expandedSteps[step.id]);
                      return (
                        <div key={step.id} className="px-5 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => toggleStep(step.id)}
                              className="flex items-center gap-2 text-left min-w-0 flex-1"
                            >
                              {isOpen ? (
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              )}
                              <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                                {String(step.index).padStart(2, '0')}
                              </span>
                              <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                                {step.title}
                              </span>
                            </button>
                            <div className="flex items-center gap-2 text-xs shrink-0">
                              {step.toolName ? (
                                <span className="font-mono text-[11px] text-slate-400 hidden sm:inline">
                                  {step.toolName}
                                </span>
                              ) : null}
                              <span
                                className={`font-medium ${
                                  step.status === 'completed'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : step.status === 'awaiting_approval'
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : step.status === 'queued_windows'
                                        ? 'text-blue-700 dark:text-blue-400'
                                        : 'text-red-700 dark:text-red-400'
                                }`}
                              >
                                {stepStatusLabel(step.status)}
                              </span>
                            </div>
                          </div>

                          {step.status === 'awaiting_approval' && step.actionId ? (
                            <div className="mt-2.5 ml-6 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onResolveApproval(step.actionId!, 'approve')}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Approve step
                              </button>
                              <button
                                type="button"
                                onClick={() => onResolveApproval(step.actionId!, 'deny')}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                              >
                                <X className="w-3.5 h-3.5" />
                                Deny
                              </button>
                            </div>
                          ) : null}

                          {isOpen ? (
                            <div className="mt-2.5 ml-6 space-y-2">
                              {step.windowsCommand ? (
                                <pre className="p-2.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] text-[11px] font-mono text-slate-800 dark:text-slate-200 overflow-x-auto">
                                  {step.windowsCommand}
                                </pre>
                              ) : null}
                              {step.output ? (
                                <pre className="p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-56 overflow-auto">
                                  {step.output}
                                </pre>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                               MEMORY VIEW                                  */
/* -------------------------------------------------------------------------- */

export function MemoryView({
  memories,
  onSaveMemory,
  onDeleteMemory,
}: {
  memories: MemoryEntry[];
  onSaveMemory: (payload: { key: string; value: string; category: MemoryCategory }) => void;
  onDeleteMemory: (id: string) => void;
}) {
  const [keyInput, setKeyInput] = useState('');
  const [valueInput, setValueInput] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('note');
  const [query, setQuery] = useState('');
  const [filterCat, setFilterCat] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return memories.filter((m) => {
      if (filterCat !== 'all' && m.category !== filterCat) return false;
      if (!q) return true;
      return m.key.toLowerCase().includes(q) || m.value.toLowerCase().includes(q);
    });
  }, [memories, query, filterCat]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim() || !valueInput.trim()) return;
    onSaveMemory({
      key: keyInput.trim(),
      value: valueInput.trim(),
      category,
    });
    setKeyInput('');
    setValueInput('');
  };

  const tabs: Array<{ id: string; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'preference', label: 'Preferences' },
    { id: 'project', label: 'Projects' },
    { id: 'environment', label: 'Environment' },
    { id: 'note', label: 'Notes' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Persistent Memory
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Facts, project context, and preferences Suzume remembers across commands and multi-step agent runs. Mirrors the SQLite memory store in the Windows 11 backend.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-3"
      >
        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
          Add or update memory
        </div>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="Key (e.g. default_ide)"
            className="md:col-span-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-mono"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as MemoryCategory)}
            className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
          >
            <option value="preference">Preference</option>
            <option value="project">Project</option>
            <option value="environment">Environment</option>
            <option value="note">Note</option>
          </select>
          <input
            type="text"
            value={valueInput}
            onChange={(e) => setValueInput(e.target.value)}
            placeholder="Value (e.g. Always open C# solutions in Visual Studio 2022)"
            className="md:col-span-5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
          />
          <button
            type="submit"
            disabled={!keyInput.trim() || !valueInput.trim()}
            className="md:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Save
          </button>
        </div>
      </form>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterCat(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filterCat === t.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <label className="relative block w-full md:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search memories..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121826] text-xs"
          />
        </label>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] divide-y divide-slate-200/80 dark:divide-slate-800/80">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching memories stored.
          </div>
        ) : (
          filtered.map((mem) => (
            <div
              key={mem.id}
              className="flex items-start justify-between gap-4 px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {mem.key}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500 dark:text-slate-400 capitalize">
                    {mem.category}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-400">{mem.source}</span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-400 tabular-nums">{formatDate(mem.updatedAt)}</span>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {mem.value}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onDeleteMemory(mem.id)}
                aria-label={`Delete memory ${mem.key}`}
                className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
