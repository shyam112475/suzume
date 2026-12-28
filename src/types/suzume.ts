export type AssistantMode = 'idle' | 'listening' | 'paused' | 'thinking' | 'speaking' | 'awaiting_approval' | 'error';

export type ActivationMode = 'push_to_talk' | 'wake_word' | 'continuous';

export type ToolRiskLevel = 'safe' | 'moderate' | 'sensitive';

export type ExecutionStatus =
  | 'completed'
  | 'awaiting_approval'
  | 'approved_executed'
  | 'queued_windows'
  | 'denied'
  | 'failed';

export type TtsProvider = 'gemini' | 'browser';

export type TtsVoice = 'Kore' | 'Puck' | 'Zephyr' | 'Charon' | 'Fenrir';

export interface ToolActionRecord {
  id: string;
  callId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  riskLevel: ToolRiskLevel;
  summary: string;
  windowsCommand?: string;
  status: ExecutionStatus;
  result?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  source: 'voice' | 'text';
  timestamp: string;
  actions?: ToolActionRecord[];
  error?: string;
  audioBase64?: string;
}

export interface PermissionPolicy {
  open_application: boolean;
  close_application: boolean;
  open_website: boolean;
  keyboard_mouse_action: boolean;
  take_screenshot: boolean;
  file_create_write: boolean;
  file_delete: boolean;
  run_powershell_command: boolean;
  run_terminal_command: boolean;
  manage_process: boolean;
}

export interface SuzumeSettings {
  wakeWord: string;
  activationMode: ActivationMode;
  autoSpeak: boolean;
  ttsProvider: TtsProvider;
  ttsVoice: TtsVoice;
  aiModel: 'gemini-helium' | 'gemini-3.5-flash-lite';
  continuousSilenceMs: number;
  projectRootHint: string;
  theme: 'light' | 'dark';
  requireApproval: PermissionPolicy;
}

export type MemoryCategory = 'preference' | 'project' | 'environment' | 'note';

export interface MemoryEntry {
  id: string;
  key: string;
  value: string;
  category: MemoryCategory;
  source: 'user' | 'agent';
  createdAt: string;
  updatedAt: string;
}

export type TaskStepStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'awaiting_approval'
  | 'queued_windows'
  | 'failed'
  | 'skipped'
  | 'cancelled';

export interface AgentTaskStep {
  id: string;
  index: number;
  title: string;
  toolName?: string;
  arguments?: Record<string, unknown>;
  status: TaskStepStatus;
  output?: string;
  windowsCommand?: string;
  error?: string;
  actionId?: string;
  startedAt?: string;
  finishedAt?: string;
}

export type AgentTaskStatus =
  | 'planning'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface AgentTaskRun {
  id: string;
  goal: string;
  status: AgentTaskStatus;
  steps: AgentTaskStep[];
  summary?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProcessEntry {
  pid: number;
  name: string;
  cpuPercent: number;
  memoryPercent: number;
  windowTitle?: string;
}

export interface SystemSnapshot {
  platform: string;
  arch: string;
  hostname: string;
  nodeVersion: string;
  cpus: number;
  totalMemoryGb: number;
  freeMemoryGb: number;
  uptimeHours: number;
  sandboxRoot: string;
  sandboxFiles: Array<{ name: string; type: 'file' | 'folder'; sizeBytes: number; modifiedAt: string }>;
  environmentTools: {
    python: string;
    node: string;
    npm: string;
    git: string;
    dotnet: string;
    pipAvailable: boolean;
  };
  runningMode: 'web-sandbox' | 'windows-local';
}

export interface DesktopPackageFile {
  path: string;
  language: string;
  description: string;
  content: string;
}

export interface PendingApprovalAction extends ToolActionRecord {
  messageId: string;
  taskId?: string;
  previousInteractionId?: string;
  userPrompt: string;
}

export interface DiffLine {
  kind: 'context' | 'removed' | 'added';
  oldLine?: number;
  newLine?: number;
  text: string;
}

export type CodePatchStatus = 'pending' | 'applied' | 'rejected' | 'rolled_back';

export interface CodePatchProposal {
  id: string;
  request: string;
  targetFile: string;
  changeType: 'modify' | 'create';
  explanation: string;
  originalSnippet: string;
  proposedSnippet: string;
  diffLines: DiffLine[];
  status: CodePatchStatus;
  hasBackup: boolean;
  createdAt: string;
  resolvedAt?: string;
}

export interface ProjectSymbol {
  name: string;
  kind: 'class' | 'record' | 'interface' | 'method' | 'function' | 'component';
  file: string;
  line: number;
}

export interface SymbolReference {
  file: string;
  line: number;
  preview: string;
}

export interface BuildCheckResult {
  tool: string;
  command: string;
  status: 'passed' | 'failed' | 'unavailable';
  output: string;
  checkedAt: string;
}

export type ScheduledTaskKind = 'system_check' | 'git_status' | 'agent_goal' | 'ts_check';

export interface ScheduledTask {
  id: string;
  name: string;
  kind: ScheduledTaskKind;
  payload: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt?: string;
  nextRunAt: string;
  lastStatus?: 'completed' | 'failed' | 'cancelled';
  lastOutput?: string;
  createdAt: string;
}

export type ExecutionLogLevel = 'info' | 'warning' | 'error' | 'approval' | 'task';

export interface ExecutionLogEntry {
  id: string;
  level: ExecutionLogLevel;
  category: string;
  message: string;
  detail?: string;
  createdAt: string;
}

export interface GitStatusReport {
  available: boolean;
  branch: string;
  changes: Array<{ status: string; path: string }>;
  diffStat: string;
  recentCommits: string[];
  error?: string;
}

export interface AppStatePayload {
  messages: ConversationMessage[];
  settings: SuzumeSettings;
  pendingApprovals: PendingApprovalAction[];
  commandHistory: ToolActionRecord[];
  memories: MemoryEntry[];
  tasks: AgentTaskRun[];
  codePatches?: CodePatchProposal[];
}

export type ActiveNavSection =
  | 'assistant'
  | 'coding'
  | 'tasks'
  | 'automation'
  | 'memory'
  | 'permissions'
  | 'history'
  | 'sandbox'
  | 'desktop_package'
  | 'settings';
