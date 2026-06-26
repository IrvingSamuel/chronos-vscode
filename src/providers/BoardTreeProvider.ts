import * as vscode from 'vscode';
import { Task, listBoardTasks } from '../api/client';
import { TaskItem, groupByStatus } from './TasksTreeProvider';

type Node = vscode.TreeItem | TaskItem;

export class BoardTreeProvider implements vscode.TreeDataProvider<Node> {
  private _onDidChangeTreeData = new vscode.EventEmitter<Node | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private tasks: Task[] = [];
  private boardId = '';
  private loading = false;

  setBoardId(id: string): void {
    this.boardId = id;
    this.tasks = [];
    this._onDidChangeTreeData.fire();
  }

  refresh(): void {
    void this.load();
  }

  async load(): Promise<void> {
    if (!this.boardId || this.loading) return;
    this.loading = true;
    try {
      this.tasks = await listBoardTasks(this.boardId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== 'not_authenticated') {
        vscode.window.showErrorMessage(`Chronos: Erro ao carregar tarefas do board — ${msg}`);
      }
      this.tasks = [];
    } finally {
      this.loading = false;
      this._onDidChangeTreeData.fire();
    }
  }

  getTreeItem(element: Node): vscode.TreeItem {
    return element;
  }

  getChildren(element?: Node): Node[] {
    if (element && 'tasks' in element) {
      return (element as unknown as { tasks: Task[] }).tasks.map((t) => new TaskItem(t));
    }
    if (element) return [];
    if (!this.boardId) return [];
    return groupByStatus(this.tasks);
  }
}
