import * as vscode from 'vscode';
import { archiveTask, archiveBoardTask, updateTask, updateBoardTask, Task } from '../api/client';

const STATUS_ITEMS: vscode.QuickPickItem[] = [
  { label: '○ Pendente', description: 'pending' },
  { label: '◐ Em Progresso', description: 'in_progress' },
  { label: '◉ Em Revisão', description: 'in_review' },
  { label: '✓ Concluído', description: 'done' },
  { label: '⚠ Atrasado', description: 'overdue' },
];

/** Quick status change from the sidebar tree item (real-time), synced via onRefresh. */
export async function cmdSetTaskStatus(task: Task, onRefresh: () => void): Promise<void> {
  const pick = await vscode.window.showQuickPick(
    STATUS_ITEMS.filter((s) => s.description !== task.status),
    { title: `Alterar status — ${task.title}`, placeHolder: 'Selecione o novo status' }
  );
  if (!pick?.description) return;

  try {
    if (task.board_id) {
      await updateBoardTask(task.id, task.board_id, { status: pick.description });
    } else {
      await updateTask(task.id, { status: pick.description });
    }
    vscode.window.showInformationMessage(`Chronos: status atualizado para "${pick.label.replace(/^[^\s]+\s/, '')}".`);
    onRefresh();
  } catch (err: unknown) {
    vscode.window.showErrorMessage(`Chronos: erro ao atualizar status — ${err instanceof Error ? err.message : String(err)}`);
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
