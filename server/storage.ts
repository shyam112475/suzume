import fs from 'fs';
import path from 'path';
import type {
  AgentTaskRun,
  AppStatePayload,
  ConversationMessage,
  MemoryEntry,
  PendingApprovalAction,
  SuzumeSettings,
  ToolActionRecord,
} from '../src/types/suzume';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(DATA_DIR, 'suzume_state.json');
export const SANDBOX_ROOT = path.resolve(process.cwd(), 'workspace_sandbox');

export const DEFAULT_SETTINGS: SuzumeSettings = {
  wakeWord: 'Hey Suzume',
  activationMode: 'wake_word',
  autoSpeak: true,
  ttsProvider: 'gemini',
  ttsVoice: 'Kore',
  aiModel: 'gemini-helium',
  continuousSilenceMs: 1400,
  projectRootHint: 'C:\\Users\\Developer\\Projects',
  theme: 'light',
  requireApproval: {
    open_application: false,
    close_application: true,
    open_website: false,
    keyboard_mouse_action: true,
    take_screenshot: false,
    file_create_write: false,
    file_delete: true,
    run_powershell_command: true,
    run_terminal_command: false,
    manage_process: true,
  },
};

function createWelcomeState(): AppStatePayload {
  const now = new Date().toISOString();
  return {
    messages: [
      {
        id: 'msg-welcome',
        role: 'assistant',
        text: 'Hello. I am Suzume, now running Phase 2 with multi-step task planning, persistent memory, recursive file search, safe terminal inspection, and process monitoring. Ask a question or switch on Multi-step task mode to plan and run workflows.',
        source: 'text',
        timestamp: now,
      },
    ],
    settings: DEFAULT_SETTINGS,
    pendingApprovals: [],
    commandHistory: [],
    memories: [
      {
        id: 'mem-default-1',
        key: 'primary_stack',
        value: 'ASP.NET Core Web API (C#), SQL Server, React + TypeScript on Windows 11',
        category: 'preference',
        source: 'user',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'mem-default-2',
        key: 'sample_project_location',
        value: 'workspace_sandbox/SampleBookEWS contains a sample C# ASP.NET project for testing Phase 2 search and inspection.',
        category: 'project',
        source: 'user',
        createdAt: now,
        updatedAt: now,
      },
    ],
    tasks: [],
  };
}

function seedSampleProject(): void {
  const sampleDir = path.join(SANDBOX_ROOT, 'SampleBookEWS');
  if (fs.existsSync(sampleDir)) return;

  fs.mkdirSync(path.join(sampleDir, 'Controllers'), { recursive: true });
  fs.mkdirSync(path.join(sampleDir, 'Repositories'), { recursive: true });
  fs.mkdirSync(path.join(sampleDir, 'Models'), { recursive: true });

  fs.writeFileSync(
    path.join(sampleDir, 'SampleBookEWS.csproj'),
    `<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.Data.SqlClient" Version="5.2.2" />
    <PackageReference Include="Swashbuckle.AspNetCore" Version="6.8.1" />
  </ItemGroup>
</Project>
`,
    'utf-8'
  );

  fs.writeFileSync(
    path.join(sampleDir, 'Program.cs'),
    `using SampleBookEWS.Repositories;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddControllers();
builder.Services.AddScoped<BookOrderRepository>();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

var app = builder.Build();
app.UseSwagger();
app.UseSwaggerUI();
app.MapControllers();
app.Run();
`,
    'utf-8'
  );

  fs.writeFileSync(
    path.join(sampleDir, 'Models', 'BookOrder.cs'),
    `namespace SampleBookEWS.Models;

public sealed record BookOrder(
    int OrderId,
    string CustomerPhone,
    string BookTitle,
    decimal TotalAmount,
    DateTime CreatedAt
);
`,
    'utf-8'
  );

  fs.writeFileSync(
    path.join(sampleDir, 'Repositories', 'BookOrderRepository.cs'),
    `using Microsoft.Data.SqlClient;
using SampleBookEWS.Models;

namespace SampleBookEWS.Repositories;

public sealed class BookOrderRepository(IConfiguration configuration)
{
    private readonly string _connectionString =
        configuration.GetConnectionString("DefaultConnection") ?? string.Empty;

    public async Task<IReadOnlyList<string>> FindDuplicateNumbersAsync(CancellationToken ct = default)
    {
        const string sql = @"
            SELECT CustomerPhone, COUNT(*) AS Total
            FROM BookOrders
            WHERE CreatedAt >= DATEADD(MONTH, -3, GETDATE())
            GROUP BY CustomerPhone
            HAVING COUNT(*) > 1;";

        var duplicates = new List<string>();
        await using var connection = new SqlConnection(_connectionString);
        await connection.OpenAsync(ct);
        await using var command = new SqlCommand(sql, connection);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            duplicates.Add(reader.GetString(0));
        }
        return duplicates;
    }

    public async Task<IReadOnlyList<BookOrder>> GetRecentOrdersAsync(int top = 25, CancellationToken ct = default)
    {
        const string sql = @"
            SELECT TOP (@Top) OrderId, CustomerPhone, BookTitle, TotalAmount, CreatedAt
            FROM BookOrders
            ORDER BY CreatedAt DESC;";

        var orders = new List<BookOrder>();
        await using var connection = new SqlConnection(_connectionString);
        await connection.OpenAsync(ct);
        await using var command = new SqlCommand(sql, connection);
        command.Parameters.AddWithValue("@Top", top);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            orders.Add(new BookOrder(
                reader.GetInt32(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.GetDecimal(3),
                reader.GetDateTime(4)
            ));
        }
        return orders;
    }
}
`,
    'utf-8'
  );

  fs.writeFileSync(
    path.join(sampleDir, 'Controllers', 'OrdersController.cs'),
    `using Microsoft.AspNetCore.Mvc;
using SampleBookEWS.Repositories;

namespace SampleBookEWS.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class OrdersController(BookOrderRepository repository) : ControllerBase
{
    [HttpGet("recent")]
    public async Task<IActionResult> GetRecent(CancellationToken ct)
    {
        var orders = await repository.GetRecentOrdersAsync(25, ct);
        return Ok(orders);
    }

    [HttpGet("duplicates")]
    public async Task<IActionResult> RemoveDuplicateNumbers(CancellationToken ct)
    {
        var duplicates = await repository.FindDuplicateNumbersAsync(ct);
        return Ok(new { count = duplicates.Count, numbers = duplicates });
    }
}
`,
    'utf-8'
  );
}

export function ensureDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(SANDBOX_ROOT)) {
    fs.mkdirSync(SANDBOX_ROOT, { recursive: true });
  }
  const readmePath = path.join(SANDBOX_ROOT, 'Desktop_Notes.txt');
  if (!fs.existsSync(readmePath)) {
    fs.writeFileSync(
      readmePath,
      'Suzume Phase 2 Sandbox\n\nUse voice or Agent Tasks to inspect SampleBookEWS, search C# files for SQL queries, read documents, or scaffold new projects safely inside this directory.\n',
      'utf-8'
    );
  }
  seedSampleProject();
}

export function loadState(): AppStatePayload {
  ensureDirectories();
  const defaults = createWelcomeState();
  try {
    if (!fs.existsSync(STATE_FILE)) {
      saveState(defaults);
      return defaults;
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppStatePayload>;
    return {
      messages: Array.isArray(parsed.messages) ? parsed.messages.slice(-100) : defaults.messages,
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
        requireApproval: {
          ...DEFAULT_SETTINGS.requireApproval,
          ...(parsed.settings?.requireApproval ?? {}),
        },
      },
      pendingApprovals: Array.isArray(parsed.pendingApprovals) ? parsed.pendingApprovals : [],
      commandHistory: Array.isArray(parsed.commandHistory) ? parsed.commandHistory.slice(-200) : [],
      memories: Array.isArray(parsed.memories) && parsed.memories.length > 0
        ? parsed.memories.slice(0, 200)
        : defaults.memories,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks.slice(0, 60) : [],
    };
  } catch {
    saveState(defaults);
    return defaults;
  }
}

export function saveState(state: AppStatePayload): void {
  ensureDirectories();
  const trimmed: AppStatePayload = {
    messages: state.messages.slice(-100).map((m) => ({
      ...m,
      audioBase64: undefined,
    })),
    settings: state.settings,
    pendingApprovals: state.pendingApprovals.slice(-50),
    commandHistory: state.commandHistory.slice(-200),
    memories: state.memories.slice(0, 200),
    tasks: state.tasks.slice(0, 60),
  };
  fs.writeFileSync(STATE_FILE, JSON.stringify(trimmed, null, 2), 'utf-8');
}

export function appendMessage(state: AppStatePayload, message: ConversationMessage): AppStatePayload {
  const next: AppStatePayload = {
    ...state,
    messages: [...state.messages, message],
  };
  saveState(next);
  return next;
}

export function appendToolHistory(state: AppStatePayload, records: ToolActionRecord[]): AppStatePayload {
  const next: AppStatePayload = {
    ...state,
    commandHistory: [...records, ...state.commandHistory].slice(0, 200),
  };
  saveState(next);
  return next;
}

export function upsertMemory(state: AppStatePayload, entry: MemoryEntry): AppStatePayload {
  const existingIdx = state.memories.findIndex(
    (m) => m.id === entry.id || m.key.toLowerCase() === entry.key.toLowerCase()
  );
  const memories =
    existingIdx >= 0
      ? state.memories.map((m, idx) =>
          idx === existingIdx
            ? { ...m, ...entry, id: m.id, createdAt: m.createdAt, updatedAt: new Date().toISOString() }
            : m
        )
      : [entry, ...state.memories];
  const next: AppStatePayload = { ...state, memories };
  saveState(next);
  return next;
}

export function deleteMemory(state: AppStatePayload, id: string): AppStatePayload {
  const next: AppStatePayload = {
    ...state,
    memories: state.memories.filter((m) => m.id !== id),
  };
  saveState(next);
  return next;
}

export function upsertTask(state: AppStatePayload, task: AgentTaskRun): AppStatePayload {
  const exists = state.tasks.some((t) => t.id === task.id);
  const tasks = exists
    ? state.tasks.map((t) => (t.id === task.id ? { ...task, updatedAt: new Date().toISOString() } : t))
    : [task, ...state.tasks];
  const next: AppStatePayload = { ...state, tasks: tasks.slice(0, 60) };
  saveState(next);
  return next;
}

export function upsertPendingApproval(
  state: AppStatePayload,
  pending: PendingApprovalAction
): AppStatePayload {
  const exists = state.pendingApprovals.some((item) => item.id === pending.id);
  const pendingApprovals = exists
    ? state.pendingApprovals.map((item) => (item.id === pending.id ? pending : item))
    : [pending, ...state.pendingApprovals];
  const next: AppStatePayload = { ...state, pendingApprovals };
  saveState(next);
  return next;
}

export function clearHistory(state: AppStatePayload): AppStatePayload {
  const next: AppStatePayload = {
    ...state,
    messages: createWelcomeState().messages,
    pendingApprovals: [],
    commandHistory: [],
  };
  saveState(next);
  return next;
}
