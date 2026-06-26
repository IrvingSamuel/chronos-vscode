import * as vscode from 'vscode';
import { streamAiChat, AiChunk, listBoards, getProfile, initialsFromName, Profile } from '../api/client';
import { ConversationStore, Conversation, ChatMessage } from '../store/ConversationStore';

export class ChatPanel {
  public static current: ChatPanel | undefined;
  private static readonly viewType = 'chronos.chat';

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private readonly store: ConversationStore;
  private disposables: vscode.Disposable[] = [];

  private conversation: Conversation;
  private streaming = false;
  private static profilePromise: Promise<Profile | null> | undefined;

  static createOrShow(extensionUri: vscode.Uri, store: ConversationStore, conversationId?: string): ChatPanel {
    const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One;

    if (ChatPanel.current) {
      ChatPanel.current.panel.reveal(column);
      if (conversationId) {
        ChatPanel.current.loadConversation(conversationId);
      }
      return ChatPanel.current;
    }

    const panel = vscode.window.createWebviewPanel(
      ChatPanel.viewType,
      'Chronos AI',
      column,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
      }
    );

    ChatPanel.current = new ChatPanel(panel, extensionUri, store, conversationId);
    return ChatPanel.current;
  }

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    store: ConversationStore,
    conversationId?: string
  ) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.store = store;

    this.panel.iconPath = vscode.Uri.joinPath(extensionUri, 'media', 'icon.png');

    const existing = conversationId ? store.get(conversationId) : store.mostRecent();
    this.conversation = existing ?? this.freshConversation();

    this.panel.webview.html = this.html();

    this.panel.webview.onDidReceiveMessage((msg) => this.onMessage(msg), null, this.disposables);
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    // Refresh header when conversations change elsewhere
    this.store.onDidChange(() => this.postHistory(), null, this.disposables);
  }

  loadConversation(id: string): void {
    const conv = this.store.get(id);
    if (!conv) return;
    this.conversation = conv;
    this.postConversation();
  }

  newConversation(scopeHint?: { scope: 'personal' | 'board'; boardId?: string; boardName?: string }): void {
    this.conversation = this.freshConversation(scopeHint);
    this.postConversation();
    this.panel.reveal();
  }

  // ── Webview messaging ───────────────────────────────────────────────────────

  private async onMessage(msg: any): Promise<void> {
    switch (msg?.command) {
      case 'ready':
        this.postConversation();
        this.postHistory();
        void this.postUser();
        break;
      case 'send':
        await this.handleSend(String(msg.text ?? ''));
        break;
      case 'newChat':
        this.newConversation({
          scope: this.conversation.scope,
          boardId: this.conversation.boardId,
          boardName: this.conversation.boardName,
        });
        break;
      case 'selectConversation':
        this.loadConversation(String(msg.id));
        break;
      case 'deleteConversation':
        await this.store.delete(String(msg.id));
        if (this.conversation.id === msg.id) {
          this.conversation = this.store.mostRecent() ?? this.freshConversation();
          this.postConversation();
        }
        break;
      case 'setScope':
        this.conversation.scope = msg.scope === 'board' ? 'board' : 'personal';
        if (this.conversation.scope === 'board' && !this.conversation.boardId) {
          await this.pickBoard();
        }
        break;
      case 'pickBoard':
        await this.pickBoard();
        break;
    }
  }

  private async handleSend(text: string): Promise<void> {
    if (!text.trim() || this.streaming) return;

    if (this.conversation.scope === 'board' && !this.conversation.boardId) {
      const picked = await this.pickBoard();
      if (!picked) {
        this.post({ command: 'streamError', text: 'Selecione um board antes de conversar no escopo de board.' });
        return;
      }
    }

    // Title from first message
    const isFirst = this.conversation.messages.length === 0;
    if (isFirst) {
      this.conversation.title = ConversationStore.deriveTitle(text);
    }

    const userMsg: ChatMessage = { role: 'user', content: text, ts: Date.now() };
    this.conversation.messages.push(userMsg);
    await this.store.save(this.conversation);

    this.post({ command: 'appendUser', message: userMsg });
    this.post({ command: 'streamStart' });
    this.streaming = true;

    let acc = '';
    try {
      await streamAiChat({
        scope: this.conversation.scope,
        message: text,
        conversation_id: this.conversation.serverId,
        board_id: this.conversation.scope === 'board' ? this.conversation.boardId : undefined,
        onChunk: (chunk) => {
          acc += chunk;
          this.post({ command: 'streamChunk', text: chunk });
        },
        onDone: (data: AiChunk) => {
          if (data.conversation_id) this.conversation.serverId = data.conversation_id;
          const assistantMsg: ChatMessage = {
            role: 'assistant',
            content: acc,
            actions: data.actions,
            ts: Date.now(),
          };
          this.conversation.messages.push(assistantMsg);
          void this.store.save(this.conversation);
          this.post({ command: 'streamEnd', actions: data.actions ?? {} });
        },
        onError: (err) => {
          this.post({ command: 'streamError', text: err });
        },
      });
    } catch (err: unknown) {
      const m = err instanceof Error ? err.message : String(err);
      this.post({
        command: 'streamError',
        text: m === 'not_authenticated' ? 'Você precisa fazer login (Chronos: Login).' : m,
      });
    } finally {
      this.streaming = false;
    }
  }

  private async pickBoard(): Promise<boolean> {
    let boards;
    try {
      boards = await listBoards();
    } catch {
      return false;
    }
    if (!boards.length) {
      vscode.window.showInformationMessage('Chronos: Nenhum board disponível.');
      return false;
    }
    const pick = await vscode.window.showQuickPick(
      boards.map((b) => ({ label: b.name, description: `${b.member_count} membro(s)`, detail: b.id })),
      { title: 'Selecionar board para o chat', placeHolder: 'Escolha um board' }
    );
    if (!pick) return false;
    this.conversation.scope = 'board';
    this.conversation.boardId = pick.detail;
    this.conversation.boardName = pick.label;
    await this.store.save(this.conversation);
    this.postHeader();
    return true;
  }

  // ── Posting helpers ─────────────────────────────────────────────────────────

  private postConversation(): void {
    this.post({ command: 'loadConversation', conversation: this.conversation });
    this.postHeader();
  }

  private postHeader(): void {
    this.post({
      command: 'setHeader',
      scope: this.conversation.scope,
      boardId: this.conversation.boardId ?? null,
      boardName: this.conversation.boardName ?? null,
    });
  }

  private postHistory(): void {
    this.post({
      command: 'history',
      conversations: this.store.summaries(),
      activeId: this.conversation.id,
    });
  }

  private async postUser(): Promise<void> {
    if (!ChatPanel.profilePromise) {
      ChatPanel.profilePromise = getProfile().catch(() => null);
    }
    const profile = await ChatPanel.profilePromise;
    if (!profile) return;
    this.post({
      command: 'setUser',
      name: profile.name ?? '',
      initials: initialsFromName(profile.name ?? ''),
      avatarUrl: profile.profile_photo_url ?? null,
    });
  }

  private post(message: any): void {
    void this.panel.webview.postMessage(message);
  }

  private freshConversation(hint?: { scope: 'personal' | 'board'; boardId?: string; boardName?: string }): Conversation {
    const cfg = vscode.workspace.getConfiguration('chronos');
    const boardId = hint?.boardId ?? (cfg.get('activeBoardId', '') || undefined);
    const boardName = hint?.boardName ?? (cfg.get('activeBoardName', '') || undefined);
    return {
      id: cryptoRandomId(),
      title: 'Nova conversa',
      scope: hint?.scope ?? 'personal',
      boardId,
      boardName,
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  private dispose(): void {
    ChatPanel.current = undefined;
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
    this.panel.dispose();
  }

  // ── HTML ────────────────────────────────────────────────────────────────────

  private html(): string {
    const w = this.panel.webview;
    const css = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'chat', 'chat.css'));
    const js = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'chat', 'chat.js'));
    const md = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'chat', 'markdown.js'));
    const logo = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'chat', 'logo.png'));
    const assistantAvatar = w.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'chat', 'avatar-assistant.png'));
    const nonce = makeNonce();

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"/>
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; img-src ${w.cspSource} https: data:; style-src ${w.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<link href="${css}" rel="stylesheet"/>
<title>Chronos AI</title>
</head>
<body>
<div id="app">
  <aside id="sidebar">
    <div class="sidebar-head">
      <button id="btn-new" class="primary"><span class="i">＋</span> Novo chat</button>
    </div>
    <div id="conversations"></div>
  </aside>

  <main id="main">
    <header id="chat-header">
      <button id="btn-toggle-sidebar" class="ghost icon-btn" title="Histórico">☰</button>
      <div class="title-block">
        <span id="chat-title">Nova conversa</span>
      </div>
      <div class="scope-control">
        <button class="scope-btn active" data-scope="personal">Pessoal</button>
        <button class="scope-btn" data-scope="board">Board</button>
        <button id="board-pill" class="board-pill" title="Trocar board" style="display:none"></button>
      </div>
    </header>

    <div id="messages">
      <div id="empty-state">
        <img class="logo" src="${logo}" alt="Chronos"/>
        <h1>Chronos AI</h1>
        <p>Converse para criar, listar e gerenciar suas tarefas — direto na IDE.</p>
        <div class="suggestions">
          <button class="suggestion">Quais são minhas tarefas pendentes?</button>
          <button class="suggestion">Crie uma tarefa para revisar o PR de login</button>
          <button class="suggestion">Resuma o progresso do board</button>
        </div>
      </div>
    </div>

    <footer id="composer">
      <div class="composer-inner">
        <textarea id="input" rows="1" placeholder="Pergunte ao Chronos AI…  (Enter envia, Shift+Enter quebra linha)"></textarea>
        <button id="btn-send" title="Enviar (Enter)">
          <span class="send-icon">➤</span>
        </button>
      </div>
      <div class="composer-hint">Chronos AI pode executar ações nas suas tarefas. Revise antes de confiar.</div>
    </footer>
  </main>
</div>

<script nonce="${nonce}">window.__chronosLogo = "${logo}"; window.__assistantAvatar = "${assistantAvatar}";</script>
<script nonce="${nonce}" src="${md}"></script>
<script nonce="${nonce}" src="${js}"></script>
</body>
</html>`;
  }
}

function makeNonce(): string {
  let s = '';
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

function cryptoRandomId(): string {
  // crypto.randomUUID exists in the extension host (Node 16+)
  try {
    return require('crypto').randomUUID();
  } catch {
    return 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  }
}
