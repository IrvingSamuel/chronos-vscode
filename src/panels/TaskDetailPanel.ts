import * as vscode from 'vscode';
import { Task, getTaskDetail } from '../api/client';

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

export function openTaskDetailPanel(task: Task, extensionUri: vscode.Uri): void {
  const panel = vscode.window.createWebviewPanel(
    'chronosTaskDetail',
    task.title,
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
    }
  );
  panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'icon.png');

  // Render summary immediately, then enrich with full detail (description/checklist/comments).
  panel.webview.html = render(task, panel.webview, extensionUri);

  getTaskDetail(task.ref)
    .then((full) => {
      if (full) {
        panel.title = full.title || task.title;
        panel.webview.html = render(full, panel.webview, extensionUri);
      }
    })
    .catch(() => {
      /* keep the summary view on failure */
    });
}

function render(task: Task, webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const mdUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'chat', 'markdown.js'));
  const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'chat', 'chat.css'));
  const nonce = makeNonce();

  const statusLabel = STATUS_LABELS[task.status] ?? task.status;
  const priorityLabel = PRIORITY_LABELS[task.priority] ?? task.priority;

  const checklistItems = (task.checklist_items ?? []).slice().sort((a, b) => a.position - b.position);
  const checklistDone = checklistItems.filter((i) => i.is_done).length;
  const checklistTotal = checklistItems.length;
  const checklist = checklistItems
    .map((i) => `<li class="${i.is_done ? 'done' : ''}"><span class="box">${i.is_done ? '✓' : ''}</span>${esc(i.title)}</li>`)
    .join('');

  const assignees = (task.assignees ?? []).length
    ? (task.assignees ?? []).map((a) => `<span class="chip">${esc(a.name)}</span>`).join('')
    : '<span class="muted">Sem responsável</span>';

  const comments = task.comments ?? [];
  const commentsHtml = comments.length
    ? comments
        .map(
          (c, i) =>
            `<div class="comment"><div class="comment-head"><strong>${esc(c.user_name ?? 'Usuário')}</strong>` +
            `<span class="date">${esc(c.created_at ?? '')}</span></div>` +
            `<div class="md" data-md="comment-${i}"></div></div>`
        )
        .join('')
    : '<p class="empty">Nenhum comentário.</p>';

  // Markdown payload rendered client-side via the shared renderer.
  const payload = {
    description: task.description ?? '',
    summary: task.status_summary ?? '',
    comments: comments.map((c) => c.body ?? ''),
  };
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"/>
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; img-src ${webview.cspSource} https: data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<link href="${cssUri}" rel="stylesheet"/>
<style>
  body { padding: 2rem 2.4rem; max-width: 780px; margin: 0 auto; overflow-y: auto; height: auto; }
  .ref { font-size: .75rem; opacity: .5; letter-spacing: .04em; text-transform: uppercase; }
  h1.task-title { font-size: 1.5rem; margin: .2rem 0 1rem; line-height: 1.3; }
  .meta { display: flex; flex-wrap: wrap; gap: .5rem; margin-bottom: 1.6rem; align-items: center; }
  .badge { font-size: .78rem; padding: .2rem .6rem; border-radius: 999px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
  .badge.status-pending { background: #6e7681; color: #fff; }
  .badge.status-in_progress { background: #1f6feb; color: #fff; }
  .badge.status-in_review { background: #bb8009; color: #fff; }
  .badge.status-done { background: #238636; color: #fff; }
  .badge.status-overdue { background: #da3633; color: #fff; }
  .badge.prio-critical { background: #8957e5; color: #fff; }
  .badge.prio-high { background: #da3633; color: #fff; }
  .badge.prio-medium { background: #bb8009; color: #fff; }
  .badge.prio-low { background: #2d6a4f; color: #fff; }
  .chip { font-size: .78rem; padding: .15rem .55rem; border-radius: 999px; background: var(--vscode-editor-inactiveSelectionBackground); }
  .muted { opacity: .55; font-size: .85rem; }
  h2.section { font-size: .95rem; text-transform: uppercase; letter-spacing: .05em; opacity: .7; margin: 1.8rem 0 .6rem; }
  .md { line-height: 1.65; }
  .md > *:first-child { margin-top: 0; } .md > *:last-child { margin-bottom: 0; }
  .md p { margin: .5rem 0; } .md ul, .md ol { margin: .5rem 0; padding-left: 1.4rem; }
  .md h1, .md h2, .md h3, .md h4 { margin: .9rem 0 .4rem; line-height: 1.3; }
  .md a { color: var(--vscode-textLink-foreground); }
  .md blockquote { border-left: 3px solid var(--vscode-textBlockQuote-border); background: var(--vscode-textBlockQuote-background); margin: .6rem 0; padding: .4rem .8rem; border-radius: 0 4px 4px 0; }
  ul.checklist { list-style: none; padding: 0; margin: 0; }
  ul.checklist li { display: flex; align-items: center; gap: .55rem; padding: .35rem 0; border-bottom: 1px solid var(--vscode-panel-border); }
  ul.checklist li:last-child { border-bottom: none; }
  ul.checklist li.done { opacity: .55; text-decoration: line-through; }
  .box { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border: 1.5px solid var(--vscode-checkbox-border, currentColor); border-radius: 4px; font-size: .8rem; flex-shrink: 0; }
  li.done .box { background: #238636; border-color: #238636; color: #fff; }
  .progress { font-size: .8rem; opacity: .6; font-weight: normal; margin-left: .5rem; }
  .comment { padding: .7rem 0; border-bottom: 1px solid var(--vscode-panel-border); }
  .comment:last-child { border-bottom: none; }
  .comment-head { display: flex; gap: .6rem; align-items: baseline; }
  .date { font-size: .75rem; opacity: .5; }
  .empty { opacity: .5; font-size: .85rem; font-style: italic; }
  .summary-box { background: var(--vscode-textBlockQuote-background); border-left: 3px solid var(--vscode-textBlockQuote-border); padding: .2rem 1rem; border-radius: 4px; }
</style>
</head>
<body>
  <div class="ref">${esc(task.source?.label ?? (task.kind === 'board' ? 'Board' : 'Pessoal'))}${task.board_name ? ' · ' + esc(task.board_name) : ''}</div>
  <h1 class="task-title">${esc(task.title)}</h1>
  <div class="meta">
    <span class="badge status-${esc(task.status)}">${esc(statusLabel)}</span>
    <span class="badge prio-${esc(task.priority)}">${esc(priorityLabel)}</span>
    ${task.due_date ? `<span class="badge">⏰ ${esc(task.due_date)}</span>` : ''}
    <span style="margin-left:auto">${assignees}</span>
  </div>

  <h2 class="section">Descrição</h2>
  ${task.description ? `<div class="md" data-md="description"></div>` : '<p class="empty">Sem descrição.</p>'}

  ${task.status_summary ? `<h2 class="section">Resumo de status</h2><div class="summary-box"><div class="md" data-md="summary"></div></div>` : ''}

  <h2 class="section">Checklist ${checklistTotal ? `<span class="progress">${checklistDone}/${checklistTotal}</span>` : ''}</h2>
  ${checklist ? `<ul class="checklist">${checklist}</ul>` : '<p class="empty">Nenhum item.</p>'}

  <h2 class="section">Comentários</h2>
  ${commentsHtml}

  <script type="application/json" id="chronos-task-data" nonce="${nonce}">${json}</script>
  <script nonce="${nonce}" src="${mdUri}"></script>
  <script nonce="${nonce}">
    (function () {
      var data = {};
      try { data = JSON.parse(document.getElementById('chronos-task-data').textContent); } catch (e) {}
      var render = window.renderMarkdown || function (t) { return t; };
      var desc = document.querySelector('[data-md="description"]');
      if (desc) desc.innerHTML = render(data.description || '');
      var sum = document.querySelector('[data-md="summary"]');
      if (sum) sum.innerHTML = render(data.summary || '');
      (data.comments || []).forEach(function (body, i) {
        var el = document.querySelector('[data-md="comment-' + i + '"]');
        if (el) el.innerHTML = render(body || '');
      });
    })();
  </script>
</body>
</html>`;
}

function esc(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function makeNonce(): string {
  let s = '';
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}
