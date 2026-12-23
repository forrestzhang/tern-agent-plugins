import { z } from 'zod';
import { node, type Node } from '@stencil-hq/tern';
import { isRecord } from './type-guards';

export interface ViewNodeSpec {
  kind: string;
  props?: Record<string, unknown>;
  children?: ViewChildSpec[];
}

export type ViewChildSpec = ViewNodeSpec | string;

export const viewChildSchema: z.ZodType<ViewChildSpec> = z.lazy(() =>
  z.union([
    z.string(),
    z.object({
      kind: z.string().min(1).describe('Tern TSP kind: col, row, card, text, md, code, diff, tool, table, stats, badge, progress, checklist, chart, spacer, rule, status, empty'),
      props: z.record(z.unknown()).optional().describe('Props for the Tern TSP kind (text/md take {text}; diff takes {text: unifiedDiff} or {oldText,newText}; table takes {cols:[{id,head,grow}], rows:[{id,cells:{colId:val}}]})'),
      children: z.array(viewChildSchema).optional(),
    }),
  ]),
);

export const viewSpecSchema: z.ZodType<ViewNodeSpec | string> = z.union([z.string(), viewChildSchema]);

function diffLines(a: string[], b: string[]): string[] {
  // LCS DP over lines (bounded to 1500x1500 cells; fall back to whole-block replacement above that).
  const n = a.length, m = b.length;
  if (n * m > 2_250_000) {
    return [...a.map((l) => `-${l}`), ...b.map((l) => `+${l}`)];
  }
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const idx = i * width + j;
      dp[idx] = a[i] === b[j] ? dp[(i + 1) * width + j + 1] + 1 : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }
  const out: string[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push(` ${a[i]}`); i++; j++; }
    else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) { out.push(`-${a[i]}`); i++; }
    else { out.push(`+${b[j]}`); j++; }
  }
  while (i < n) out.push(`-${a[i++]}`);
  while (j < m) out.push(`+${b[j++]}`);
  return out;
}

export function toUnifiedDiff(oldText: string, newText: string, filePath = 'file'): string {
  if (oldText === newText) return '';
  const a = oldText.length ? oldText.replace(/\n$/, '').split('\n') : [];
  const b = newText.length ? newText.replace(/\n$/, '').split('\n') : [];
  const ops = diffLines(a, b);
  let oldLine = 1, newLine = 1;
  const hunkLines: string[] = [];
  for (const line of ops) {
    const tag = line[0];
    const body = line.slice(1);
    if (tag === ' ') { hunkLines.push(` ${body}`); oldLine++; newLine++; }
    else if (tag === '-') { hunkLines.push(`-${body}`); oldLine++; }
    else { hunkLines.push(`+${body}`); newLine++; }
  }
  const oldCount = ops.filter((l) => l[0] !== '+').length;
  const newCount = ops.filter((l) => l[0] !== '-').length;
  return [`--- a/${filePath}`, `+++ b/${filePath}`, `@@ -1,${oldCount} +1,${newCount} @@`, ...hunkLines].join('\n');
}

export function normalizeNodeProps(kind: string, props: Record<string, unknown> = {}): Record<string, unknown> {
  if (kind === 'diff') {
    const out = { ...props };
    if (!out.text && !out.hunks && (typeof out.oldText === 'string' || typeof out.newText === 'string')) {
      const p = typeof out.path === 'string' ? out.path : 'file';
      out.text = toUnifiedDiff(typeof out.oldText === 'string' ? out.oldText : '', typeof out.newText === 'string' ? out.newText : '', p);
      delete out.oldText;
      delete out.newText;
    }
    return out;
  }
  if (kind === 'table') {
    const out = { ...props };
    if (!out.cols && Array.isArray(out.columns)) {
      out.cols = out.columns.map((c: unknown, i: number) => {
        if (isRecord(c)) {
          const id = typeof c.id === 'string' ? c.id : typeof c.key === 'string' ? c.key : `c${i}`;
          const head = c.head ?? c.label ?? c.title ?? id;
          return { id, head, ...(typeof c.align === 'string' ? { align: c.align } : {}), ...(typeof c.grow === 'number' || c.grow === true ? { grow: typeof c.grow === 'number' ? c.grow : 1 } : {}), ...(typeof c.mono === 'boolean' ? { mono: c.mono } : {}) };
        }
        return { id: `c${i}`, head: String(c) };
      });
      delete out.columns;
    }
    if (Array.isArray(out.rows) && Array.isArray(out.cols)) {
      const cols = out.cols.filter(isRecord);
      out.rows = out.rows.map((r: unknown, ri: number) => {
        if (!isRecord(r)) return r;
        if (isRecord(r.cells) && !Array.isArray(r.cells)) return r;
        const cellsArr = Array.isArray(r.cells) ? r.cells : (Array.isArray(r.values) ? r.values : []);
        const cells: Record<string, unknown> = {};
        cols.forEach((col, ci) => {
          const id = typeof col.id === 'string' ? col.id : `c${ci}`;
          cells[id] = cellsArr[ci];
        });
        return { id: typeof r.id === 'string' ? r.id : `r${ri}`, cells };
      });
    }
    return out;
  }
  if ((kind === 'text' || kind === 'md' || kind === 'code' || kind === 'ansi') && !props.text && typeof props.content === 'string') {
    return { ...props, text: props.content };
  }
  return props;
}

export function toTernNode(spec: ViewNodeSpec | string): Node {
  if (typeof spec === 'string') return node('text', { text: spec });
  const kids = (spec.children ?? []).map((c) => toTernNode(c));
  return node(spec.kind, normalizeNodeProps(spec.kind, spec.props ?? {}), kids);
}

/** Wraps bare markdown strings in a native Tern card so a simple call still looks polished. */
export function normalizeView(spec: ViewNodeSpec | string, title?: string): Node {
  if (typeof spec === 'string') {
    return node('card', { head: title ?? 'CodeBuddy' }, [node('md', { text: spec })]);
  }
  return toTernNode(spec);
}
