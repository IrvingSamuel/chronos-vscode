import * as vscode from 'vscode';
import {
  createPersonalTask,
  createBoardTask,
  archiveTask,
  archiveBoardTask,
  listBoards,
  Task,
} from '../api/client';
import { openTaskDetailPanel } from '../panels/TaskDetailPanel';

const PRIORITIES: vscode.QuickPickItem[] = [
  { label: '🔥 Crítica', description: 'critical' },
  { label: '🔴 Alta', description: 'high' },
  { label: '🟡 Média', description: 'medium' },
  { label: '🟢 Baixa', description: 'low' },
];

export async function cmdCreateTask(onRefresh: () => void): Promise<void> {
  const boards = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: 'Chronos: carregando boards…' },
    () => listBoards().catch(() => [])
  );

  const scopeItems: vscode.QuickPickItem[] = [
    { label: '$(person) Pessoal', description: '__personal__', detail: 'Tarefa na sua dashboard pessoal' },
    ...boards.map((b) => ({ label: `$(project) ${b.name}`, description: b.id, detail: 'Tarefa no board' })),
  ];

  const scopePick = await vscode.window.showQuickPick(scopeItems, {
    title: 'Criar Tarefa — destino',
    placeHolder: 'Onde criar a tarefa?',
  });
  if (!scopePick) return;

  const isPersonal = scopePick.description === '__personal__';
  const boardId = isPersonal ? undefined : scopePick.description;

  const title = await vscode.window.showInputBox({
    title: 'Criar Tarefa — título',
    placeHolder: 'Ex.: Revisar PR de autenticação',
    validateInput: (v) => (v.trim() ? null : 'O título não pode ser vazio.'),
  });
  if (!title) return;

  const priorityPick = await vscode.window.showQuickPick(PRIORITIES, {
    title: 'Criar Tarefa — prioridade',
    placeHolder: 'Selecione a prioridade',
  });
  if (!priorityPick) return;
  const priority = priorityPick.description!;

  const description = await vscode.window.showInputBox({
    title: 'Criar Tarefa — descrição (opcional)',
    placeHolder: 'Detalhes da tarefa…',
  });

  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Chronos: criando tarefa…' },
      async () => {
        if (isPersonal) {
          await createPersonalTask({ title: title.trim(), description: description || undefined, priority });
        } else {
          await createBoardTask({ board_id: boardId!, title: title.trim(), description: description || undefined, priority });
        }
      }
    );
    vscode.window.showInformationMessage(`Chronos: tarefa "${title.trim()}" criada.`);
    onRefresh();
  } catch (err: unknown) {
    vscode.window.showErrorMessage(`Chronos: erro ao criar tarefa — ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function cmdArchiveTask(task: Task, onRefresh: () => void): Promise<void> {
  const confirm = await vscode.window.showWarningMessage(
    `Arquivar "${task.title}"?`,
    { modal: true },
    'Arquivar'
  );
  if (confirm !== 'Arquivar') return;

  try {
    if (task.board_id) {
      await archiveBoardTask(task.id, task.board_id);
    } else {
      await archiveTask(task.id);
    }
    vscode.window.showInformationMessage('Chronos: tarefa arquivada.');
    onRefresh();
  } catch (err: unknown) {
    vscode.window.showErrorMessage(`Chronos: erro ao arquivar — ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function cmdViewTaskDetail(task: Task, extensionUri: vscode.Uri): void {
  openTaskDetailPanel(task, extensionUri);
}
