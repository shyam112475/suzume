import type { GoogleGenAI } from '@google/genai';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import type {
  BuildCheckResult,
  CodePatchProposal,
  DiffLine,
  ProjectSymbol,
  SymbolReference,
} from '../src/types/suzume';
import { SANDBOX_ROOT, ensureDirectories } from './storage';
import { resolveSandboxPath } from './tools';

const PATCH_BACKUPS_DIR = path.resolve(process.cwd(), '.data', 'patch_backups');
const PATCH_STORE_FILE = path.resolve(process.cwd(), '.data', 'code_patches.json');
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.venv', '__pycache__', 'bin', 'obj']);

function ensurePatchStore(): void {
  ensureDirectories();
  if (!fs.existsSync(PATCH_BACKUPS_DIR)) {
    fs.mkdirSync(PATCH_BACKUPS_DIR, { recursive: true });
  }
}

export function loadCodePatches(): CodePatchProposal[] {
  ensurePatchStore();
  try {
    if (!fs.existsSync(PATCH_STORE_FILE)) return [];
    const raw = fs.readFileSync(PATCH_STORE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as CodePatchProposal[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCodePatches(patches: CodePatchProposal[]): void {
  ensurePatchStore();
  fs.writeFileSync(PATCH_STORE_FILE, JSON.stringify(patches.slice(0, 50), null, 2), 'utf-8');
}

export function computeSimpleDiff(beforeText: string, afterText: string): DiffLine[] {
  const oldLines = beforeText === '' ? [] : beforeText.split(/\r?\n/);
  const newLines = afterText === '' ? [] : afterText.split(/\r?\n/);

  // Longest common prefix & suffix trimming for clean targeted diffs
  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const lines: DiffLine[] = [];
  const ctxStart = Math.max(0, prefix - 2);
  for (let i = ctxStart; i < prefix; i++) {
    lines.push({ kind: 'context', oldLine: i + 1, newLine: i + 1, text: oldLines[i] });
  }

  const oldEnd = oldLines.length - suffix;
  for (let i = prefix; i < oldEnd; i++) {
    lines.push({ kind: 'removed', oldLine: i + 1, text: oldLines[i] });
  }

  const newEnd = newLines.length - suffix;
  for (let i = prefix; i < newEnd; i++) {
    lines.push({ kind: 'added', newLine: i + 1, text: newLines[i] });
  }

  const ctxEnd = Math.min(oldLines.length, oldEnd + 2);
  for (let i = oldEnd; i < ctxEnd; i++) {
    lines.push({
      kind: 'context',
      oldLine: i + 1,
      newLine: i - (oldEnd - newEnd) + 1,
      text: oldLines[i],
    });
  }

  return lines;
}

export function listProjectFiles(relRoot = '.'): string[] {
  const base = resolveSandboxPath(relRoot);
  const files: string[] = [];

  function walk(dir: string) {
    if (!fs.existsSync(dir) || files.length > 250) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        files.push(path.relative(SANDBOX_ROOT, full).replace(/\\/g, '/'));
      }
    }
  }

  walk(base);
  return files.sort();
}

export function extractProjectSymbols(): ProjectSymbol[] {
  const files = listProjectFiles('.');
  const symbols: ProjectSymbol[] = [];

  const csClassRe = /\b(class|record|interface)\s+([A-Za-z_][A-Za-z0-9_]*)/;
  const csMethodRe = /\b(?:public|private|protected|internal)\s+(?:static\s+|async\s+|virtual\s+|override\s+)*[\w<>\[\]?,\s]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/;
  const tsFnRe = /\b(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/;
  const tsClassRe = /\b(?:export\s+)?(?:class|interface)\s+([A-Za-z_][A-Za-z0-9_]*)/;
  const pyDefRe = /^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/;
  const pyClassRe = /^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)/;

  for (const rel of files) {
    const ext = path.extname(rel).toLowerCase();
    if (!['.cs', '.ts', '.tsx', '.js', '.jsx', '.py'].includes(ext)) continue;
    const full = path.join(SANDBOX_ROOT, rel);
    const content = fs.readFileSync(full, 'utf-8');
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      if (ext === '.cs') {
        const cMatch = line.match(csClassRe);
        if (cMatch) {
          symbols.push({
            name: cMatch[2],
            kind: cMatch[1] === 'record' ? 'record' : cMatch[1] === 'interface' ? 'interface' : 'class',
            file: rel,
            line: idx + 1,
          });
          return;
        }
        const mMatch = line.match(csMethodRe);
        if (mMatch && !['if', 'for', 'while', 'switch', 'new', 'return'].includes(mMatch[1])) {
          symbols.push({ name: mMatch[1], kind: 'method', file: rel, line: idx + 1 });
        }
      } else if (ext === '.py') {
        const cMatch = line.match(pyClassRe);
        if (cMatch) {
          symbols.push({ name: cMatch[1], kind: 'class', file: rel, line: idx + 1 });
          return;
        }
        const dMatch = line.match(pyDefRe);
        if (dMatch) {
          symbols.push({ name: dMatch[1], kind: 'function', file: rel, line: idx + 1 });
        }
      } else {
        const cMatch = line.match(tsClassRe);
        if (cMatch) {
          symbols.push({ name: cMatch[1], kind: line.includes('interface') ? 'interface' : 'class', file: rel, line: idx + 1 });
          return;
        }
        const fMatch = line.match(tsFnRe);
        if (fMatch) {
          symbols.push({
            name: fMatch[1],
            kind: /^[A-Z]/.test(fMatch[1]) ? 'component' : 'function',
            file: rel,
            line: idx + 1,
          });
        }
      }
    });
  }

  return symbols.slice(0, 150);
}

export function findSymbolReferences(symbolName: string): SymbolReference[] {
  const clean = symbolName.trim();
  if (!clean) return [];
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}\\b`, 'g');
  const refs: SymbolReference[] = [];

  for (const rel of listProjectFiles('.')) {
    const full = path.join(SANDBOX_ROOT, rel);
    const stat = fs.statSync(full);
    if (stat.size > 512 * 1024) continue;
    const lines = fs.readFileSync(full, 'utf-8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (re.test(line)) {
        refs.push({ file: rel, line: idx + 1, preview: line.trim().slice(0, 160) });
      }
      re.lastIndex = 0;
    });
    if (refs.length >= 100) break;
  }

  return refs;
}

export async function generateCodePatchProposal(
  ai: GoogleGenAI,
  request: string,
  targetFileHint?: string,
  model = 'gemini-helium'
): Promise<CodePatchProposal> {
  ensurePatchStore();
  const projectFiles = listProjectFiles('.');

  let existingContext = '';
  let resolvedHint = targetFileHint?.trim() || '';

  if (resolvedHint) {
    try {
      const targetAbs = resolveSandboxPath(resolvedHint);
      if (fs.existsSync(targetAbs) && fs.statSync(targetAbs).isFile()) {
        existingContext = `\nCurrent content of ${resolvedHint}:\n\`\`\`\n${fs.readFileSync(targetAbs, 'utf-8').slice(0, 10000)}\n\`\`\``;
      }
    } catch {
      resolvedHint = '';
    }
  } else {
    // Provide compact context of up to 4 most relevant files in sandbox
    const keyFiles = projectFiles.filter((f) => /\.(cs|tsx?|csproj|json)$/i.test(f)).slice(0, 6);
    existingContext = keyFiles
      .map((rel) => {
        const content = fs.readFileSync(path.join(SANDBOX_ROOT, rel), 'utf-8').slice(0, 3000);
        return `FILE: ${rel}\n\`\`\`\n${content}\n\`\`\``;
      })
      .join('\n\n');
  }

  const prompt = [
    `You are Suzume's Phase 3 AI Coding Agent.`,
    `Available workspace_sandbox files:\n${projectFiles.join('\n')}`,
    existingContext,
    `User coding request: ${request}`,
    `Respond ONLY with valid JSON matching the schema.`,
    `Rules:`,
    `- For modifying an existing file, set changeType="modify", set originalSnippet to the EXACT existing snippet copied verbatim from the file (not the entire file if a smaller targeted snippet suffices), and set proposedSnippet to the replacement snippet.`,
    `- For creating a new file, set changeType="create", originalSnippet="", and proposedSnippet to the complete new file content.`,
    `- targetFile must be a clean relative path inside workspace_sandbox (e.g. "SampleBookEWS/Repositories/BookOrderRepository.cs" or "SampleBookEWS/Repositories/EmployeeRepository.cs").`,
  ].join('\n\n');

  const interaction = await ai.interactions.create({
    model,
    input: prompt,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          targetFile: { type: 'string' },
          changeType: { type: 'string', enum: ['modify', 'create'] },
          explanation: { type: 'string' },
          originalSnippet: { type: 'string' },
          proposedSnippet: { type: 'string' },
        },
        required: ['targetFile', 'changeType', 'explanation', 'originalSnippet', 'proposedSnippet'],
      },
    },
  });

  const raw = (interaction.output_text ?? '').trim();
  const parsed = JSON.parse(raw) as {
    targetFile: string;
    changeType: 'modify' | 'create';
    explanation: string;
    originalSnippet: string;
    proposedSnippet: string;
  };

  // Validate target path stays inside sandbox
  const absTarget = resolveSandboxPath(parsed.targetFile);
  const safeRel = path.relative(SANDBOX_ROOT, absTarget).replace(/\\/g, '/');

  let diffBefore = parsed.originalSnippet;
  let diffAfter = parsed.proposedSnippet;
  let actualChangeType: 'modify' | 'create' = parsed.changeType;

  if (!fs.existsSync(absTarget)) {
    actualChangeType = 'create';
    diffBefore = '';
  } else if (actualChangeType === 'modify') {
    const currentFile = fs.readFileSync(absTarget, 'utf-8');
    if (parsed.originalSnippet && currentFile.includes(parsed.originalSnippet)) {
      diffBefore = parsed.originalSnippet;
    } else {
      // Fallback: show whole file diff honestly if exact snippet drifted
      diffBefore = currentFile;
    }
  }

  const patch: CodePatchProposal = {
    id: `patch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    request,
    targetFile: safeRel,
    changeType: actualChangeType,
    explanation: parsed.explanation,
    originalSnippet: diffBefore,
    proposedSnippet: diffAfter,
    diffLines: computeSimpleDiff(diffBefore, diffAfter),
    status: 'pending',
    hasBackup: false,
    createdAt: new Date().toISOString(),
  };

  const existing = loadCodePatches();
  saveCodePatches([patch, ...existing]);
  return patch;
}

export function applyCodePatch(patchId: string): { patch: CodePatchProposal; patches: CodePatchProposal[] } {
  ensurePatchStore();
  const patches = loadCodePatches();
  const idx = patches.findIndex((p) => p.id === patchId);
  if (idx === -1) throw new Error('Code patch proposal not found.');

  const patch = patches[idx];
  const absTarget = resolveSandboxPath(patch.targetFile);
  const backupPath = path.join(PATCH_BACKUPS_DIR, `${patch.id}.bak`);
  const metaPath = path.join(PATCH_BACKUPS_DIR, `${patch.id}.meta.json`);

  const existed = fs.existsSync(absTarget);
  if (existed) {
    fs.copyFileSync(absTarget, backupPath);
  }
  fs.writeFileSync(metaPath, JSON.stringify({ existed, targetFile: patch.targetFile }), 'utf-8');

  if (patch.changeType === 'create' || !existed) {
    fs.mkdirSync(path.dirname(absTarget), { recursive: true });
    fs.writeFileSync(absTarget, patch.proposedSnippet, 'utf-8');
  } else {
    const current = fs.readFileSync(absTarget, 'utf-8');
    if (patch.originalSnippet && current.includes(patch.originalSnippet)) {
      const updated = current.replace(patch.originalSnippet, patch.proposedSnippet);
      fs.writeFileSync(absTarget, updated, 'utf-8');
    } else {
      fs.writeFileSync(absTarget, patch.proposedSnippet, 'utf-8');
    }
  }

  const updatedPatch: CodePatchProposal = {
    ...patch,
    status: 'applied',
    hasBackup: true,
    resolvedAt: new Date().toISOString(),
  };
  patches[idx] = updatedPatch;
  saveCodePatches(patches);
  return { patch: updatedPatch, patches };
}

export function rollbackCodePatch(patchId: string): { patch: CodePatchProposal; patches: CodePatchProposal[] } {
  ensurePatchStore();
  const patches = loadCodePatches();
  const idx = patches.findIndex((p) => p.id === patchId);
  if (idx === -1) throw new Error('Code patch proposal not found.');

  const patch = patches[idx];
  const absTarget = resolveSandboxPath(patch.targetFile);
  const backupPath = path.join(PATCH_BACKUPS_DIR, `${patch.id}.bak`);
  const metaPath = path.join(PATCH_BACKUPS_DIR, `${patch.id}.meta.json`);

  if (!fs.existsSync(metaPath)) {
    throw new Error('No rollback snapshot exists for this patch.');
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as { existed: boolean };

  if (meta.existed && fs.existsSync(backupPath)) {
    fs.mkdirSync(path.dirname(absTarget), { recursive: true });
    fs.copyFileSync(backupPath, absTarget);
  } else if (!meta.existed && fs.existsSync(absTarget)) {
    fs.unlinkSync(absTarget);
  }

  const updatedPatch: CodePatchProposal = {
    ...patch,
    status: 'rolled_back',
    resolvedAt: new Date().toISOString(),
  };
  patches[idx] = updatedPatch;
  saveCodePatches(patches);
  return { patch: updatedPatch, patches };
}

export function rejectCodePatch(patchId: string): { patch: CodePatchProposal; patches: CodePatchProposal[] } {
  const patches = loadCodePatches();
  const idx = patches.findIndex((p) => p.id === patchId);
  if (idx === -1) throw new Error('Code patch proposal not found.');
  const updatedPatch: CodePatchProposal = {
    ...patches[idx],
    status: 'rejected',
    resolvedAt: new Date().toISOString(),
  };
  patches[idx] = updatedPatch;
  saveCodePatches(patches);
  return { patch: updatedPatch, patches };
}

export function runBuildCheck(kind: 'dotnet' | 'typescript'): BuildCheckResult {
  const checkedAt = new Date().toISOString();
  if (kind === 'dotnet') {
    const command = 'dotnet build SampleBookEWS/SampleBookEWS.csproj --nologo';
    try {
      const out = execSync(command, {
        cwd: SANDBOX_ROOT,
        encoding: 'utf-8',
        timeout: 12000,
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      return { tool: '.NET SDK', command, status: 'passed', output: out || 'Build succeeded.', checkedAt };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/not found|ENOENT|command not found/i.test(msg)) {
        return {
          tool: '.NET SDK',
          command,
          status: 'unavailable',
          output: '.NET SDK is not installed in this Linux web sandbox. Run `dotnet build` locally on Windows 11 or via the Visual Studio bridge.',
          checkedAt,
        };
      }
      return { tool: '.NET SDK', command, status: 'failed', output: msg.slice(0, 2000), checkedAt };
    }
  }

  const command = 'npx tsc --noEmit';
  try {
    execSync(command, {
      cwd: process.cwd(),
      encoding: 'utf-8',
      timeout: 20000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { tool: 'TypeScript', command, status: 'passed', output: '0 type errors found across workspace.', checkedAt };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      tool: 'TypeScript',
      command,
      status: 'failed',
      output: (e.stdout || e.stderr || e.message || 'Type check failed.').slice(0, 2500),
      checkedAt,
    };
  }
}
