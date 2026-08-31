import * as vscode from 'vscode';
import {
  Task,
  Board,
  getTaskDetail,
  listBoards,
  updateTask,
  updateBoardTask,
  createPersonalTask,
  createBoardTask,
  addChecklistItem,
  toggleChecklistItem,
  deleteChecklistItem,
} from '../api/client';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pendente',
  in_progress: 'Em Progresso',
  in_review: 'Em Revisão',
  done: 'Concluído',
  overdue: 'Atrasado',
};

const PRIORITY_LABELS: Record<string, string> = {
  critical: 'Crítica',
  high: 'Alta',
  medium: 'Média',
  low: 'Baixa',
};

const STATUSES = Object.entries(STATUS_LABELS).map(([key, label]) => ({ key, label }));
const PRIORITIES = Object.entries(PRIORITY_LABELS).map(([key, label]) => ({ key, label }));

type OpenOptions = {
  task?: Task;
  create?: { scope?: 'personal' | 'board'; boardId?: string; boardName?: string };
};

/**
 * Interactive task panel: views a task and edits it inline (title, description,
 * status, priority, due date, checklist), and doubles as a creation form.
 * Mirrors the BoardPanel singleton + message-passing pattern.
 */
export class TaskDetailPanel {
  private static current: TaskDetailPanel | undefined;
  private static readonly viewType = 'chronosTaskDetail';

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private onChanged: () => void;
  private disposables: vscode.Disposable[] = [];

  private mode: 'view' | 'create' = 'view';
  private task: Task | null = null;
  private createScope: { scope: 'personal' | 'board'; boardId?: string; boardName?: string } = { scope: 'personal' };
  private boards: Board[] = [];

  static createOrShow(extensionUri: vscode.Uri, onChanged: () => void, opts: OpenOptions = {}): TaskDetailPanel {
    const column = vscode.ViewColumn.Active;

    if (TaskDetailPanel.current) {
      TaskDetailPanel.current.onChanged = onChanged;
      TaskDetailPanel.current.panel.reveal(column);
      void TaskDetailPanel.current.configure(opts);
      return TaskDetailPanel.current;
    }

    const panel = vscode.window.createWebviewPanel(
      TaskDetailPanel.viewType,
      opts.create ? 'Nova tarefa' : opts.task?.title ?? 'Tarefa',
      column,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
      }
    );

    TaskDetailPanel.current = new TaskDetailPanel(panel, extensionUri, onChanged);
    void TaskDetailPanel.current.configure(opts);
    return TaskDetailPanel.current;
  }

  private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, onChanged: () => void) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.onChanged = onChanged;

    this.panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'icon.png');
    this.panel.webview.html = this.html();
    this.panel.webview.onDidReceiveMessage((m) => this.onMessage(m), null, this.disposables);
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
  }

  /** Re-render the open panel from the backend (used by the global refresh hub). */
  static refreshCurrent(): void {
    TaskDetailPanel.current?.refresh();
  }

  /** Called by the extension when an already-open panel should re-render (external change). */
  refresh(): void {
    if (this.mode === 'view' && this.task) {
      getTaskDetail(this.task.ref)
        .then((full) => {
          if (full) {
            this.task = full;
            this.postRender();
          }
        })
        .catch(() => {
          /* keep current view */
        });
    }
  }

  private async configure(opts: OpenOptions): Promise<void> {
    if (opts.create) {
      this.mode = 'create';
      this.task = null;
      this.createScope = {
        scope: opts.create.scope ?? (opts.create.boardId ? 'board' : 'personal'),
        boardId: opts.create.boardId,
        boardName: opts.create.boardName,
      };
      this.panel.title = 'Nova tarefa';
      this.boards = await listBoards().catch(() => []);
      this.postRender();
      return;
    }

    if (opts.task) {
      this.mode = 'view';
      this.task = opts.task;
      this.panel.title = opts.task.title;
      this.postRender(); // summary first
      try {
        const full = await getTaskDetail(opts.task.ref);
        if (full) {
          this.task = full;
          this.panel.title = full.title || opts.task.title;
          this.postRender();
        }
      } catch {
        /* keep summary on failure */
      }
    }
  }

  private async onMessage(msg: any): Promise<void> {
    try {
      switch (msg?.command) {
        case 'ready':
          this.postRender();
          break;
        case 'createTask':
          await this.handleCreate(msg);
          break;
        case 'saveField':
          if (msg.field) await this.applyUpdate({ [msg.field]: msg.value });
          break;
        case 'changeStatus':
          await this.applyUpdate({ status: String(msg.status) });
          break;
        case 'checklistAdd':
          await this.handleChecklist(async (t) => addChecklistItem(t.board_id!, t.id, String(msg.title)));
          break;
        case 'checklistToggle':
          await this.handleChecklist(async (t) => toggleChecklistItem(t.board_id!, String(msg.itemId)));
          break;
        case 'checklistDelete':
          await this.handleChecklist(async (t) => deleteChecklistItem(t.board_id!, String(msg.itemId)));
          break;
      }
    } catch (err: unknown) {
      const m = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`Chronos: ${m === 'not_authenticated' ? 'Você não está autenticado.' : m}`);
      this.postRender(); // clear saving state
    }
  }

  private async handleCreate(msg: any): Promise<void> {
    const title = String(msg.title ?? '').trim();
    if (!title) {
      vscode.window.showWarningMessage('Chronos: o título é obrigatório.');
      this.postRender();
      return;
    }
    const scope: 'personal' | 'board' = msg.scope === 'board' ? 'board' : 'personal';
    const description = str(msg.description);
    const priority = str(msg.priority);
    const due_date = str(msg.due_date);

    let created: Task;
    if (scope === 'board') {
      const boardId = String(msg.boardId ?? '');
      if (!boardId) {
        vscode.window.showWarningMessage('Chronos: selecione um board de destino.');
        this.postRender();
        return;
      }
      created = await createBoardTask({ board_id: boardId, title, description, priority, status: str(msg.status), due_date });
    } else {
      created = await createPersonalTask({ title, description, priority, status: str(msg.status), due_date });
    }

    this.mode = 'view';
    try {
      this.task = await getTaskDetail(created.ref);
    } catch {
      this.task = created;
    }
    this.panel.title = this.task?.title ?? title;
    this.postRender();
    this.onChanged();
    vscode.window.showInformationMessage(`Chronos: tarefa "${title}" criada.`);
  }

  private async applyUpdate(fields: Record<string, unknown>): Promise<void> {
    const t = this.task;
    if (!t) return;
    if (t.kind === 'board' && t.board_id) {
      await updateBoardTask(t.id, t.board_id, fields);
    } else {
      await updateTask(t.id, fields);
    }
    await this.reload();
  }

  private async handleChecklist(op: (t: Task) => Promise<void>): Promise<void> {
    const t = this.task;
    if (!t || t.kind !== 'board' || !t.board_id) return;
    await op(t);
    await this.reload();
  }

  private async reload(): Promise<void> {
    if (this.task) {
      const full = await getTaskDetail(this.task.ref);
      if (full) this.task = full;
    }
    this.postRender();
    this.onChanged();
  }

  private postRender(): void {
    this.post({
      command: 'render',
      mode: this.mode,
      task: this.task,
      createScope: this.createScope,
      statuses: STATUSES,
      priorities: PRIORITIES,
      boards: this.boards.map((b) => ({ id: b.id, name: b.name })),
    });
  }

  private post(message: any): void {
    void this.panel.webview.postMessage(message);
  }

  private dispose(): void {
    TaskDetailPanel.current = undefined;
    while (this.disposables.length) this.disposables.pop()?.dispose();
    this.panel.dispose();
  }

  private html(): string {
    const w = this.panel.webview;
    const css = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'task', 'task.css'));
    const chatCss = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'chat', 'chat.css'));
    const md = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'chat', 'markdown.js'));
    const js = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'task', 'task.js'));
    const nonce = makeNonce();

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"/>
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; img-src ${w.cspSource} https: data:; style-src ${w.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<link href="${chatCss}" rel="stylesheet"/>
<link href="${css}" rel="stylesheet"/>
<title>Tarefa Chronos</title>
</head>
<body>
<div id="root"><div class="state">Carregando…</div></div>
<script nonce="${nonce}" src="${md}"></script>
<script nonce="${nonce}" src="${js}"></script>
</body>
</html>`;
  }
}

function str(v: unknown): string | undefined {
  const s = String(v ?? '').trim();
  return s ? s : undefined;
}

function makeNonce(): string {
  let s = '';
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}
