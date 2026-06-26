/* global acquireVsCodeApi */
(function () {
  'use strict';

  const vscode = acquireVsCodeApi();
  const boardEl = document.getElementById('board');
  const btnRefresh = document.getElementById('btn-refresh');
  const nameEl = document.getElementById('board-name');

  let columns = [];

  function escapeText(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function priorityClass(p) {
    if (p === 'critical') return 'prio-critical';
    return p === 'high' ? 'prio-high' : p === 'low' ? 'prio-low' : 'prio-medium';
  }
  function priorityLabel(p) {
    if (p === 'critical') return 'Crítica';
    return p === 'high' ? 'Alta' : p === 'low' ? 'Baixa' : 'Média';
  }

  function render(cols, tasks) {
    columns = cols;
    boardEl.className = '';
    boardEl.innerHTML = '';

    for (const col of cols) {
      const colTasks = tasks.filter((t) => (t.status || 'pending') === col.key);
      const column = document.createElement('div');
      column.className = 'column';

      const head = document.createElement('div');
      head.className = 'column-head';
      head.innerHTML =
        '<span><span class="dot dot-' + col.key + '"></span>' + escapeText(col.label) + '</span>' +
        '<span class="count">' + colTasks.length + '</span>';
      column.appendChild(head);

      const cards = document.createElement('div');
      cards.className = 'cards';

      if (!colTasks.length) {
        const e = document.createElement('div');
        e.className = 'empty-col';
        e.textContent = '—';
        cards.appendChild(e);
      }

      for (const t of colTasks) {
        const card = document.createElement('div');
        card.className = 'card';
        card.dataset.id = t.id;

        const assignees = (t.assignees || []).map((a) => a.name).join(', ');
        const options = cols
          .map((c) => '<option value="' + c.key + '"' + (c.key === t.status ? ' selected' : '') + '>' + escapeText(c.label) + '</option>')
          .join('');

        card.innerHTML =
          '<div class="card-title">' + escapeText(t.title) + '</div>' +
          '<div class="card-foot">' +
            '<span class="prio ' + priorityClass(t.priority) + '">' + priorityLabel(t.priority) + '</span>' +
            (t.due_date ? '<span class="assignee">⏰ ' + escapeText(t.due_date) + '</span>' : '') +
            (assignees ? '<span class="assignee">👤 ' + escapeText(assignees) + '</span>' : '') +
          '</div>' +
          '<select class="card-move" data-id="' + t.id + '">' + options + '</select>';

        cards.appendChild(card);
      }

      column.appendChild(cards);
      boardEl.appendChild(column);
    }
  }

  // Delegated events
  boardEl.addEventListener('click', (e) => {
    if (e.target.classList.contains('card-move')) return; // let select handle itself
    const card = e.target.closest('.card');
    if (card) vscode.postMessage({ command: 'openTask', id: card.dataset.id });
  });

  boardEl.addEventListener('change', (e) => {
    if (e.target.classList.contains('card-move')) {
      vscode.postMessage({ command: 'moveTask', id: e.target.dataset.id, status: e.target.value });
    }
  });

  // Prevent select click from opening the task
  boardEl.addEventListener('mousedown', (e) => {
    if (e.target.classList.contains('card-move')) e.stopPropagation();
  });

  btnRefresh.addEventListener('click', () => vscode.postMessage({ command: 'refresh' }));

  window.addEventListener('message', (event) => {
    const msg = event.data;
    switch (msg.command) {
      case 'loading':
        boardEl.className = 'loading';
        boardEl.innerHTML = '<div class="state">Carregando…</div>';
        break;
      case 'render':
        if (msg.boardName) nameEl.textContent = msg.boardName;
        render(msg.columns, msg.tasks || []);
        break;
      case 'error':
        boardEl.className = '';
        boardEl.innerHTML = '<div class="state">⚠ ' + escapeText(msg.text) + '</div>';
        break;
    }
  });

  vscode.postMessage({ command: 'ready' });
})();
