using System.Diagnostics;
using System.Net.Http;
using System.Text;
using System.Text.Json;

namespace Suzume.VisualStudioBridge;

/// <summary>
/// Companion bridge for Microsoft Visual Studio 2022 solutions.
/// Discovers .sln/.csproj structure, runs dotnet build/test, captures diagnostics,
/// and posts context to the local Suzume FastAPI server.
/// For full in-IDE commands, reference EnvDTE / Microsoft.VisualStudio.SDK inside a VSIX package.
/// </summary>
public sealed class SuzumeVsBridge
{
    private readonly HttpClient _http = new() { BaseAddress = new Uri("http://127.0.0.1:8000") };

    public async Task SyncSolutionContextAsync(string solutionPath, CancellationToken ct = default)
    {
        var root = Path.GetDirectoryName(solutionPath) ?? Directory.GetCurrentDirectory();
        var projects = Directory.GetFiles(root, "*.csproj", SearchOption.AllDirectories)
            .Select(p => Path.GetRelativePath(root, p))
            .ToArray();

        var payload = new
        {
            ide = "visual_studio",
            workspace_root = root,
            solution_file = Path.GetFileName(solutionPath),
            open_files = projects,
            selected_text = string.Empty,
            diagnostics = Array.Empty<object>()
        };

        using var content = new StringContent(
            JsonSerializer.Serialize(payload),
            Encoding.UTF8,
            "application/json"
        );
        using var response = await _http.PostAsync("/api/ide/context", content, ct);
        response.EnsureSuccessStatusCode();
    }

    public (int ExitCode, string Output) BuildSolution(string targetPath)
    {
        var psi = new ProcessStartInfo
        {
            FileName = "dotnet",
            Arguments = $"build \"{targetPath}\" --nologo",
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        using var process = Process.Start(psi) ?? throw new InvalidOperationException("Failed to start dotnet CLI.");
        var stdout = process.StandardOutput.ReadToEnd();
        var stderr = process.StandardError.ReadToEnd();
        process.WaitForExit();
        return (process.ExitCode, string.IsNullOrWhiteSpace(stderr) ? stdout : $"{stdout}\n{stderr}".Trim());
    }

    public (int ExitCode, string Output) RunTests(string targetPath)
    {
        var psi = new ProcessStartInfo
        {
            FileName = "dotnet",
            Arguments = $"test \"{targetPath}\" --nologo --verbosity minimal",
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        using var process = Process.Start(psi) ?? throw new InvalidOperationException("Failed to start dotnet test.");
        var stdout = process.StandardOutput.ReadToEnd();
        var stderr = process.StandardError.ReadToEnd();
        process.WaitForExit();
        return (process.ExitCode, string.IsNullOrWhiteSpace(stderr) ? stdout : $"{stdout}\n{stderr}".Trim());
    }
}
