import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { GoogleGenAI } from '@google/genai';
import type {
  ExecutionLogEntry,
  ExecutionLogLevel,
  GitStatusReport,
  ScheduledTask,
  ScheduledTaskKind,
} from '../src/types/suzume';
import { getSystemSnapshot, listHostProcesses } from './tools';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const LOGS_FILE = path.join(DATA_DIR, 'execution_logs.json');
const SCHEDULER_FILE = path.join(DATA_DIR, 'scheduled_tasks.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/* -------------------------------------------------------------------------- */
/*                             EXECUTION LOGGING                              */
/* -------------------------------------------------------------------------- */

export function loadExecutionLogs(): ExecutionLogEntry[] {
  ensureDataDir();
  try {
    if (!fs.existsSync(LOGS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(LOGS_FILE, 'utf-8')) as ExecutionLogEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendExecutionLog(
  level: ExecutionLogLevel,
  category: string,
  message: string,
  detail?: string
): ExecutionLogEntry {
  ensureDataDir();
  const entry: ExecutionLogEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    level,
    category,
    message,
    detail: detail?.slice(0, 1200),
    createdAt: new Date().toISOString(),
  };
  const next = [entry, ...loadExecutionLogs()].slice(0, 250);
  fs.writeFileSync(LOGS_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return entry;
}

export function clearExecutionLogs(): void {
  ensureDataDir();
  fs.writeFileSync(LOGS_FILE, '[]', 'utf-8');
}

/* -------------------------------------------------------------------------- */
/*                              GIT MANAGEMENT                                */
/* -------------------------------------------------------------------------- */

export function inspectGitStatus(): GitStatusReport {
  try {
    const branch = execSync('git branch --show-current', {
      encoding: 'utf-8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim() || 'HEAD';

    const statusOut = execSync('git status --short', {
      encoding: 'utf-8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();

    const changes = statusOut
      ? statusOut.split(/\r?\n/).map((line) => ({
          status: line.slice(0, 2).trim() || 'M',
          path: line.slice(3).trim(),
        }))
      : [];

    let diffStat = '';
    try {
      diffStat = execSync('git diff --stat', {
        encoding: 'utf-8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    } catch {
      diffStat = '';
    }

    let recentCommits: string[] = [];
    try {
      const logOut = execSync('git log -n 8 --oneline', {
        encoding: 'utf-8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      recentCommits = logOut ? logOut.split(/\r?\n/) : [];
    } catch {
      recentCommits = [];
    }

    return { available: true, branch, changes, diffStat, recentCommits };
  } catch (err) {
    return {
      available: false,
      branch: 'unknown',
      changes: [],
      diffStat: '',
      recentCommits: [],
      error: err instanceof Error ? err.message.split('\n')[0] : 'Git repository not initialized.',
    };
  }
}

export async function draftCommitMessage(
  ai: GoogleGenAI,
  model = 'gemini-helium'
): Promise<{ message: string; explanation: string; report: GitStatusReport }> {
  const report = inspectGitStatus();
  if (!report.available) {
    return {
      message: 'chore: initialize repository',
      explanation: report.error ?? 'No Git repository detected in the current workspace.',
      report,
    };
  }

  const summaryInput = [
    `Branch: ${report.branch}`,
    `Modified/Untracked files (${report.changes.length}):`,
    ...report.changes.slice(0, 40).map((c) => `${c.status} ${c.path}`),
    report.diffStat ? `Diff stat:\n${report.diffStat}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model,
    input: `Review these Git repository changes and propose a concise conventional commit message plus a 2-sentence plain-English explanation.\n\n${summaryInput}`,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          message: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['message', 'explanation'],
      },
    },
  });

  const parsed = JSON.parse((interaction.output_text ?? '{}').trim()) as {
    message?: string;
    explanation?: string;
  };

  const commitMsg = parsed.message?.trim() || 'chore: update Suzume workspace';
  const explanation = parsed.explanation?.trim() || 'Summarizes current workspace edits.';
  appendExecutionLog('info', 'git', `Drafted commit message: ${commitMsg}`);
  return { message: commitMsg, explanation, report };
}

/* -------------------------------------------------------------------------- */
/*                           BACKGROUND SCHEDULER                             */
/* -------------------------------------------------------------------------- */

const DEFAULT_SCHEDULED_TASKS: ScheduledTask[] = [
  {
    id: 'sched-default-health',
    name: 'Host resource snapshot',
    kind: 'system_check',
    payload: 'Read CPU, memory availability, and top active processes.',
    intervalMinutes: 30,
    enabled: false,
    nextRunAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    createdAt: new Date().toISOString(),
  },
];

export function loadScheduledTasks(): ScheduledTask[] {
  ensureDataDir();
  try {
    if (!fs.existsSync(SCHEDULER_FILE)) {
      fs.writeFileSync(SCHEDULER_FILE, JSON.stringify(DEFAULT_SCHEDULED_TASKS, null, 2), 'utf-8');
      return DEFAULT_SCHEDULED_TASKS;
    }
    const parsed = JSON.parse(fs.readFileSync(SCHEDULER_FILE, 'utf-8')) as ScheduledTask[];
    return Array.isArray(parsed) ? parsed : DEFAULT_SCHEDULED_TASKS;
  } catch {
    return DEFAULT_SCHEDULED_TASKS;
  }
}

export function saveScheduledTasks(tasks: ScheduledTask[]): void {
  ensureDataDir();
  fs.writeFileSync(SCHEDULER_FILE, JSON.stringify(tasks.slice(0, 40), null, 2), 'utf-8');
}

export function createScheduledTask(input: {
  name: string;
  kind: ScheduledTaskKind;
  payload: string;
  intervalMinutes: number;
}): ScheduledTask[] {
  const interval = Math.min(Math.max(Number(input.intervalMinutes) || 15, 1), 1440);
  const now = Date.now();
  const task: ScheduledTask = {
    id: `sched-${now}-${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim().slice(0, 100),
    kind: input.kind,
    payload: input.payload.trim().slice(0, 600),
    intervalMinutes: interval,
    enabled: true,
    nextRunAt: new Date(now + interval * 60_000).toISOString(),
    createdAt: new Date(now).toISOString(),
  };
  const next = [task, ...loadScheduledTasks()];
  saveScheduledTasks(next);
  appendExecutionLog('task', 'scheduler', `Created scheduled task "${task.name}" (every ${interval}m).`);
  return next;
}

export function executeScheduledTaskById(taskId: string): { task: ScheduledTask; tasks: ScheduledTask[] } {
  const tasks = loadScheduledTasks();
  const idx = tasks.findIndex((t) => t.id === taskId);
  if (idx === -1) throw new Error('Scheduled task not found.');

  const current = tasks[idx];
  const now = Date.now();
  let output = '';
  let status: 'completed' | 'failed' = 'completed';

  try {
    if (current.kind === 'system_check') {
      const snap = getSystemSnapshot();
      const top = listHostProcesses(5);
      output = `Memory free: ${snap.freeMemoryGb}/${snap.totalMemoryGb} GB (${snap.cpus} cores, up ${snap.uptimeHours}h). Top processes: ${top
        .map((p) => `${p.name} (${p.memoryPercent}%)`)
        .join(', ')}.`;
    } else if (current.kind === 'git_status') {
      const git = inspectGitStatus();
      output = git.available
        ? `Branch ${git.branch} — ${git.changes.length} modified/untracked file(s).`
        : git.error || 'Git unavailable.';
    } else if (current.kind === 'ts_check') {
      try {
        execSync('npx tsc --noEmit', { cwd: process.cwd(), encoding: 'utf-8', timeout: 20000 });
        output = 'TypeScript check passed with 0 errors.';
      } catch (err) {
        status = 'failed';
        output = err instanceof Error ? err.message.slice(0, 400) : 'TypeScript check failed.';
      }
    } else {
      output = `Queued autonomous goal check: "${current.payload}" (run manually in Agent Tasks for interactive approval).`;
    }
  } catch (err) {
    status = 'failed';
    output = err instanceof Error ? err.message : 'Scheduled execution error.';
  }

  const updated: ScheduledTask = {
    ...current,
    lastRunAt: new Date(now).toISOString(),
    nextRunAt: new Date(now + current.intervalMinutes * 60_000).toISOString(),
    lastStatus: status,
    lastOutput: output,
  };
  tasks[idx] = updated;
  saveScheduledTasks(tasks);
  appendExecutionLog(
    status === 'failed' ? 'error' : 'task',
    'scheduler',
    `Executed "${updated.name}" (${status}).`,
    output
  );
  return { task: updated, tasks };
}

let schedulerTimer: NodeJS.Timeout | null = null;

export function startBackgroundScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    const tasks = loadScheduledTasks();
    const now = Date.now();
    for (const task of tasks) {
      if (!task.enabled) continue;
      const due = new Date(task.nextRunAt).getTime();
      if (!Number.isNaN(due) && due <= now) {
        try {
          executeScheduledTaskById(task.id);
        } catch {
          // ignore individual task failure so loop stays healthy
        }
      }
    }
  }, 60_000);
}
