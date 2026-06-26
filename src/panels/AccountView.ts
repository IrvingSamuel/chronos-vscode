import * as vscode from 'vscode';
import { AuthManager } from '../api/auth';
import { getProfile, initialsFromName, Profile } from '../api/client';

export class AccountView implements vscode.WebviewViewProvider {
  public static readonly viewId = 'chronos.account';

  private view?: vscode.WebviewView;

  constructor(private readonly extensionUri: vscode.Uri) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')],
    };
    view.webview.html = this.html(view.webview);

    view.webview.onDidReceiveMessage(async (msg) => {
      switch (msg?.command) {
        case 'ready':
        case 'refresh':
          await this.postState();
          break;
        case 'login':
          await vscode.commands.executeCommand('chronos.login');
          break;
        case 'logout':
          await vscode.commands.executeCommand('chronos.logout');
          break;
        case 'openChat':
          await vscode.commands.executeCommand('chronos.openChat');
          break;
        case 'switchBoard':
          await vscode.commands.executeCommand('chronos.switchBoard');
          break;
      }
    });
  }

  /** Re-fetch auth/profile and update the view. Called after login/logout. */
  async refresh(): Promise<void> {
    await this.postState();
  }

  private async postState(): Promise<void> {
    if (!this.view) return;
    const token = await AuthManager.get().getToken();
    if (!token) {
      this.post({ command: 'state', authenticated: false });
      return;
    }
    this.post({ command: 'loading' });
    let profile: Profile | null = null;
    try {
      profile = await getProfile();
    } catch {
      /* keep authenticated but without profile details */
    }
    this.post({
      command: 'state',
      authenticated: true,
      profile,
      initials: profile ? initialsFromName(profile.name ?? '') : '',
    });
  }

  private post(message: unknown): void {
    void this.view?.webview.postMessage(message);
  }

  private html(webview: vscode.Webview): string {
    const css = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'account', 'account.css'));
    const js = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'account', 'account.js'));
    const logo = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'chat', 'logo.png'));
    const nonce = makeNonce();

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"/>
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; img-src ${webview.cspSource} https: data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<link href="${css}" rel="stylesheet"/>
<title>Conta Chronos</title>
</head>
<body>
<div id="root"><div class="loading">Carregando…</div></div>
<script nonce="${nonce}">window.__chronosLogo = "${logo}";</script>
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
