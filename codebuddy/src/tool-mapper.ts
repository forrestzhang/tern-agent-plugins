import { readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { PlanEntry, ToolCallContent, ToolCallLocation, ToolCallUpdate, ToolKind } from '@agentclientprotocol/sdk';
import { isRecord } from './type-guards';

export function strField(obj: Record<string, unknown> | undefined, key: string): string | undefined {
  const v = obj?.[key];
  return typeof v === 'string' ? v : undefined;
}

function numField(obj: Record<string, unknown>, key: string): number | undefined {
  const v = obj[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function normStatus(s: string | undefined): PlanEntry['status'] {
  if (s === 'in_progress' || s === 'completed') return s;
  return 'pending';
}

export function isPlanTool(name: string): boolean {
  return name === 'TodoWrite' || name === 'TaskCreate' || name === 'TaskUpdate' || name === 'TaskList' || name === 'TaskGet';
}

export function planEntriesFromTodos(todos: unknown): PlanEntry[] {
  if (!Array.isArray(todos)) return [];
  const entries: PlanEntry[] = [];
  for (const item of todos) {
    if (!isRecord(item)) continue;
    const content = item.status === 'in_progress' && typeof item.activeForm === 'string' ? item.activeForm : item.content;
    if (typeof content !== 'string' || !content.trim()) continue;
    entries.push({ content: content.trim(), status: normStatus(typeof item.status === 'string' ? item.status : undefined), priority: 'medium' });
  }
  return entries;
}

export function toolKindFor(name: string): ToolKind {
  switch (name) {
    case 'Bash':
    case 'PowerShell':
    case 'KillShell':
    case 'KillBash':
      return 'execute';
    case 'Read':
    case 'NotebookRead':
      return 'read';
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit':
      return 'edit';
    case 'Grep':
    case 'Glob':
    case 'LS':
      return 'search';
    case 'WebFetch':
    case 'WebSearch':
      return 'fetch';
    case 'ExitPlanMode':
    case 'EnterPlanMode':
      return 'switch_mode';
    case 'Agent':
    case 'Task':
      return 'think';
    default:
      return 'other';
  }
}

async function readTextIfExists(absPath: string): Promise<string | null> {
  try {
    return await readFile(absPath, 'utf8');
  } catch {
    return null;
  }
}

function applyOneEdit(text: string, oldString: string, newString: string, replaceAll: boolean): { text: string; index: number } | null {
  const index = text.indexOf(oldString);
  if (index < 0 || oldString.length === 0) return null;
  const next = replaceAll ? text.split(oldString).join(newString) : `${text.slice(0, index)}${newString}${text.slice(index + oldString.length)}`;
  return { text: next, index };
}

function lineAt(text: string, index: number): number {
  if (index <= 0) return 1;
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function textBlock(text: string): ToolCallContent {
  return { type: 'content', content: { type: 'text', text } };
}

function diffBlock(path: string, oldText: string | null, newText: string): ToolCallContent {
  return { type: 'diff', path, oldText, newText };
}

export function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (typeof block === 'string') parts.push(block);
    else if (isRecord(block) && block.type === 'text') {
      if (typeof block.text === 'string') parts.push(block.text);
      else if (typeof block.content === 'string') parts.push(block.content);
    }
  }
  return parts.join('\n');
}

function failureExitCode(output: string): number | undefined {
  const m = /Exit code (\d+)/.exec(output) ?? /exit(?:ed with)?(?: status| code)?[:\s]+(\d+)/i.exec(output);
  return m ? Number(m[1]) : undefined;
}

/** CodeBuddy wraps Bash results as "Stdout: …\n\nStderr: …\nExit Code: N\nSignal: …". */
export function cleanBashOutput(text: string): { output: string; exitCode?: number } {
  const m = /^Stdout: ?([\s\S]*?)\n\nStderr: ?([\s\S]*?)\nExit Code: (-?\d+)(?:\nSignal: ([^\n]*))?$/.exec(text.trimEnd());
  if (!m) return { output: text };
  const stdout = m[1] ?? '';
  const stderr = m[2] === '(empty)' ? '' : (m[2] ?? '');
  const parts = [stdout, stderr].filter((s) => s.length > 0);
  return { output: parts.join('\n'), exitCode: Number(m[3]) };
}

interface TrackedTool {
  name: string;
  input: Record<string, unknown>;
}

export interface ToolCallBuildResult {
  kind: 'tool' | 'plan' | 'skip';
  title?: string;
  toolKind?: ToolKind;
  content?: ToolCallContent[];
  locations?: ToolCallLocation[];
  planEntries?: PlanEntry[];
}

export class ToolPresenter {
  readonly cwd: string;
  readonly terminalOutput: boolean;
  private tools = new Map<string, TrackedTool>();
  private tasks = new Map<string, { content: string; status: PlanEntry['status'] }>();

  constructor(opts: { cwd: string; terminalOutput: boolean }) {
    this.cwd = opts.cwd;
    this.terminalOutput = opts.terminalOutput;
  }

  private displayPath(p: string): string {
    const rel = relative(this.cwd, p);
    return rel && !rel.startsWith('..') && !rel.startsWith(sep) ? rel : p;
  }

  private resolvePath(raw: string | undefined): string | undefined {
    if (!raw) return undefined;
    return isAbsolute(raw) ? raw : resolve(this.cwd, raw);
  }

  getTool(toolUseId: string): TrackedTool | undefined {
    return this.tools.get(toolUseId);
  }

  taskPlanEntries(): PlanEntry[] {
    return [...this.tasks.values()].map((t) => ({ content: t.content, status: t.status, priority: 'medium' }));
  }

  private applyTaskInput(name: string, input: Record<string, unknown>, outputText: string, structured?: Record<string, unknown>): void {
    if (name === 'TaskCreate') {
      const t = isRecord(structured?.task) ? structured.task : undefined;
      const m = /^Task #(\S+) created successfully: (.+)$/m.exec(outputText);
      const id = (t && typeof t.id === 'string' ? t.id : undefined) ?? (m ? m[1] : undefined) ?? `local-${this.tasks.size + 1}`;
      const subject = (t && typeof t.subject === 'string' ? t.subject : undefined) ?? (m ? m[2] : undefined) ?? strField(input, 'subject') ?? strField(input, 'content');
      if (subject) this.tasks.set(id, { content: subject, status: 'pending' });
    } else if (name === 'TaskUpdate') {
      const id = strField(input, 'taskId') ?? (structured && typeof structured.taskId === 'string' ? structured.taskId : undefined);
      if (!id) return;
      const status = strField(input, 'status');
      if (status === 'deleted') { this.tasks.delete(id); return; }
      const prev = this.tasks.get(id);
      const content = strField(input, 'subject') ?? prev?.content;
      if (content) this.tasks.set(id, { content, status: normStatus(status ?? prev?.status) });
    }
  }

  async buildToolCall(id: string, name: string, input: Record<string, unknown>): Promise<ToolCallBuildResult> {
    this.tools.set(id, { name, input });
    if (isPlanTool(name)) {
      if (name === 'TodoWrite') {
        const entries = planEntriesFromTodos(input.todos);
        this.tasks.clear();
        for (const e of entries) this.tasks.set(`${this.tasks.size}`, { content: e.content, status: e.status });
        return { kind: 'plan', planEntries: entries };
      }
      this.applyTaskInput(name, input, '', undefined);
      return { kind: 'plan', planEntries: this.taskPlanEntries() };
    }

    const kind = toolKindFor(name);
    if (name === 'Bash' || name === 'PowerShell') {
      const command = strField(input, 'command') ?? '';
      const desc = strField(input, 'description');
      const cleanCmd = command.replace(/[\r\n]+/g, ' ⏎ ').trim();
      const title = desc && desc.length < 90 ? `${cleanCmd.slice(0, 120)}` : cleanCmd.slice(0, 160) || 'Command';
      if (this.terminalOutput && input.run_in_background !== true && command) {
        return {
          kind: 'tool',
          title,
          toolKind: kind,
          content: [{ type: 'terminal', terminalId: id }],
          // Terminal metadata rides alongside in `rawInput`-adjacent _meta via toolCallMeta()
        };
      }
      return {
        kind: 'tool',
        title,
        toolKind: kind,
        content: command ? [textBlock(command)] : undefined,
      };
    }

    if (name === 'Edit') {
      const abs = this.resolvePath(strField(input, 'file_path') ?? strField(input, 'path'));
      const oldString = strField(input, 'old_string') ?? '';
      const newString = strField(input, 'new_string') ?? '';
      if (!abs) return { kind: 'tool', title: 'Edit', toolKind: kind };
      const before = await readTextIfExists(abs);
      const applied = before !== null ? applyOneEdit(before, oldString, newString, input.replace_all === true) : null;
      const locations: ToolCallLocation[] = [{ path: abs, ...(applied ? { line: lineAt(before ?? '', applied.index) } : {}) }];
      return {
        kind: 'tool',
        title: this.displayPath(abs),
        toolKind: kind,
        content: applied && before !== null ? [diffBlock(abs, before, applied.text)] : [textBlock(`File: ${abs}\nReplace:\n${oldString}\n\nWith:\n${newString}`)],
        locations,
      };
    }

    if (name === 'Write' || name === 'NotebookEdit') {
      const abs = this.resolvePath(strField(input, 'file_path') ?? strField(input, 'notebook_path') ?? strField(input, 'path'));
      const newContent = strField(input, 'content') ?? strField(input, 'new_source') ?? '';
      if (!abs) return { kind: 'tool', title: 'Write', toolKind: kind };
      const before = await readTextIfExists(abs);
      return {
        kind: 'tool',
        title: this.displayPath(abs),
        toolKind: kind,
        content: [diffBlock(abs, before, newContent)],
        locations: [{ path: abs, line: 1 }],
      };
    }

    if (name === 'MultiEdit') {
      const abs = this.resolvePath(strField(input, 'file_path'));
      if (!abs) return { kind: 'tool', title: 'MultiEdit', toolKind: kind };
      const before = await readTextIfExists(abs);
      let current = before;
      let ok = before !== null && Array.isArray(input.edits);
      if (current !== null && Array.isArray(input.edits)) {
        for (const ed of input.edits) {
          if (!isRecord(ed)) { ok = false; break; }
          const next = applyOneEdit(current, strField(ed, 'old_string') ?? '', strField(ed, 'new_string') ?? '', ed.replace_all === true);
          if (!next) { ok = false; break; }
          current = next.text;
        }
      } else ok = false;
      return {
        kind: 'tool',
        title: this.displayPath(abs),
        toolKind: kind,
        content: ok && current !== null ? [diffBlock(abs, before, current)] : [textBlock(`Update ${abs}`)],
        locations: [{ path: abs }],
      };
    }

    if (name === 'Read' || name === 'NotebookRead') {
      const abs = this.resolvePath(strField(input, 'file_path') ?? strField(input, 'notebook_path'));
      const offset = typeof input.offset === 'number' && input.offset > 0 ? input.offset : undefined;
      return {
        kind: 'tool',
        title: abs ? this.displayPath(abs) : 'Read',
        toolKind: kind,
        locations: abs ? [{ path: abs, ...(offset ? { line: offset } : {}) }] : undefined,
      };
    }

    if (name === 'Grep' || name === 'Glob') {
      return {
        kind: 'tool',
        title: strField(input, 'pattern') ?? 'Search',
        toolKind: kind,
        locations: (() => { const p = this.resolvePath(strField(input, 'path')); return p ? [{ path: p }] : undefined; })(),
      };
    }

    if (name === 'WebFetch') return { kind: 'tool', title: strField(input, 'url') ?? 'Fetch URL', toolKind: kind };
    if (name === 'WebSearch') return { kind: 'tool', title: strField(input, 'query') ?? 'Web search', toolKind: kind };
    if (name === 'ExitPlanMode') {
      return { kind: 'tool', title: 'Exit Plan Mode', toolKind: 'switch_mode', content: input.plan ? [textBlock(String(input.plan))] : undefined };
    }
    if (name === 'EnterPlanMode') return { kind: 'tool', title: 'Enter Plan Mode', toolKind: 'switch_mode' };
    if (name === 'Agent' || name === 'Task') {
      return { kind: 'tool', title: strField(input, 'description') ?? strField(input, 'prompt')?.slice(0, 80) ?? 'Subagent', toolKind: 'think' };
    }
    if (name === 'AskUserQuestion') {
      const qs = Array.isArray(input.questions) ? input.questions[0] : undefined;
      const qText = isRecord(qs) ? strField(qs, 'question') : undefined;
      return { kind: 'tool', title: qText ?? 'Ask question', toolKind: kind };
    }

    const shortName = name.startsWith('mcp__') ? name.split('__').pop() ?? name : name;
    return { kind: 'tool', title: shortName, toolKind: kind };
  }

  toolCallMeta(id: string, built: ToolCallBuildResult): Record<string, unknown> | undefined {
    if (built.toolKind === 'execute' && this.terminalOutput && built.content?.some((c) => c.type === 'terminal')) {
      return { terminal_info: { terminal_id: id } };
    }
    return undefined;
  }

  /** Builds one or more tool_call_update objects for a tool result message. */
  buildResult(toolUseId: string, content: unknown, isError: boolean, toolUseResult?: unknown): ToolCallUpdate[] {
    const tracked = this.tools.get(toolUseId);
    const name = tracked?.name ?? 'Tool';
    const text = resultText(content);
    const structured = isRecord(toolUseResult) ? toolUseResult : undefined;

    if (isPlanTool(name)) {
      this.applyTaskInput(name, tracked?.input ?? {}, text, structured);
      return [];
    }

    if ((name === 'Bash' || name === 'PowerShell') && this.terminalOutput && tracked?.input.run_in_background !== true) {
      const clean = cleanBashOutput(text);
      let output = clean.output;
      let exitCode: number | null = clean.exitCode ?? (isError ? (failureExitCode(text) ?? 1) : 0);
      if (structured && typeof structured.stdout === 'string' && typeof structured.stderr === 'string') {
        output = [structured.stdout, structured.stderr].filter(Boolean).join('\n');
        const code = numField(structured, 'exitCode') ?? numField(structured, 'exit_code') ?? numField(structured, 'returnCode');
        if (code !== undefined) exitCode = code;
        else if (isError) exitCode = failureExitCode(output) ?? exitCode ?? 1;
      }
      const status = isError ? 'failed' : 'completed';
      return [
        {
          toolCallId: toolUseId,
          _meta: { terminal_output: { terminal_id: toolUseId, data: output } },
        },
        {
          toolCallId: toolUseId,
          status,
          content: [{ type: 'terminal', terminalId: toolUseId }],
          _meta: {
            terminal_info: { terminal_id: toolUseId },
            terminal_exit: { terminal_id: toolUseId, exit_code: exitCode, signal: null },
          },
        },
      ];
    }

    const clipped = text.length > 30000 ? `${text.slice(0, 30000)}\n… (output truncated)` : text;
    // Keep native diff blocks intact on successful edits; only override content for errors or text tools.
    const hasDiff = tracked && (name === 'Edit' || name === 'Write' || name === 'MultiEdit') && !isError;
    return [{
      toolCallId: toolUseId,
      status: isError ? 'failed' : 'completed',
      ...(hasDiff ? {} : { content: clipped ? [textBlock(clipped)] : [] }),
      rawOutput: structured ?? (text.length <= 20000 ? content : undefined),
    }];
  }
}
