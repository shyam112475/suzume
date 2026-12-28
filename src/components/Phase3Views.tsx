import {
  Check,
  Code2,
  FileCode,
  GitBranch,
  Hammer,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import type {
  BuildCheckResult,
  CodePatchProposal,
  ProjectSymbol,
  SymbolReference,
} from '../types/suzume';

const SAMPLE_CODING_PROMPTS = [
  'Update the SQL query in SampleBookEWS/Repositories/BookOrderRepository.cs to check duplicate numbers from the previous four months.',
  'Add try/catch exception handling with ProblemDetails logging to RemoveDuplicateNumbers in SampleBookEWS/Controllers/OrdersController.cs.',
  'Create a new EmployeeRepository.cs class inside SampleBookEWS/Repositories/ for employee CRUD operations.',
  'Create a React component SampleBookEWS/EmployeeDashboard.tsx showing an employee directory table.',
];

function patchStatusLabel(status: CodePatchProposal['status']): string {
  switch (status) {
    case 'pending':
      return 'Pending review';
    case 'applied':
      return 'Applied';
    case 'rejected':
      return 'Rejected';
    case 'rolled_back':
      return 'Rolled back';
  }
}

function patchStatusColor(status: CodePatchProposal['status']): string {
  switch (status) {
    case 'pending':
      return 'text-amber-700 dark:text-amber-400';
    case 'applied':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'rejected':
    case 'rolled_back':
      return 'text-slate-500 dark:text-slate-400';
  }
}

export function CodingAgentView({
  onOpenPackage,
  onNotify,
}: {
  onOpenPackage: () => void;
  onNotify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<'diffs' | 'symbols' | 'build'>('diffs');
  const [files, setFiles] = useState<string[]>([]);
  const [symbols, setSymbols] = useState<ProjectSymbol[]>([]);
  const [patches, setPatches] = useState<CodePatchProposal[]>([]);
  const [requestText, setRequestText] = useState('');
  const [targetFile, setTargetFile] = useState('');
  const [proposing, setProposing] = useState(false);

  const [symbolFilter, setSymbolFilter] = useState('');
  const [activeRefSymbol, setActiveRefSymbol] = useState<string | null>(null);
  const [references, setReferences] = useState<SymbolReference[]>([]);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [selectedFileText, setSelectedFileText] = useState('');

  const [buildResults, setBuildResults] = useState<BuildCheckResult[]>([]);
  const [buildingKind, setBuildingKind] = useState<'dotnet' | 'typescript' | null>(null);

  const loadOverview = async () => {
    try {
      const res = await fetch('/api/coding/overview');
      if (res.ok) {
        const data = (await res.json()) as {
          files: string[];
          symbols: ProjectSymbol[];
          patches: CodePatchProposal[];
        };
        setFiles(data.files ?? []);
        setSymbols(data.symbols ?? []);
        setPatches(data.patches ?? []);
      }
    } catch {
      onNotify('Failed to load coding workspace overview.');
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const handlePropose = async (promptOverride?: string) => {
    const prompt = (promptOverride ?? requestText).trim();
    if (!prompt || proposing) return;
    setProposing(true);
    try {
      const res = await fetch('/api/coding/propose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request: prompt, targetFile: targetFile || undefined }),
      });
      const data = (await res.json()) as { patches?: CodePatchProposal[]; error?: string };
      if (!res.ok) {
        onNotify(data.error ?? 'Failed to generate code proposal.');
        return;
      }
      setRequestText('');
      if (data.patches) setPatches(data.patches);
      setTab('diffs');
    } catch {
      onNotify('Error contacting coding agent.');
    } finally {
      setProposing(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handlePropose();
  };

  const handlePatchAction = async (id: string, action: 'apply' | 'reject' | 'rollback') => {
    const res = await fetch(`/api/coding/patches/${encodeURIComponent(id)}/${action}`, {
      method: 'POST',
    });
    const data = (await res.json()) as {
      patches?: CodePatchProposal[];
      files?: string[];
      symbols?: ProjectSymbol[];
      error?: string;
    };
    if (!res.ok) {
      onNotify(data.error ?? `Failed to ${action} patch.`);
      return;
    }
    if (data.patches) setPatches(data.patches);
    if (data.files) setFiles(data.files);
    if (data.symbols) setSymbols(data.symbols);
    onNotify(
      action === 'apply'
        ? 'Applied targeted code change (backup snapshot saved).'
        : action === 'rollback'
          ? 'Rolled back file to its exact previous snapshot.'
          : 'Proposal rejected.'
    );
  };

  const handleFindReferences = async (symbolName: string) => {
    setActiveRefSymbol(symbolName);
    const res = await fetch(`/api/coding/references?symbol=${encodeURIComponent(symbolName)}`);
    if (res.ok) {
      const data = (await res.json()) as { references: SymbolReference[] };
      setReferences(data.references ?? []);
    }
  };

  const handleInspectFile = async (rel: string) => {
    setSelectedFile(rel);
    const res = await fetch(`/api/sandbox?path=${encodeURIComponent(rel)}`);
    if (res.ok) {
      const data = (await res.json()) as { content?: string };
      setSelectedFileText(data.content ?? '');
    }
  };

  const handleRunBuild = async (kind: 'dotnet' | 'typescript') => {
    setBuildingKind(kind);
    try {
      const res = await fetch('/api/coding/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind }),
      });
      if (res.ok) {
        const data = (await res.json()) as { result: BuildCheckResult };
        setBuildResults((prev) => [data.result, ...prev.slice(0, 5)]);
      }
    } finally {
      setBuildingKind(null);
    }
  };

  const filteredSymbols = useMemo(() => {
    const q = symbolFilter.trim().toLowerCase();
    if (!q) return symbols;
    return symbols.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.file.toLowerCase().includes(q) ||
        s.kind.toLowerCase().includes(q)
    );
  }, [symbols, symbolFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            AI Coding Agent
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Inspect symbols, find references, propose targeted before/after diffs with rollback backups, and bridge to VS Code and Visual Studio.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setTab('diffs')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'diffs'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Edits & Diffs
          </button>
          <button
            type="button"
            onClick={() => setTab('symbols')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'symbols'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Symbols & Files
          </button>
          <button
            type="button"
            onClick={() => setTab('build')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'build'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            IDE & Build
          </button>
        </div>
      </div>

      {tab === 'diffs' ? (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-4">
            <form onSubmit={handleFormSubmit} className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <input
                  type="text"
                  value={requestText}
                  onChange={(e) => setRequestText(e.target.value)}
                  placeholder="Describe a targeted code modification or new file..."
                  className="md:col-span-8 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm"
                />
                <select
                  value={targetFile}
                  onChange={(e) => setTargetFile(e.target.value)}
                  className="md:col-span-2 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-mono"
                >
                  <option value="">Auto-detect file</option>
                  {files.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={!requestText.trim() || proposing}
                  className="md:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-40 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {proposing ? 'Drafting...' : 'Propose diff'}
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {SAMPLE_CODING_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  disabled={proposing}
                  onClick={() => void handlePropose(sample)}
                  className="text-left px-3 py-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 transition-colors disabled:opacity-50"
                >
                  {sample}
                </button>
              ))}
            </div>
          </section>

          <section className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Proposed & applied changes ({patches.length})
            </h3>
            {patches.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] px-6 py-14 text-center">
                <Code2 className="w-5 h-5 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  No diff proposals yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                  Request a change above to preview a targeted line-by-line before/after diff before Suzume touches any source file.
                </p>
              </div>
            ) : (
              patches.map((patch) => (
                <article
                  key={patch.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] overflow-hidden"
                >
                  <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {patch.targetFile}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500 dark:text-slate-400 capitalize">
                          {patch.changeType}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className={`font-semibold ${patchStatusColor(patch.status)}`}>
                          {patchStatusLabel(patch.status)}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-200">
                        {patch.explanation}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {patch.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handlePatchAction(patch.id, 'reject')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePatchAction(patch.id, 'apply')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Apply change
                          </button>
                        </>
                      ) : null}
                      {patch.status === 'applied' && patch.hasBackup ? (
                        <button
                          type="button"
                          onClick={() => void handlePatchAction(patch.id, 'rollback')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Rollback
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="bg-slate-50 dark:bg-[#0B0F17] overflow-x-auto max-h-96">
                    <table className="w-full text-[11px] font-mono border-collapse">
                      <tbody>
                        {patch.diffLines.map((line, idx) => (
                          <tr
                            key={`${patch.id}-l-${idx}`}
                            className={
                              line.kind === 'added'
                                ? 'bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                                : line.kind === 'removed'
                                  ? 'bg-red-500/10 text-red-900 dark:text-red-200'
                                  : 'text-slate-600 dark:text-slate-400'
                            }
                          >
                            <td className="w-10 px-2 py-0.5 text-right select-none text-slate-400 tabular-nums border-r border-slate-200/60 dark:border-slate-800/60">
                              {line.oldLine ?? ''}
                            </td>
                            <td className="w-10 px-2 py-0.5 text-right select-none text-slate-400 tabular-nums border-r border-slate-200/60 dark:border-slate-800/60">
                              {line.newLine ?? ''}
                            </td>
                            <td className="w-5 px-1.5 py-0.5 text-center select-none font-bold">
                              {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                            </td>
                            <td className="px-2 py-0.5 whitespace-pre">{line.text || ' '}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              ))
            )}
          </section>
        </div>
      ) : tab === 'symbols' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] overflow-hidden flex flex-col">
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800">
              <label className="relative block">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={symbolFilter}
                  onChange={(e) => setSymbolFilter(e.target.value)}
                  placeholder="Filter classes, methods, records..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
                />
              </label>
            </div>
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70 max-h-[480px] overflow-y-auto">
              {filteredSymbols.map((sym, i) => (
                <div
                  key={`${sym.file}-${sym.name}-${sym.line}-${i}`}
                  className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <button
                    type="button"
                    onClick={() => void handleInspectFile(sym.file)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {sym.name}
                      </span>
                      <span className="text-slate-400">· {sym.kind}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {sym.file}:{sym.line}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleFindReferences(sym.name)}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 whitespace-nowrap"
                  >
                    Find refs
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5">
            {activeRefSymbol ? (
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    References to <span className="font-mono">{activeRefSymbol}</span> ({references.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() => setActiveRefSymbol(null)}
                    className="text-xs text-slate-400 hover:text-slate-600"
                  >
                    Clear
                  </button>
                </div>
                <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70 max-h-44 overflow-y-auto">
                  {references.map((r, idx) => (
                    <button
                      key={`${r.file}-${r.line}-${idx}`}
                      type="button"
                      onClick={() => void handleInspectFile(r.file)}
                      className="w-full text-left py-2 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <div className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                        {r.file}:{r.line}
                      </div>
                      <div className="text-xs font-mono text-slate-700 dark:text-slate-300 truncate">
                        {r.preview}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {selectedFile ?? 'Workspace files'}
                </span>
                {selectedFile ? (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetFile(selectedFile);
                      setTab('diffs');
                    }}
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                  >
                    Propose edit
                  </button>
                ) : null}
              </div>
              {selectedFile ? (
                <pre className="p-4 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-[#0B0F17] max-h-96 overflow-auto">
                  {selectedFileText}
                </pre>
              ) : (
                <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70 max-h-96 overflow-y-auto">
                  {files.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => void handleInspectFile(f)}
                      className="w-full px-4 py-2.5 flex items-center gap-2 text-xs font-mono text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-left"
                    >
                      <FileCode className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{f}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <GitBranch className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                VS Code Extension
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Dedicated extension inside <span className="font-mono">vscode-extension/</span> using the real VS Code API: active workspace detection, selected code capture, diagnostics streaming, native <span className="font-mono">vscode.diff</span> preview, and approved <span className="font-mono">WorkspaceEdit</span> writes.
              </p>
              <button
                type="button"
                onClick={onOpenPackage}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Browse extension source in Desktop Package
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Code2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Microsoft Visual Studio Bridge
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                C# integration inside <span className="font-mono">visual-studio-integration/SuzumeVsBridge.cs</span> supporting solution inspection, project structure discovery, MSBuild/<span className="font-mono">dotnet build</span> error capture, and approved file updates via the local FastAPI bridge.
              </p>
              <button
                type="button"
                onClick={onOpenPackage}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Browse C# bridge source in Desktop Package
              </button>
            </div>
          </div>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Compiler & build verification
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Run real diagnostics checks against the current environment.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={buildingKind !== null}
                  onClick={() => void handleRunBuild('typescript')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <Hammer className="w-3.5 h-3.5" />
                  {buildingKind === 'typescript' ? 'Checking...' : 'Check TypeScript'}
                </button>
                <button
                  type="button"
                  disabled={buildingKind !== null}
                  onClick={() => void handleRunBuild('dotnet')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Hammer className="w-3.5 h-3.5" />
                  {buildingKind === 'dotnet' ? 'Building...' : 'Build SampleBookEWS (.NET)'}
                </button>
              </div>
            </div>

            {buildResults.length > 0 ? (
              <div className="space-y-3">
                {buildResults.map((res, idx) => (
                  <div
                    key={`${res.command}-${idx}`}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {res.command}
                      </span>
                      <span
                        className={`font-semibold capitalize ${
                          res.status === 'passed'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : res.status === 'unavailable'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {res.status}
                      </span>
                    </div>
                    <pre className="text-[11px] font-mono text-slate-600 dark:text-slate-400 whitespace-pre-wrap max-h-40 overflow-auto">
                      {res.output}
                    </pre>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}
