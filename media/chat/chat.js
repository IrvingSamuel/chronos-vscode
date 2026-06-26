/* global acquireVsCodeApi, renderMarkdown */
(function () {
  'use strict';

  const vscode = acquireVsCodeApi();

  const $ = (sel) => document.querySelector(sel);
  const app = $('#app');
  const messagesEl = $('#messages');
  const inputEl = $('#input');
  const btnSend = $('#btn-send');
  const btnNew = $('#btn-new');
  const btnToggle = $('#btn-toggle-sidebar');
  const convListEl = $('#conversations');
  const chatTitleEl = $('#chat-title');
  const scopeBtns = document.querySelectorAll('.scope-btn');
  const boardPill = $('#board-pill');

  let streaming = false;
  let scope = 'personal';
  let boardId = null;
  let boardName = null;
  let buffer = '';
  let assistantBubble = null;
  let rafPending = false;

  // User identity (for avatar): filled by 'setUser'
  let userAvatarUrl = null;
  let userInitials = '';

  // ── Rendering ───────────────────────────────────────────────────────────────

  function escapeText(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function clearMessages() {
    messagesEl.innerHTML = '';
  }

  function showEmptyState() {
    clearMessages();
    const el = document.createElement('div');
    el.id = 'empty-state';
    const logo = window.__chronosLogo ? '<img class="logo" src="' + window.__chronosLogo + '" alt="Chronos"/>' : '';
    el.innerHTML =
      logo + '<h1>Chronos AI</h1>' +
      '<p>Converse para criar, listar e gerenciar suas tarefas — direto na IDE.</p>' +
      '<div class="suggestions">' +
      '<button class="suggestion">Quais são minhas tarefas pendentes?</button>' +
      '<button class="suggestion">Crie uma tarefa para revisar o PR de login</button>' +
      '<button class="suggestion">Resuma o progresso do board</button>' +
      '</div>';
    messagesEl.appendChild(el);
  }

  function hideEmptyState() {
    const es = $('#empty-state');
    if (es) es.remove();
  }

  function applyAvatar(avatar, role) {
    if (role === 'assistant') {
      if (window.__assistantAvatar) {
        avatar.innerHTML = '<img class="avatar-img" src="' + window.__assistantAvatar + '" alt="AI"/>';
      } else {
        avatar.textContent = '✦';
      }
      return;
    }
    // user
    if (userAvatarUrl) {
      avatar.innerHTML = '<img class="avatar-img" src="' + userAvatarUrl + '" alt="Você"/>';
    } else {
      avatar.textContent = userInitials || '·';
    }
  }

  function makeRow(role, innerHtml, opts) {
    const row = document.createElement('div');
    row.className = 'message-row';
    const message = document.createElement('div');
    message.className = 'message';
    const avatar = document.createElement('div');
    avatar.className = 'avatar ' + role;
    applyAvatar(avatar, role);
    const bubble = document.createElement('div');
    bubble.className = 'bubble' + (opts && opts.streaming ? ' streaming' : '');
    const roleEl = document.createElement('div');
    roleEl.className = 'role';
    roleEl.textContent = role === 'user' ? 'Você' : 'Chronos AI';
    const content = document.createElement('div');
    content.className = 'content';
    content.innerHTML = innerHtml;
    bubble.appendChild(roleEl);
    bubble.appendChild(content);
    message.appendChild(avatar);
    message.appendChild(bubble);
    row.appendChild(message);
    messagesEl.appendChild(row);
    return { row, bubble, content };
  }

  function addUserMessage(text) {
    hideEmptyState();
    makeRow('user', '<p>' + escapeText(text).replace(/\n/g, '<br>') + '</p>');
    scrollToBottom();
  }

  function startAssistant() {
    hideEmptyState();
    buffer = '';
    const r = makeRow('assistant', '', { streaming: true });
    assistantBubble = r.bubble;
    scrollToBottom();
  }

  function renderAssistantBuffer() {
    if (!assistantBubble) return;
    const content = assistantBubble.querySelector('.content');
    content.innerHTML = renderMarkdown(buffer);
    scrollToBottom();
  }

  function finishAssistant(actions) {
    if (assistantBubble) {
      assistantBubble.classList.remove('streaming');
      renderAssistantBuffer();
      assistantBubble = null;
    }
    if (actions && Object.keys(actions).length) {
      appendActionsBadge(actions);
    }
  }

  function appendActionsBadge(actions) {
    const labels = {
      tasks_created: 'tarefa(s) criada(s)',
      tasks_updated: 'tarefa(s) atualizada(s)',
      tasks_archived: 'tarefa(s) arquivada(s)',
      tasks_unarchived: 'tarefa(s) reativada(s)',
      tasks_deleted: 'tarefa(s) excluída(s)',
      comments_added: 'comentário(s) adicionado(s)',
      dependencies_added: 'dependência(s) adicionada(s)',
    };
    const parts = [];
    for (const k of Object.keys(actions)) {
      const v = actions[k];
      if (typeof v === 'number' && v > 0 && labels[k]) parts.push(v + ' ' + labels[k]);
    }
    if (!parts.length) return;
    const wrap = document.createElement('div');
    wrap.className = 'actions-badge';
    wrap.innerHTML = '<span class="pill">✓ ' + parts.join(' · ') + '</span>';
    messagesEl.appendChild(wrap);
    scrollToBottom();
  }

  function addError(text) {
    if (assistantBubble) {
      assistantBubble.closest('.message-row').remove();
      assistantBubble = null;
    }
    const wrap = document.createElement('div');
    wrap.className = 'error-row';
    wrap.innerHTML = '<div class="box">⚠ ' + escapeText(text) + '</div>';
    messagesEl.appendChild(wrap);
    scrollToBottom();
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function setStreaming(active) {
    streaming = active;
    btnSend.disabled = active;
    inputEl.readOnly = active;
  }

  // ── Header / scope ───────────────────────────────────────────────────────────

  function applyHeader() {
    scopeBtns.forEach((b) => b.classList.toggle('active', b.dataset.scope === scope));
    if (boardId && boardName) {
      boardPill.style.display = '';
      boardPill.textContent = '⇄ ' + boardName;
    } else {
      boardPill.style.display = scope === 'board' ? '' : 'none';
      boardPill.textContent = 'Escolher board';
    }
  }

  // ── History ───────────────────────────────────────────────────────────────────

  function relTime(ts) {
    const diff = Date.now() - ts;
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'agora';
    if (min < 60) return min + 'min';
    const h = Math.floor(min / 60);
    if (h < 24) return h + 'h';
    const d = Math.floor(h / 24);
    if (d < 7) return d + 'd';
    return new Date(ts).toLocaleDateString('pt-BR');
  }

  function renderHistory(conversations, activeId) {
    convListEl.innerHTML = '';
    if (!conversations.length) {
      const e = document.createElement('div');
      e.className = 'conv-empty';
      e.textContent = 'Nenhuma conversa ainda.';
      convListEl.appendChild(e);
      return;
    }
    for (const c of conversations) {
      const el = document.createElement('div');
      el.className = 'conv' + (c.id === activeId ? ' active' : '');
      el.dataset.id = c.id;
      const meta = relTime(c.updatedAt) + (c.scope === 'board' && c.boardName ? ' · ' + c.boardName : '') + ' · ' + c.messageCount + ' msg';
      el.innerHTML =
        '<span class="conv-title">' + escapeText(c.title) + '</span>' +
        '<span class="conv-meta">' + escapeText(meta) + '</span>' +
        '<button class="conv-del" title="Excluir" data-del="' + c.id + '">✕</button>';
      convListEl.appendChild(el);
    }
  }

  // ── Send ───────────────────────────────────────────────────────────────────────

  function send() {
    const text = inputEl.value.trim();
    if (!text || streaming) return;
    inputEl.value = '';
    autoResize();
    vscode.postMessage({ command: 'send', text });
  }

  function autoResize() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 180) + 'px';
  }

  // ── Events ───────────────────────────────────────────────────────────────────

  btnSend.addEventListener('click', send);
  inputEl.addEventListener('input', autoResize);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });

  btnNew.addEventListener('click', () => vscode.postMessage({ command: 'newChat' }));
  btnToggle.addEventListener('click', () => app.classList.toggle('sidebar-collapsed'));

  scopeBtns.forEach((b) => b.addEventListener('click', () => {
    scope = b.dataset.scope;
    applyHeader();
    vscode.postMessage({ command: 'setScope', scope });
  }));

  boardPill.addEventListener('click', () => vscode.postMessage({ command: 'pickBoard' }));

  // Delegated clicks: suggestions, copy buttons, conversation select/delete
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t.classList && t.classList.contains('suggestion')) {
      inputEl.value = t.textContent;
      autoResize();
      send();
      return;
    }
    if (t.classList && t.classList.contains('copy-btn')) {
      const block = t.closest('.code-block');
      const code = block && block.querySelector('code');
      if (code) {
        navigator.clipboard.writeText(code.textContent).then(() => {
          t.textContent = 'Copiado!';
          t.classList.add('copied');
          setTimeout(() => { t.textContent = 'Copiar'; t.classList.remove('copied'); }, 1500);
        });
      }
      return;
    }
    const del = t.closest('.conv-del');
    if (del) {
      e.stopPropagation();
      vscode.postMessage({ command: 'deleteConversation', id: del.dataset.del });
      return;
    }
    const conv = t.closest('.conv');
    if (conv) {
      vscode.postMessage({ command: 'selectConversation', id: conv.dataset.id });
    }
  });

  // ── Messages from extension ────────────────────────────────────────────────────

  window.addEventListener('message', (event) => {
    const msg = event.data;
    switch (msg.command) {
      case 'loadConversation': {
        const conv = msg.conversation;
        scope = conv.scope || 'personal';
        boardId = conv.boardId || null;
        boardName = conv.boardName || null;
        chatTitleEl.textContent = conv.title || 'Nova conversa';
        applyHeader();
        setStreaming(false);
        if (!conv.messages || !conv.messages.length) {
          showEmptyState();
        } else {
          clearMessages();
          for (const m of conv.messages) {
            if (m.role === 'user') {
              makeRow('user', '<p>' + escapeText(m.content).replace(/\n/g, '<br>') + '</p>');
            } else {
              const r = makeRow('assistant', renderMarkdown(m.content));
              if (m.actions) appendActionsBadge(m.actions);
              void r;
            }
          }
          scrollToBottom();
        }
        break;
      }
      case 'setHeader':
        scope = msg.scope || 'personal';
        boardId = msg.boardId || null;
        boardName = msg.boardName || null;
        applyHeader();
        break;
      case 'setUser':
        userAvatarUrl = msg.avatarUrl || null;
        userInitials = msg.initials || '';
        // Re-apply to any already-rendered user avatars
        document.querySelectorAll('.avatar.user').forEach(function (el) { applyAvatar(el, 'user'); });
        break;
      case 'history':
        renderHistory(msg.conversations || [], msg.activeId);
        break;
      case 'appendUser':
        chatTitleEl.textContent = (msg.message && msg.message.content) ? truncate(msg.message.content) : chatTitleEl.textContent;
        addUserMessage(msg.message.content);
        break;
      case 'streamStart':
        setStreaming(true);
        startAssistant();
        break;
      case 'streamChunk':
        buffer += msg.text;
        if (!rafPending) {
          rafPending = true;
          requestAnimationFrame(() => { rafPending = false; renderAssistantBuffer(); });
        }
        break;
      case 'streamEnd':
        setStreaming(false);
        finishAssistant(msg.actions);
        break;
      case 'streamError':
        setStreaming(false);
        addError(msg.text);
        break;
    }
  });

  function truncate(s) {
    const c = String(s).trim().replace(/\s+/g, ' ');
    return c.length <= 48 ? c : c.slice(0, 48) + '…';
  }

  // Signal readiness
  vscode.postMessage({ command: 'ready' });
})();
