import * as vscode from 'vscode';
import { listBoardTasks, updateBoardTask, Task } from '../api/client';
import { TaskDetailPanel } from './TaskDetailPanel';

const COLUMNS = [
  { key: 'pending', label: 'Pendente' },
  { key: 'in_progress', label: 'Em Progresso' },
  { key: 'in_review', label: 'Em Revisão' },
  { key: 'done', label: 'Concluído' },
];

export class BoardPanel {
  private static current: BoardPanel | undefined;
  private static readonly viewType = 'chronos.board';

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private disposables: vscode.Disposable[] = [];

  private boardId: string;
  private boardName: string;
  private tasks: Task[] = [];
  private onChanged: () => void;

  static createOrShow(extensionUri: vscode.Uri, boardId: string, boardName: string, onChanged: () => void = () => {}): BoardPanel {
    const column = vscode.ViewColumn.Active;

    if (BoardPanel.current) {
      BoardPanel.current.boardId = boardId;
      BoardPanel.current.boardName = boardName;
      BoardPanel.current.onChanged = onChanged;
      BoardPanel.current.panel.title = boardName;
      BoardPanel.current.panel.reveal(column);
      void BoardPanel.current.refresh();
      return BoardPanel.current;
    }

    const panel = vscode.window.createWebviewPanel(
      BoardPanel.viewType,
      boardName,
      column,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
      }
    );

    BoardPanel.current = new BoardPanel(panel, extensionUri, boardId, boardName, onChanged);
    return BoardPanel.current;
  }

  private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, boardId: string, boardName: string, onChanged: () => void) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.boardId = boardId;
    this.boardName = boardName;
    this.onChanged = onChanged;

    this.panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'icon.png');
    this.panel.webview.html = this.html();
    this.panel.webview.onDidReceiveMessage((m) => this.onMessage(m), null, this.disposables);
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
  }

  private async onMessage(msg: any): Promise<void> {
    switch (msg?.command) {
      case 'ready':
      case 'refresh':
        await this.refresh();
        break;
      case 'openTask': {
        const t = this.tasks.find((x) => x.id === msg.id);
        if (t) TaskDetailPanel.createOrShow(this.extensionUri, this.onChanged, { task: t });
        break;
      }
      case 'moveTask':
        await this.moveTask(String(msg.id), String(msg.status));
        break;
    }
  }

  static refreshCurrent(): void {
    void BoardPanel.current?.refresh();
  }

  async refresh(): Promise<void> {
    this.post({ command: 'loading' });
    try {
      this.tasks = await listBoardTasks(this.boardId);
      this.post({ command: 'render', boardName: this.boardName, columns: COLUMNS, tasks: this.tasks });
    } catch (err: unknown) {
      const m = err instanceof Error ? err.message : String(err);
      this.post({ command: 'error', text: m === 'not_authenticated' ? 'Faça login para ver o board.' : m });
    }
  }

  private async moveTask(taskId: string, status: string): Promise<void> {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const prev = task.status;
    task.status = status; // optimistic
    this.post({ command: 'render', boardName: this.boardName, columns: COLUMNS, tasks: this.tasks });
    try {
      await updateBoardTask(taskId, this.boardId, { status });
      this.onChanged(); // sync sidebar tree + detail panel
    } catch (err: unknown) {
      task.status = prev; // rollback
      this.post({ command: 'render', boardName: this.boardName, columns: COLUMNS, tasks: this.tasks });
      vscode.window.showErrorMessage(`Chronos: Erro ao mover tarefa — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private post(message: any): void {
    void this.panel.webview.postMessage(message);
  }

  private dispose(): void {
    BoardPanel.current = undefined;
    while (this.disposables.length) this.disposables.pop()?.dispose();
    this.panel.dispose();
  }

  private html(): string {
    const w = this.panel.webview;
    const css = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'board', 'board.css'));
    const js = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'board', 'board.js'));
    const nonce = makeNonce();

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"/>
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; style-src ${w.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<link href="${css}" rel="stylesheet"/>
<title>Quadro Chronos</title>
</head>
<body>
<header id="board-header">
  <h1 id="board-name">${esc(this.boardName)}</h1>
  <button id="btn-refresh" class="ghost" title="Atualizar">⟳ Atualizar</button>
</header>
<div id="board"></div>
<script nonce="${nonce}" src="${js}"></script>
</body>
</html>`;
  }
}

function esc(s: string): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function makeNonce(): string {
  let s = '';
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}
