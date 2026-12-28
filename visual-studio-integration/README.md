# Suzume Visual Studio 2022 Integration (Phase 3)

This module provides a clean, API-first integration path for Microsoft Visual Studio without fragile mouse/keyboard simulation:

1. **Out-of-process Bridge (`SuzumeVsBridge.cs`)** — inspects `.sln` and `.csproj` structure, runs `dotnet build` / `dotnet test`, captures compiler output, and syncs context to `http://127.0.0.1:8000/api/ide/context`.
2. **In-IDE VSIX Host (Windows 11)** — wrap `SuzumeVsBridge` inside a Visual Studio 2022 Extensibility (`.vsix`) command package using `AsyncPackage` and `EnvDTE80.DTE2` to read the active solution, open document, selected lines, and Error List diagnostics natively.
