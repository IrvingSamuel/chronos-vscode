/* global acquireVsCodeApi */
(function () {
  'use strict';

  const vscode = acquireVsCodeApi();
  const root = document.getElementById('root');

  let state = { mode: 'view', task: null, createScope: { scope: 'personal' }, statuses: [], priorities: [], boards: [] };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function md(text) {
    const r = window.renderMarkdown || function (t) { return esc(t); };
    return r(text || '');
  }

  function dateValue(v) {
    if (!v) return '';
    return String(v).slice(0, 10);
  }

  function options(list, selected) {
    return list
      .map((o) => '<option value="' + esc(o.key) + '"' + (o.key === selected ? ' selected' : '') + '>' + esc(o.label) + '</option>')
      .join('');
  }

  // ─── Create form ─────────────────────────────────────────────
  function renderCreate() {
    const sc = state.createScope || { scope: 'personal' };
    const destSelected = sc.scope === 'board' && sc.boardId ? 'board:' + sc.boardId : 'personal';
    const boardOpts = state.boards
      .map((b) => '<option value="board:' + esc(b.id) + '"' + ('board:' + b.id === destSelected ? ' selected' : '') + '>' + esc(b.name) + '</option>')
      .join('');

    root.innerHTML =
      '<div class="ref">Nova tarefa</div>' +
      '<h1 class="task-title-h">Criar tarefa</h1>' +
      '<div class="form">' +
        field('Destino', '<select id="f-dest"><option value="personal"' + (destSelected === 'personal' ? ' selected' : '') + '>Pessoal</option>' + boardOpts + '</select>') +
        field('Título', '<input id="f-title" type="text" placeholder="Ex.: Revisar PR de autenticação" />') +
        field('Descrição', '<textarea id="f-desc" rows="4" placeholder="Detalhes da tarefa…"></textarea>') +
        '<div class="row">' +
          field('Status', '<select id="f-status">' + options(state.statuses, 'pending') + '</select>') +
          field('Prioridade', '<select id="f-prio">' + options(state.priorities, 'medium') + '</select>') +
          field('Prazo', '<input id="f-due" type="date" />') +
        '</div>' +
        '<div class="actions"><button id="btn-create" class="primary">Criar tarefa</button></div>' +
      '</div>';

    document.getElementById('btn-create').addEventListener('click', () => {
      const dest = document.getElementById('f-dest').value;
      const scope = dest === 'personal' ? 'personal' : 'board';
      const boardId = scope === 'board' ? dest.slice('board:'.length) : undefined;
      vscode.postMessage({
        command: 'createTask',
        scope,
        boardId,
        title: document.getElementById('f-title').value,
        description: document.getElementById('f-desc').value,
        status: document.getElementById('f-status').value,
        priority: document.getElementById('f-prio').value,
        due_date: document.getElementById('f-due').value,
      });
    });
  }

  function field(label, control) {
    return '<label class="fld"><span class="fld-label">' + esc(label) + '</span>' + control + '</label>';
  }

  // ─── View / edit ─────────────────────────────────────────────
  function renderView() {
    const t = state.task;
    if (!t) { root.innerHTML = '<div class="state">Tarefa não encontrada.</div>'; return; }
    const isBoard = t.kind === 'board' && t.board_id;

    const items = (t.checklist_items || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0));
    const done = items.filter((i) => i.is_done).length;

    const checklistHtml = isBoard
      ? '<ul class="checklist">' +
          items
            .map(
              (i) =>
                '<li data-id="' + esc(i.id) + '">' +
                '<input type="checkbox" class="chk"' + (i.is_done ? ' checked' : '') + ' data-id="' + esc(i.id) + '"/>' +
                '<span class="chk-title' + (i.is_done ? ' done' : '') + '">' + esc(i.title) + '</span>' +
                '<button class="chk-del" data-id="' + esc(i.id) + '" title="Remover">✕</button>' +
                '</li>'
            )
            .join('') +
          '</ul>' +
          '<div class="chk-add"><input id="chk-new" type="text" placeholder="Adicionar item…" /><button id="btn-chk-add" class="ghost">＋</button></div>'
      : '<p class="empty">Checklist disponível apenas em tarefas de quadro.</p>';

    const descHtml = isBoard
      ? '<textarea id="f-desc" rows="5" class="desc-edit">' + esc(t.description || '') + '</textarea>' +
        '<div class="actions-inline"><button id="btn-desc-save" class="ghost">Salvar descrição</button></div>'
      : (t.description ? '<div class="md">' + md(t.description) + '</div>' : '<p class="empty">Sem descrição.</p>');

    const comments = t.comments || [];
    const commentsHtml = comments.length
      ? comments
          .map(
            (c) =>
              '<div class="comment"><div class="comment-head"><strong>' + esc(c.user_name || 'Usuário') + '</strong>' +
              '<span class="date">' + esc(c.created_at || '') + '</span></div><div class="md">' + md(c.body || '') + '</div></div>'
          )
          .join('')
      : '<p class="empty">Nenhum comentário.</p>';

    root.innerHTML =
      '<div class="ref">' + esc((t.source && t.source.label) || (isBoard ? 'Board' : 'Pessoal')) + (t.board_name ? ' · ' + esc(t.board_name) : '') + '</div>' +
      '<input id="f-title" class="task-title-input" type="text" value="' + esc(t.title) + '" />' +
      '<div class="meta">' +
        '<label class="pill">Status <select id="f-status">' + options(state.statuses, t.status) + '</select></label>' +
        '<label class="pill">Prioridade <select id="f-prio">' + options(state.priorities, t.priority) + '</select></label>' +
        '<label class="pill">Prazo <input id="f-due" type="date" value="' + esc(dateValue(t.due_date)) + '" /></label>' +
      '</div>' +
      '<h2 class="section">Descrição</h2>' + descHtml +
      (t.status_summary ? '<h2 class="section">Resumo de status</h2><div class="summary-box md">' + md(t.status_summary) + '</div>' : '') +
      '<h2 class="section">Checklist ' + (items.length ? '<span class="progress">' + done + '/' + items.length + '</span>' : '') + '</h2>' +
      checklistHtml +
      '<h2 class="section">Comentários</h2>' + commentsHtml;

    // Field listeners
    const title = document.getElementById('f-title');
    title.addEventListener('change', () => {
      const v = title.value.trim();
      if (v && v !== t.title) vscode.postMessage({ command: 'saveField', field: 'title', value: v });
    });
    document.getElementById('f-status').addEventListener('change', (e) => {
      vscode.postMessage({ command: 'changeStatus', status: e.target.value });
    });
    document.getElementById('f-prio').addEventListener('change', (e) => {
      vscode.postMessage({ command: 'saveField', field: 'priority', value: e.target.value });
    });
    document.getElementById('f-due').addEventListener('change', (e) => {
      if (e.target.value) vscode.postMessage({ command: 'saveField', field: 'due_date', value: e.target.value });
    });

    if (isBoard) {
      const descSave = document.getElementById('btn-desc-save');
      if (descSave) descSave.addEventListener('click', () => {
        vscode.postMessage({ command: 'saveField', field: 'description', value: document.getElementById('f-desc').value });
      });
      const addBtn = document.getElementById('btn-chk-add');
      const addInput = document.getElementById('chk-new');
      function doAdd() {
        const v = addInput.value.trim();
        if (v) vscode.postMessage({ command: 'checklistAdd', title: v });
      }
      if (addBtn) addBtn.addEventListener('click', doAdd);
      if (addInput) addInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });

      root.querySelectorAll('.chk').forEach((el) => {
        el.addEventListener('change', () => vscode.postMessage({ command: 'checklistToggle', itemId: el.dataset.id }));
      });
      root.querySelectorAll('.chk-del').forEach((el) => {
        el.addEventListener('click', () => vscode.postMessage({ command: 'checklistDelete', itemId: el.dataset.id }));
      });
    }
  }

  function render() {
    if (state.mode === 'create') renderCreate();
    else renderView();
  }

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg.command === 'render') {
      state = {
        mode: msg.mode || 'view',
        task: msg.task || null,
        createScope: msg.createScope || { scope: 'personal' },
        statuses: msg.statuses || [],
        priorities: msg.priorities || [],
        boards: msg.boards || [],
      };
      render();
    }
  });

  vscode.postMessage({ command: 'ready' });
})();
