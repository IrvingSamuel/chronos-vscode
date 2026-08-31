import * as vscode from 'vscode';
import { AuthManager } from './api/auth';
import { Task } from './api/client';
import { ConversationStore } from './store/ConversationStore';
import { TasksTreeProvider } from './providers/TasksTreeProvider';
import { BoardTreeProvider } from './providers/BoardTreeProvider';
import { ChatHistoryProvider } from './providers/ChatHistoryProvider';
import { ChatPanel } from './panels/ChatPanel';
import { BoardPanel } from './panels/BoardPanel';
import { TaskDetailPanel } from './panels/TaskDetailPanel';
import { AccountView } from './panels/AccountView';
import { createStatusBar, setBoard, setNoBoard, setUnauthenticated } from './statusBar';
import { cmdArchiveTask, cmdSetTaskStatus } from './commands/tasks';
import { cmdSwitchBoard } from './commands/board';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const auth = AuthManager.init(context.secrets);
  const store = new ConversationStore(context.globalState);

  const statusBar = createStatusBar();
  context.subscriptions.push(statusBar);

  // ── Tree providers ──────────────────────────────────────────────────────────
  const tasksProvider = new TasksTreeProvider();
  const boardProvider = new BoardTreeProvider();
  const historyProvider = new ChatHistoryProvider(store);
  const accountView = new AccountView(context.extensionUri);

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('chronos.myTasks', tasksProvider),
    vscode.window.registerTreeDataProvider('chronos.boardTasks', boardProvider),
    vscode.window.registerTreeDataProvider('chronos.chatHistory', historyProvider),
    vscode.window.registerWebviewViewProvider(AccountView.viewId, accountView),
  );

  // ── Restore active board ──────────────────────────────────────────────────────
  const cfg = () => vscode.workspace.getConfiguration('chronos');
  const activeBoardId = (): string => cfg().get('activeBoardId', '');
  const activeBoardName = (): string => cfg().get('activeBoardName', '');

  if (activeBoardId()) {
    boardProvider.setBoardId(activeBoardId());
  }

  // ── Auth state ────────────────────────────────────────────────────────────────
  async function applyAuthState(): Promise<void> {
    const token = await auth.getToken();
    const authed = !!token;
    await vscode.commands.executeCommand('setContext', 'chronos.authenticated', authed);
    void accountView.refresh();

    if (!authed) {
      setUnauthenticated();
      return;
    }

    if (activeBoardId()) {
      setBoard(activeBoardName());
      void boardProvider.load();
    } else {
      setNoBoard();
    }
    void tasksProvider.load();
  }

  await applyAuthState();

  // Single sync hub: keeps the sidebar trees, the Kanban panel and the task
  // detail panel in step after any mutation (from any surface).
  function refreshAll(): void {
    void tasksProvider.load();
    if (activeBoardId()) void boardProvider.load();
    BoardPanel.refreshCurrent();
    TaskDetailPanel.refreshCurrent();
  }

  // ── Commands ──────────────────────────────────────────────────────────────────
  context.subscriptions.push(
    vscode.commands.registerCommand('chronos.login', async () => {
      const ok = await auth.login();
      if (ok) await applyAuthState();
    }),

    vscode.commands.registerCommand('chronos.logout', async () => {
      await auth.logout();
      await applyAuthState();
    }),

    vscode.commands.registerCommand('chronos.refreshTasks', () => refreshAll()),

    vscode.commands.registerCommand('chronos.listMyTasks', () => {
      void vscode.commands.executeCommand('chronos.myTasks.focus');
    }),

    // ── Chat ──
    vscode.commands.registerCommand('chronos.openChat', () => {
      ChatPanel.createOrShow(context.extensionUri, store);
    }),

    vscode.commands.registerCommand('chronos.newChat', () => {
      const panel = ChatPanel.createOrShow(context.extensionUri, store);
      panel.newConversation(
        activeBoardId()
          ? { scope: 'personal', boardId: activeBoardId(), boardName: activeBoardName() }
          : undefined
      );
    }),

    vscode.commands.registerCommand('chronos.openConversation', (id: string) => {
      ChatPanel.createOrShow(context.extensionUri, store, id);
    }),

    vscode.commands.registerCommand('chronos.renameConversation', async (item: any) => {
      const id = item?.summary?.id ?? item?.id;
      if (!id) return;
      const conv = store.get(id);
      if (!conv) return;
      const title = await vscode.window.showInputBox({
        title: 'Renomear conversa',
        value: conv.title,
        validateInput: (v) => (v.trim() ? null : 'O título não pode ser vazio.'),
      });
      if (!title) return;
      conv.title = title.trim();
      await store.save(conv);
    }),

    vscode.commands.registerCommand('chronos.deleteConversation', async (item: any) => {
      const id = item?.summary?.id ?? item?.id;
      if (!id) return;
      const conv = store.get(id);
      const confirm = await vscode.window.showWarningMessage(
        `Excluir a conversa "${conv?.title ?? ''}"?`,
        { modal: true },
        'Excluir'
      );
      if (confirm !== 'Excluir') return;
      await store.delete(id);
    }),

    vscode.commands.registerCommand('chronos.clearHistory', async () => {
      const confirm = await vscode.window.showWarningMessage(
        'Limpar todo o histórico de conversas?',
        { modal: true },
        'Limpar tudo'
      );
      if (confirm !== 'Limpar tudo') return;
      await store.clear();
    }),

    // ── Tasks ──
    vscode.commands.registerCommand('chronos.createTask', () => {
      TaskDetailPanel.createOrShow(context.extensionUri, refreshAll, {
        create: activeBoardId()
          ? { scope: 'board', boardId: activeBoardId(), boardName: activeBoardName() }
          : { scope: 'personal' },
      });
    }),

    vscode.commands.registerCommand('chronos.viewTaskDetail', (task: Task) => {
      TaskDetailPanel.createOrShow(context.extensionUri, refreshAll, { task });
    }),

    vscode.commands.registerCommand('chronos.archiveTask', (item: any) => {
      const task: Task | undefined = item?.task ?? item;
      if (task?.id) cmdArchiveTask(task, refreshAll);
    }),

    vscode.commands.registerCommand('chronos.setTaskStatus', (item: any) => {
      const task: Task | undefined = item?.task ?? item;
      if (task?.id) cmdSetTaskStatus(task, refreshAll);
    }),

    // ── Board ──
    vscode.commands.registerCommand('chronos.switchBoard', () =>
      cmdSwitchBoard((board) => {
        boardProvider.setBoardId(board.id);
        setBoard(board.name);
        void boardProvider.load();
        void vscode.commands.executeCommand('chronos.boardTasks.focus');
      })
    ),

    vscode.commands.registerCommand('chronos.openBoard', async () => {
      if (!activeBoardId()) {
        await vscode.commands.executeCommand('chronos.switchBoard');
      }
      if (activeBoardId()) {
        BoardPanel.createOrShow(context.extensionUri, activeBoardId(), activeBoardName(), refreshAll);
      }
    }),
  );
}

export function deactivate(): void {
  // nothing to clean up
}
