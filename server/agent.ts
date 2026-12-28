import type { GoogleGenAI } from '@google/genai';
import type {
  AgentTaskRun,
  AgentTaskStep,
  MemoryEntry,
  PendingApprovalAction,
  SuzumeSettings,
  ToolActionRecord,
} from '../src/types/suzume';
import { appendToolHistory, loadState, saveState, upsertTask } from './storage';
import { SUZUME_PHASE2_TOOLS, classifyToolAction, executeToolAction } from './tools';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatMemoriesContext(memories: MemoryEntry[]): string {
  if (!memories.length) return 'No saved memories yet.';
  return memories
    .slice(0, 20)
    .map((m) => `- [${m.category}] ${m.key}: ${m.value}`)
    .join('\n');
}

export async function runAgentTask(
  ai: GoogleGenAI,
  goal: string,
  settings: SuzumeSettings
): Promise<{
  task: AgentTaskRun;
  newApprovals: PendingApprovalAction[];
  newHistory: ToolActionRecord[];
}> {
  const now = new Date().toISOString();
  const taskId = makeId('task');
  let state = loadState();

  const memoryBlock = formatMemoriesContext(state.memories);
  const systemInstruction = [
    `You are Suzume's Phase 2 Autonomous Task Orchestrator.`,
    `Execute the user's goal step by step using the provided tools.`,
    `When inspecting software projects, start with inspect_project_structure or search_files, then read_document on the most relevant files before summarizing.`,
    `When scaffolding projects (e.g. ASP.NET Core Web API), create real clean files inside workspace_sandbox using manage_file_or_folder.`,
    `When checking environment readiness (e.g. .NET version), run run_terminal_command with "dotnet --version" and report honestly if missing.`,
    `Keep your final summary concise, structured, and honest about what executed locally in workspace_sandbox versus what was queued for Windows 11.`,
    `Persistent user/project memories:\n${memoryBlock}`,
  ].join('\n');

  const task: AgentTaskRun = {
    id: taskId,
    goal,
    status: 'running',
    steps: [],
    createdAt: now,
    updatedAt: now,
  };

  state = upsertTask(state, task);

  const conversationInput: Array<Record<string, unknown>> = [
    { type: 'user_input', content: [{ type: 'text', text: goal }] },
  ];

  const newApprovals: PendingApprovalAction[] = [];
  const newHistory: ToolActionRecord[] = [];
  const MAX_ROUNDS = 5;

  try {
    let finalSummary = '';

    for (let round = 0; round < MAX_ROUNDS; round++) {
      // Check if task was cancelled externally
      const freshState = loadState();
      const freshTask = freshState.tasks.find((t) => t.id === taskId);
      if (freshTask && freshTask.status === 'cancelled') {
        return { task: freshTask, newApprovals, newHistory };
      }

      const interaction = await ai.interactions.create({
        model: settings.aiModel || 'gemini-helium',
        input: conversationInput as never,
        system_instruction: systemInstruction,
        tools: SUZUME_PHASE2_TOOLS,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const steps = interaction.steps ?? [];
      const functionCalls = steps.filter(
        (step): step is Extract<typeof step, { type: 'function_call' }> =>
          step.type === 'function_call'
      );

      if (functionCalls.length === 0) {
        finalSummary = (interaction.output_text ?? '').trim();
        break;
      }

      conversationInput.push(...(steps as unknown as Array<Record<string, unknown>>));

      let pausedForApproval = false;

      for (const call of functionCalls) {
        const args = (call.arguments ?? {}) as Record<string, unknown>;
        const classification = classifyToolAction(call.name, args, settings.requireApproval);
        const actionId = makeId('act');
        const stepId = makeId('step');
        const startedAt = new Date().toISOString();

        if (classification.requiresApproval) {
          pausedForApproval = true;
          const pendingRecord: PendingApprovalAction = {
            id: actionId,
            callId: call.id,
            toolName: call.name,
            arguments: args,
            riskLevel: classification.riskLevel,
            summary: classification.summary,
            windowsCommand: classification.windowsCommand,
            status: 'awaiting_approval',
            result: 'Paused waiting for explicit user approval before running this step.',
            createdAt: startedAt,
            messageId: taskId,
            taskId,
            userPrompt: goal,
          };
          newApprovals.push(pendingRecord);
          newHistory.push(pendingRecord);

          const taskStep: AgentTaskStep = {
            id: stepId,
            index: task.steps.length + 1,
            title: classification.summary,
            toolName: call.name,
            arguments: args,
            status: 'awaiting_approval',
            output: pendingRecord.result,
            windowsCommand: classification.windowsCommand,
            actionId,
            startedAt,
          };
          task.steps.push(taskStep);

          conversationInput.push({
            type: 'function_result',
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({
              status: 'awaiting_approval',
              summary: classification.summary,
              note: 'Pause execution here and summarize completed steps plus the pending approval needed.',
            }),
          });
        } else {
          const outcome = executeToolAction(call.name, args, settings);
          const finishedAt = new Date().toISOString();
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
            createdAt: startedAt,
            resolvedAt: finishedAt,
          };
          newHistory.push(record);

          const stepStatus =
            outcome.status === 'failed'
              ? 'failed'
              : outcome.status === 'queued_windows'
                ? 'queued_windows'
                : 'completed';

          const taskStep: AgentTaskStep = {
            id: stepId,
            index: task.steps.length + 1,
            title: classification.summary,
            toolName: call.name,
            arguments: args,
            status: stepStatus,
            output: outcome.result.slice(0, 1800),
            windowsCommand: classification.windowsCommand,
            actionId,
            startedAt,
            finishedAt,
          };
          task.steps.push(taskStep);

          conversationInput.push({
            type: 'function_result',
            call_id: call.id,
            name: call.name,
            result: JSON.stringify(outcome),
          });
        }
      }

      task.status = pausedForApproval ? 'awaiting_approval' : 'running';
      task.updatedAt = new Date().toISOString();
      state = loadState();
      state = upsertTask(state, task);

      if (pausedForApproval) {
        finalSummary = `Paused after ${task.steps.length} step(s). Approve or deny the pending action to continue.`;
        break;
      }
    }

    task.summary =
      finalSummary ||
      `Completed ${task.steps.length} step(s) for "${goal}".`;
    if (task.status !== 'awaiting_approval') {
      task.status = task.steps.some((s) => s.status === 'failed') ? 'failed' : 'completed';
    }
    task.updatedAt = new Date().toISOString();

    state = loadState();
    state = upsertTask(state, task);
    if (newHistory.length > 0) {
      state = appendToolHistory(state, newHistory);
    }
    if (newApprovals.length > 0) {
      state = {
        ...state,
        pendingApprovals: [...newApprovals, ...state.pendingApprovals],
      };
      saveState(state);
    }

    return { task, newApprovals, newHistory };
  } catch (err) {
    task.status = 'failed';
    task.error = err instanceof Error ? err.message : 'Agent execution failed.';
    task.summary = task.error;
    task.updatedAt = new Date().toISOString();
    state = loadState();
    upsertTask(state, task);
    return { task, newApprovals, newHistory };
  }
}
