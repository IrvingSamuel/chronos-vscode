# Chronos IDE Utility

Gerencie suas tarefas e boards do [Chronos](https://chronos.com.pt) diretamente na sua IDE — com a **Chronos AI** integrada.

## Recursos

- **💬 Chronos AI em tela cheia** — chat com streaming em tempo real, renderização de Markdown, blocos de código com botão de copiar e histórico de conversas persistente.
- **📋 Visão de tarefas** — suas tarefas pessoais e de boards, agrupadas por status, direto na barra lateral.
- **🗂️ Quadro Kanban** — visualize e mova tarefas entre colunas (Pendente → Em Progresso → Em Revisão → Concluído).
- **🔀 Seleção de board** — alterne entre boards rapidamente; o board ativo aparece na status bar.
- **⚡ Command Palette** — criar tarefa, listar, trocar board, abrir chat e mais.

## Primeiros passos

1. Instale a extensão.
2. Faça login: abra a paleta de comandos (`Ctrl/Cmd+Shift+P`) → **Chronos: Login**.
   - Se você já usa o [Chronos CLI](https://chronos.com.pt), o token é detectado automaticamente.
3. Abra a barra lateral do Chronos (ícone na Activity Bar) e comece a conversar.

## Comandos

| Comando | Descrição |
|---|---|
| `Chronos: Login` | Autentica via navegador |
| `Chronos: Abrir Chronos AI` | Abre o chat em tela cheia |
| `Chronos: Novo Chat` | Inicia uma nova conversa |
| `Chronos: Criar Tarefa` | Cria tarefa pessoal ou de board |
| `Chronos: Selecionar Board` | Define o board ativo |
| `Chronos: Abrir Quadro Kanban` | Abre o quadro do board ativo |

## Autenticação

A extensão reutiliza o token do Chronos CLI (`~/.config/chronos/config.json`) quando disponível, ou armazena com segurança via VS Code Secret Storage.

---

Compatível com VS Code e editores baseados em Open VSX (VSCodium, Cursor, JetBrains Gateway).
