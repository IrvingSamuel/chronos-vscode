import * as https from 'https';
import * as http from 'http';
import * as vscode from 'vscode';
import { AuthManager } from './auth';

// ─── Domain Types ────────────────────────────────────────────────────────────

export interface Task {
  id: string;
  ref: string;
  kind: 'personal' | 'board';
  board_id?: string;
  board_name?: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  due_date?: string;
  source: { type: string; label: string };
  assignees: { id: number; name: string }[];
  status_summary: string;
  checklist_items: { id: string; title: string; is_done: boolean; position: number }[];
  comments: { id: string; body: string; user_name: string; created_at: string }[];
  archived_at?: string;
  created_at: string;
  updated_at: string;
}

export interface Board {
  id: string;
  name: string;
  description?: string;
  plan_slug: string;
  member_count: number;
  role: string;
}

export interface AiChunk {
  type: 'chunk' | 'done' | 'error';
  content: string;
  actions?: Record<string, number | string[]>;
  conversation_id?: string;
}

export interface Profile {
  id: number;
  name: string;
  username?: string;
  email?: string;
  profile_photo_url?: string | null;
}

// ─── MCP Client ──────────────────────────────────────────────────────────────

let mcpRequestId = 1;

export async function callMcp<T = unknown>(tool: string, args: Record<string, unknown> = {}): Promise<T> {
  const auth = AuthManager.get();
  const token = await auth.getToken();

  if (!token) {
    const choice = await vscode.window.showWarningMessage(
      'Chronos: Você não está autenticado.',
      'Fazer login'
    );
    if (choice === 'Fazer login') {
      await vscode.commands.executeCommand('chronos.login');
    }
    throw new Error('not_authenticated');
  }

  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: mcpRequestId++,
    method: 'tools/call',
    params: { name: tool, arguments: args },
  });

  const raw = await httpPost(`${auth.baseUrl}/mcp`, body, {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
  });

  const json = JSON.parse(raw);

  if (json.error) {
    throw new Error(json.error.message || 'MCP error');
  }

  const result = json.result;
  if (result?.isError) {
    throw new Error(result.content?.[0]?.text || 'Tool error');
  }

  const text = result?.content?.[0]?.text;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

// ─── Normalization ───────────────────────────────────────────────────────────
// The backend returns two slightly different task shapes:
//  - unified summary (tasks_list_unified / tasks_search): ref, kind, source, boards[]
//  - board task (board_tasks_list): board{id,name}, description, checklist_items, comments
// We normalize both into the single `Task` interface used across the UI.

function normalizeTask(raw: any, kindHint?: 'personal' | 'board'): Task {
  const kind: 'personal' | 'board' = raw.kind ?? kindHint ?? (raw.board_id ? 'board' : 'personal');
  const boardName: string | undefined =
    raw.board?.name ?? raw.source?.label ?? raw.boards?.[0]?.name ?? undefined;
  const ref: string =
    raw.ref ?? (kind === 'board' && raw.board_id ? `board:${raw.board_id}:${raw.id}` : `personal:${raw.id}`);

  return {
    id: String(raw.id),
    ref,
    kind,
    board_id: raw.board_id ?? undefined,
    board_name: boardName,
    title: raw.title ?? '',
    description: raw.description ?? '',
    status: raw.status ?? 'pending',
    priority: raw.priority ?? 'medium',
    due_date: raw.due_date ?? undefined,
    source: raw.source ?? { type: kind, label: boardName ?? (kind === 'board' ? 'Board' : 'Pessoal') },
    assignees: raw.assignees ?? [],
    status_summary: raw.status_summary ?? '',
    checklist_items: raw.checklist_items ?? [],
    comments: raw.comments ?? [],
    archived_at: raw.archived_at ?? undefined,
    created_at: raw.created_at ?? '',
    updated_at: raw.updated_at ?? '',
  };
}

function itemsOf(res: any): any[] {
  if (Array.isArray(res)) return res;
  return res?.items ?? res?.tasks ?? [];
}

// ─── Specific MCP wrappers ───────────────────────────────────────────────────

export async function listUnifiedTasks(): Promise<Task[]> {
  const res = await callMcp<any>('tasks_list_unified', { per_page: 100 });
  return itemsOf(res).map((t) => normalizeTask(t));
}

export async function listBoardTasks(boardId: string): Promise<Task[]> {
  const res = await callMcp<any>('board_tasks_list', { board_id: boardId, per_page: 100 });
  return itemsOf(res).map((t) => normalizeTask(t, 'board'));
}

/** Fetches the FULL task (description, checklist, comments, status_summary) by unified ref. */
export async function getTaskDetail(ref: string): Promise<Task> {
  const res = await callMcp<any>('tasks_get', { ref });
  return normalizeTask(res);
}

export async function createPersonalTask(params: {
  title: string;
  description?: string;
  priority?: string;
  status?: string;
  due_date?: string;
}): Promise<Task> {
  const res = await callMcp<any>('tasks_create', params);
  return normalizeTask(res, 'personal');
}

export async function createBoardTask(params: {
  board_id: string;
  title: string;
  description?: string;
  priority?: string;
  status?: string;
  due_date?: string;
}): Promise<Task> {
  const res = await callMcp<any>('board_tasks_create', params);
  return normalizeTask(res, 'board');
}

export async function updateTask(taskId: string, fields: Record<string, unknown>): Promise<void> {
  await callMcp('tasks_update', { task_id: taskId, ...fields });
}

export async function updateBoardTask(taskId: string, boardId: string, fields: Record<string, unknown>): Promise<void> {
  await callMcp('board_tasks_update', { task_id: taskId, board_id: boardId, ...fields });
}

export async function archiveTask(taskId: string): Promise<void> {
  await callMcp('tasks_archive', { task_id: taskId });
}

export async function archiveBoardTask(taskId: string, boardId: string): Promise<void> {
  await callMcp('board_tasks_archive', { task_id: taskId, board_id: boardId });
}

// ─── Checklist (board tasks only) ──────────────────────────────────────────────

export async function addChecklistItem(boardId: string, taskId: string, title: string): Promise<void> {
  await callMcp('board_tasks_checklist_add', { board_id: boardId, task_id: taskId, title });
}

export async function toggleChecklistItem(boardId: string, itemId: string): Promise<void> {
  await callMcp('board_tasks_checklist_toggle', { board_id: boardId, item_id: itemId });
}

export async function deleteChecklistItem(boardId: string, itemId: string): Promise<void> {
  await callMcp('board_tasks_checklist_delete', { board_id: boardId, item_id: itemId });
}

export async function listBoards(): Promise<Board[]> {
  const res = await callMcp<any>('boards_list', {});
  const list: any[] = res?.boards ?? [];
  return list.map((b) => ({
    id: String(b.id ?? b.board_id),
    name: b.name ?? '',
    description: b.description ?? undefined,
    plan_slug: b.plan_slug ?? 'free',
    member_count: b.member_count ?? 1,
    role: b.role ?? 'member',
  }));
}

export async function searchTasks(query: string): Promise<Task[]> {
  const res = await callMcp<any>('tasks_search', { query });
  return itemsOf(res).map((t) => normalizeTask(t));
}

export async function getProfile(): Promise<Profile> {
  return callMcp<Profile>('profile_get', {});
}

/** First letter of each word of a name, up to 2 chars. e.g. "Irving Samuel" → "IS". */
export function initialsFromName(name: string): string {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

// ─── AI Chat (SSE streaming) ──────────────────────────────────────────────────

export async function streamAiChat(params: {
  scope: 'personal' | 'board';
  message: string;
  conversation_id?: string;
  board_id?: string;
  onChunk: (chunk: string) => void;
  onDone: (data: AiChunk) => void;
  onError: (err: string) => void;
}): Promise<void> {
  const auth = AuthManager.get();
  const token = await auth.getToken();
  if (!token) throw new Error('not_authenticated');

  const body = JSON.stringify({
    scope: params.scope,
    message: params.message,
    ...(params.conversation_id ? { conversation_id: params.conversation_id } : {}),
    ...(params.board_id ? { board_id: params.board_id } : {}),
  });

  const url = new URL(`${auth.baseUrl}/cli/ai/stream`);
  const isHttps = url.protocol === 'https:';
  const lib = isHttps ? https : http;

  return new Promise((resolve, reject) => {
    const req = lib.request({
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
        'Authorization': `Bearer ${token}`,
        'Content-Length': Buffer.byteLength(body),
      },
    }, (res) => {
      let buffer = '';

      res.on('data', (chunk: Buffer) => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6).trim();
          if (!raw) continue;
          try {
            const event: AiChunk = JSON.parse(raw);
            if (event.type === 'chunk') {
              params.onChunk(event.content);
            } else if (event.type === 'done') {
              params.onDone(event);
            } else if (event.type === 'error') {
              params.onError(event.content);
            }
          } catch {
            // malformed event — skip
          }
        }
      });

      res.on('end', () => resolve());
      res.on('error', reject);
    });

    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// ─── HTTP helper ─────────────────────────────────────────────────────────────

function httpPost(url: string, body: string, headers: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;

    const req = lib.request({
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: 'POST',
      headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
    }, (res) => {
      let data = '';
      res.on('data', (c: Buffer) => { data += c.toString(); });
      res.on('end', () => {
        if ((res.statusCode ?? 0) >= 400) {
          if (res.statusCode === 401) {
            reject(new Error('unauthorized'));
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${data}`));
          }
        } else {
          resolve(data);
        }
      });
    });

    req.on('error', reject);
    req.write(body);
    req.end();
  });
}
