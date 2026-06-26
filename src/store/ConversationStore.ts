import * as vscode from 'vscode';
import * as crypto from 'crypto';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  actions?: Record<string, number | string[]>;
  ts: number;
}

export interface Conversation {
  id: string;
  serverId?: string;
  title: string;
  scope: 'personal' | 'board';
  boardId?: string;
  boardName?: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface ConversationSummary {
  id: string;
  title: string;
  scope: 'personal' | 'board';
  boardName?: string;
  updatedAt: number;
  messageCount: number;
}

const KEY = 'chronos.conversations';

export class ConversationStore {
  private _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChange = this._onDidChange.event;

  constructor(private readonly memento: vscode.Memento) {}

  list(): Conversation[] {
    const all = this.memento.get<Conversation[]>(KEY, []);
    return [...all].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  summaries(): ConversationSummary[] {
    return this.list().map((c) => ({
      id: c.id,
      title: c.title,
      scope: c.scope,
      boardName: c.boardName,
      updatedAt: c.updatedAt,
      messageCount: c.messages.length,
    }));
  }

  get(id: string): Conversation | undefined {
    return this.list().find((c) => c.id === id);
  }

  mostRecent(): Conversation | undefined {
    return this.list()[0];
  }

  create(init: Partial<Conversation>): Conversation {
    const now = Date.now();
    const conv: Conversation = {
      id: crypto.randomUUID(),
      title: init.title ?? 'Nova conversa',
      scope: init.scope ?? 'personal',
      boardId: init.boardId,
      boardName: init.boardName,
      messages: init.messages ?? [],
      serverId: init.serverId,
      createdAt: now,
      updatedAt: now,
    };
    void this.persist([conv, ...this.rawList()]);
    return conv;
  }

  async save(conv: Conversation): Promise<void> {
    conv.updatedAt = Date.now();
    const all = this.rawList();
    const idx = all.findIndex((c) => c.id === conv.id);
    if (idx >= 0) {
      all[idx] = conv;
    } else {
      all.unshift(conv);
    }
    await this.persist(all);
  }

  async delete(id: string): Promise<void> {
    await this.persist(this.rawList().filter((c) => c.id !== id));
  }

  async clear(): Promise<void> {
    await this.persist([]);
  }

  /** Derive a human title from the first user message. */
  static deriveTitle(text: string): string {
    const clean = text.trim().replace(/\s+/g, ' ');
    if (clean.length <= 48) return clean || 'Nova conversa';
    return clean.slice(0, 48).trimEnd() + '…';
  }

  private rawList(): Conversation[] {
    return this.memento.get<Conversation[]>(KEY, []);
  }

  private async persist(all: Conversation[]): Promise<void> {
    await this.memento.update(KEY, all);
    this._onDidChange.fire();
  }
}
