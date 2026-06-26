import * as vscode from 'vscode';
import { Task, listUnifiedTasks } from '../api/client';

const STATUS_ORDER = ['overdue', 'in_progress', 'in_review', 'pending', 'done'];
const STATUS_LABELS: Record<string, string> = {
  overdue: 'Atrasado',
  pending: 'Pendente',
  in_progress: 'Em Progresso',
  in_review: 'Em Revisão',
  done: 'Concluído',
};

export class TaskItem extends vscode.TreeItem {
  constructor(public readonly task: Task) {
    super(task.title, vscode.TreeItemCollapsibleState.None);
    this.contextValue = 'task';
    this.iconPath = iconForStatus(task.status);
    this.tooltip = buildTooltip(task);
    this.description = buildDescription(task);
    this.command = {
      command: 'chronos.viewTaskDetail',
      title: 'Ver Detalhes',
      arguments: [task],
    };
  }
}

class GroupItem extends vscode.TreeItem {
  constructor(label: string, public readonly tasks: Task[]) {
    super(`${label}`, vscode.TreeItemCollapsibleState.Expanded);
    this.description = `${tasks.length}`;
    this.contextValue = 'statusGroup';
  }
}

type Node = GroupItem | TaskItem;

export class TasksTreeProvider implements vscode.TreeDataProvider<Node> {
  private _onDidChangeTreeData = new vscode.EventEmitter<Node | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private tasks: Task[] = [];
  private loaded = false;
  private loading = false;

  refresh(): void {
    void this.load();
  }

  async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    try {
      this.tasks = await listUnifiedTasks();
      this.loaded = true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== 'not_authenticated') {
        vscode.window.showErrorMessage(`Chronos: Erro ao carregar tarefas — ${msg}`);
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
    if (element instanceof GroupItem) {
      return element.tasks.map((t) => new TaskItem(t));
    }
    if (element) return [];
    return groupByStatus(this.tasks);
  }
}

// ── Shared helpers (also used by BoardTreeProvider) ──────────────────────────

export function groupByStatus(tasks: Task[]): GroupItem[] {
  const groups: Record<string, Task[]> = {};
  for (const t of tasks) {
    const key = STATUS_LABELS[t.status] ? t.status : 'pending';
    (groups[key] ??= []).push(t);
  }
  return STATUS_ORDER.filter((k) => groups[k]?.length).map(
    (k) => new GroupItem(STATUS_LABELS[k], groups[k])
  );
}

export function iconForStatus(status: string): vscode.ThemeIcon {
  switch (status) {
    case 'done':
      return new vscode.ThemeIcon('pass-filled', new vscode.ThemeColor('testing.iconPassed'));
    case 'in_progress':
      return new vscode.ThemeIcon('sync~spin', new vscode.ThemeColor('charts.blue'));
    case 'in_review':
      return new vscode.ThemeIcon('eye', new vscode.ThemeColor('charts.yellow'));
    case 'overdue':
      return new vscode.ThemeIcon('warning', new vscode.ThemeColor('charts.red'));
    default:
      return new vscode.ThemeIcon('circle-large-outline', new vscode.ThemeColor('descriptionForeground'));
  }
}

function buildDescription(task: Task): string {
  const parts: string[] = [];
  const prio = priorityGlyph(task.priority);
  if (prio) parts.push(prio);
  if (task.due_date) parts.push(`⏰ ${task.due_date}`);
  if (task.board_name) parts.push(task.board_name);
  return parts.join('  ');
}

function priorityGlyph(priority: string): string {
  switch (priority) {
    case 'critical': return '🔥 crítica';
    case 'high': return '🔴 alta';
    case 'medium': return '🟡 média';
    case 'low': return '🟢 baixa';
    default: return '';
  }
}

function buildTooltip(task: Task): vscode.MarkdownString {
  const md = new vscode.MarkdownString();
  md.appendMarkdown(`**${task.title}**\n\n`);
  md.appendMarkdown(`Status: ${STATUS_LABELS[task.status] ?? task.status}  ·  Prioridade: ${task.priority}\n\n`);
  if (task.due_date) md.appendMarkdown(`Prazo: ${task.due_date}\n\n`);
  if (task.assignees?.length) md.appendMarkdown(`Responsáveis: ${task.assignees.map((a) => a.name).join(', ')}\n\n`);
  if (task.description) md.appendMarkdown(`${task.description.slice(0, 200)}${task.description.length > 200 ? '…' : ''}`);
  return md;
}
