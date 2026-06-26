import * as vscode from 'vscode';

let item: vscode.StatusBarItem;

export function createStatusBar(): vscode.StatusBarItem {
  item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10);
  item.show();
  setUnauthenticated();
  return item;
}

export function setUnauthenticated(): void {
  item.text = '$(clock) Chronos: Login';
  item.tooltip = 'Clique para fazer login no Chronos';
  item.command = 'chronos.login';
  item.backgroundColor = undefined;
}

export function setNoBoard(): void {
  item.text = '$(clock) Chronos';
  item.tooltip = 'Nenhum board selecionado — clique para escolher';
  item.command = 'chronos.switchBoard';
  item.backgroundColor = undefined;
}

export function setBoard(name: string, pendingCount?: number): void {
  const badge = typeof pendingCount === 'number' ? `  $(circle-outline) ${pendingCount}` : '';
  item.text = `$(clock) ${name}${badge}`;
  item.tooltip = `Board ativo: ${name} — clique para trocar`;
  item.command = 'chronos.switchBoard';
  item.backgroundColor = undefined;
}

export function setLoading(): void {
  item.text = '$(sync~spin) Chronos';
  item.tooltip = 'Carregando…';
}
