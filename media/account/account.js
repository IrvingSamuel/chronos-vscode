/* global acquireVsCodeApi */
(function () {
  'use strict';

  const vscode = acquireVsCodeApi();
  const root = document.getElementById('root');

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmt(n) {
    if (typeof n !== 'number') return '0';
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(n);
  }

  function renderSignedOut() {
    const logo = window.__chronosLogo ? '<img src="' + window.__chronosLogo + '" alt="Chronos"/>' : '';
    root.innerHTML =
      '<div class="signin">' +
        logo +
        '<div class="title">Conecte-se ao Chronos</div>' +
        '<div class="sub">Entre para usar a Chronos AI e gerenciar suas tarefas na IDE.</div>' +
        '<button class="primary" id="btn-login" style="margin-top:.4rem">Fazer login</button>' +
      '</div>';
    document.getElementById('btn-login').addEventListener('click', function () {
      vscode.postMessage({ command: 'login' });
    });
  }

  function renderProfile(p, initials) {
    let avatar;
    if (p && p.profile_photo_url) {
      avatar = '<img src="' + esc(p.profile_photo_url) + '" alt="' + esc(p.name) + '"/>';
    } else {
      avatar = esc(initials || '?');
    }

    const planName = p && p.plan ? (p.plan.name || p.plan.slug || '') : '';
    const isPro = p && p.plan && p.plan.is_pro;

    // AI token usage (daily)
    let usageHtml = '';
    const q = p && p.ai_quota;
    if (q) {
      const limit = q.tokens_limit || q.limit || 0;
      const used = q.tokens_used || q.used || 0;
      const remaining = q.tokens_remaining != null ? q.tokens_remaining : (q.remaining != null ? q.remaining : Math.max(0, limit - used));
      if (limit > 0) {
        const pct = Math.min(100, Math.round((used / limit) * 100));
        const warn = pct >= 80 ? ' warn' : '';
        usageHtml =
          '<div class="usage">' +
            '<div class="label"><span>Tokens de IA (hoje)</span><span>' + fmt(used) + ' / ' + fmt(limit) + '</span></div>' +
            '<div class="bar"><div class="fill' + warn + '" style="width:' + pct + '%"></div></div>' +
            '<div class="hint">' + fmt(remaining) + ' tokens restantes</div>' +
          '</div>';
      } else {
        usageHtml = '<div class="usage"><div class="label"><span>Tokens de IA</span><span>Ilimitado</span></div></div>';
      }
    }

    root.innerHTML =
      '<div class="profile">' +
        '<div class="avatar">' + avatar + '</div>' +
        '<div class="who">' +
          '<div class="name">' + esc(p ? p.name : 'Conectado') + '</div>' +
          (p && p.email ? '<div class="email">' + esc(p.email) + '</div>' : '') +
          (planName ? '<span class="plan' + (isPro ? ' pro' : '') + '">' + esc(planName) + '</span>' : '') +
        '</div>' +
      '</div>' +
      usageHtml +
      '<div class="actions">' +
        '<button class="primary" id="btn-chat">💬 Abrir Chronos AI</button>' +
        '<div class="row">' +
          '<button class="ghost" id="btn-board">Trocar board</button>' +
          '<button class="ghost" id="btn-refresh">Atualizar</button>' +
        '</div>' +
        '<button class="danger" id="btn-logout">Sair da conta</button>' +
      '</div>';

    document.getElementById('btn-chat').addEventListener('click', function () { vscode.postMessage({ command: 'openChat' }); });
    document.getElementById('btn-board').addEventListener('click', function () { vscode.postMessage({ command: 'switchBoard' }); });
    document.getElementById('btn-refresh').addEventListener('click', function () { vscode.postMessage({ command: 'refresh' }); });
    document.getElementById('btn-logout').addEventListener('click', function () { vscode.postMessage({ command: 'logout' }); });
  }

  window.addEventListener('message', function (event) {
    const msg = event.data;
    switch (msg.command) {
      case 'loading':
        root.innerHTML = '<div class="loading">Carregando…</div>';
        break;
      case 'state':
        if (!msg.authenticated) renderSignedOut();
        else renderProfile(msg.profile, msg.initials);
        break;
    }
  });

  vscode.postMessage({ command: 'ready' });
})();
