import * as vscode from 'vscode';
import { ConversationStore, ConversationSummary } from '../store/ConversationStore';

export class ConversationTreeItem extends vscode.TreeItem {
  constructor(public readonly summary: ConversationSummary) {
    super(summary.title, vscode.TreeItemCollapsibleState.None);
    this.contextValue = 'conversation';
    this.id = summary.id;
    this.iconPath = new vscode.ThemeIcon('comment');
    this.tooltip = this.buildTooltip();
    this.description = relativeTime(summary.updatedAt) + (summary.scope === 'board' && summary.boardName ? ` · ${summary.boardName}` : '');
    this.command = {
      command: 'chronos.openConversation',
      title: 'Abrir Conversa',
      arguments: [summary.id],
    };
  }

  private buildTooltip(): string {
    const scope = this.summary.scope === 'board' ? `Board: ${this.summary.boardName ?? '—'}` : 'Pessoal';
    return `${this.summary.title}\n${scope} · ${this.summary.messageCount} mensagem(ns)`;
  }
}

export class ChatHistoryProvider implements vscode.TreeDataProvider<ConversationTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private readonly store: ConversationStore) {
    this.store.onDidChange(() => this._onDidChangeTreeData.fire());
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: ConversationTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): ConversationTreeItem[] {
    return this.store.summaries().map((s) => new ConversationTreeItem(s));
  }
}

function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  const w = Math.floor(d / 7);
  if (w < 5) return `${w}sem`;
  return new Date(ts).toLocaleDateString('pt-BR');
}
