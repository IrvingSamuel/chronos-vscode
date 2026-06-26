import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as http from 'http';
import * as crypto from 'crypto';

const SECRET_KEY = 'chronos.token';

interface CliConfig {
  token?: string;
  url?: string;
}

function cliConfigPath(): string {
  const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdg, 'chronos', 'config.json');
}

function readCliToken(): { token: string; url: string } | null {
  try {
    const raw = fs.readFileSync(cliConfigPath(), 'utf-8');
    const cfg: CliConfig = JSON.parse(raw);
    if (cfg.token) {
      return {
        token: cfg.token,
        url: cfg.url || 'https://chronos.com.pt',
      };
    }
  } catch {
    // file absent or malformed
  }
  return null;
}

export class AuthManager {
  private static instance: AuthManager;
  private secrets: vscode.SecretStorage;
  private _token: string | undefined;
  private _baseUrl: string;

  private constructor(secrets: vscode.SecretStorage) {
    this.secrets = secrets;
    this._baseUrl = vscode.workspace.getConfiguration('chronos').get('baseUrl', 'https://chronos.com.pt');
  }

  static init(secrets: vscode.SecretStorage): AuthManager {
    AuthManager.instance = new AuthManager(secrets);
    return AuthManager.instance;
  }

  static get(): AuthManager {
    return AuthManager.instance;
  }

  get baseUrl(): string {
    return this._baseUrl;
  }

  async getToken(): Promise<string | undefined> {
    if (this._token) return this._token;

    // 1) Try CLI config file (shared with chronos CLI binary)
    const cli = readCliToken();
    if (cli) {
      this._token = cli.token;
      this._baseUrl = cli.url;
      return this._token;
    }

    // 2) Fallback to VS Code SecretStorage
    const stored = await this.secrets.get(SECRET_KEY);
    if (stored) {
      this._token = stored;
      return this._token;
    }

    return undefined;
  }

  async login(): Promise<boolean> {
    const state = crypto.randomBytes(16).toString('hex');
    const port = await this.getFreePort();

    return new Promise((resolve) => {
      const server = http.createServer(async (req, res) => {
        const url = new URL(req.url || '/', `http://localhost:${port}`);
        if (url.pathname !== '/callback') {
          res.end();
          return;
        }

        const token = url.searchParams.get('token');
        const returnedState = url.searchParams.get('state');

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<html><body style="font-family:sans-serif;padding:2rem">
          <h2>✓ Chronos IDE Utility conectado com sucesso!</h2>
          <p>Pode fechar esta aba e voltar ao VS Code.</p>
          </body></html>`);

        server.close();

        if (!token || returnedState !== state) {
          vscode.window.showErrorMessage('Chronos: Falha na autenticação. Token ou state inválido.');
          resolve(false);
          return;
        }

        this._token = token;
        await this.secrets.store(SECRET_KEY, token);

        // Persist to CLI config file so CLI and extension share the token
        this.saveToCliConfig(token);

        vscode.window.showInformationMessage('Chronos: Login realizado com sucesso!');
        resolve(true);
      });

      server.listen(port, () => {
        const authUrl = `${this._baseUrl}/cli/authorize?state=${state}&port=${port}`;
        vscode.env.openExternal(vscode.Uri.parse(authUrl));
      });

      // Timeout after 5 minutes
      setTimeout(() => {
        server.close();
        resolve(false);
      }, 5 * 60 * 1000);
    });
  }

  async logout(): Promise<void> {
    this._token = undefined;
    await this.secrets.delete(SECRET_KEY);
    // Clear CLI config token
    try {
      const p = cliConfigPath();
      if (fs.existsSync(p)) {
        const cfg: CliConfig = JSON.parse(fs.readFileSync(p, 'utf-8'));
        delete cfg.token;
        fs.writeFileSync(p, JSON.stringify(cfg, null, 2), { mode: 0o600 });
      }
    } catch {
      // best-effort
    }
    vscode.window.showInformationMessage('Chronos: Sessão encerrada.');
  }

  isAuthenticated(): boolean {
    return !!this._token;
  }

  private saveToCliConfig(token: string): void {
    try {
      const p = cliConfigPath();
      fs.mkdirSync(path.dirname(p), { recursive: true });
      let cfg: CliConfig = {};
      if (fs.existsSync(p)) {
        cfg = JSON.parse(fs.readFileSync(p, 'utf-8'));
      }
      cfg.token = token;
      if (!cfg.url) cfg.url = this._baseUrl;
      fs.writeFileSync(p, JSON.stringify(cfg, null, 2), { mode: 0o600 });
    } catch {
      // best-effort
    }
  }

  private getFreePort(): Promise<number> {
    return new Promise((resolve, reject) => {
      const srv = http.createServer();
      srv.listen(0, () => {
        const addr = srv.address() as { port: number };
        srv.close(() => resolve(addr.port));
      });
      srv.on('error', reject);
    });
  }
}
