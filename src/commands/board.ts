import * as vscode from 'vscode';
import { listBoards, Board } from '../api/client';

export async function cmdSwitchBoard(
  onBoardSelected: (board: Board) => void
): Promise<void> {
  let boards: Board[];
  try {
    boards = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Chronos: Carregando boards...' },
      () => listBoards()
    );
  } catch (err: unknown) {
    vscode.window.showErrorMessage(`Chronos: Erro ao listar boards — ${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  if (!boards.length) {
    vscode.window.showInformationMessage('Chronos: Nenhum board encontrado.');
    return;
  }

  const items: vscode.QuickPickItem[] = boards.map((b) => ({
    label: b.name,
    description: `${b.member_count} membro(s) · ${b.plan_slug}`,
    detail: b.id,
  }));

  const pick = await vscode.window.showQuickPick(items, {
    title: 'Chronos: Selecionar Board',
    placeHolder: 'Escolha um board para ativar',
  });

  if (!pick) return;

  const board = boards.find((b) => b.id === pick.detail);
  if (!board) return;

  // Persist in workspace configuration
  const config = vscode.workspace.getConfiguration('chronos');
  await config.update('activeBoardId', board.id, vscode.ConfigurationTarget.Global);
  await config.update('activeBoardName', board.name, vscode.ConfigurationTarget.Global);

  onBoardSelected(board);
  vscode.window.showInformationMessage(`Chronos: Board "${board.name}" ativado.`);
}
