# Changelog

Todas as mudanças notáveis nesta extensão são documentadas aqui.

## [1.2.1]

### Corrigido
- Rolagem do painel de detalhe/edição de tarefa não funcionava quando o conteúdo excedia a altura da janela (o CSS compartilhado do chat fixava `overflow: hidden`).

## [1.2.0]

### Adicionado
- **CRUD interativo de tarefas no painel** — o painel de detalhe agora é editável: alterar título, descrição (tarefas de quadro), status, prioridade e prazo direto na Webview, com persistência imediata.
- **Formulário de criação** de tarefas na Webview (pessoal ou de quadro), reutilizando o mesmo painel.
- **Edição dinâmica de checklist** (tarefas de quadro): adicionar, marcar/desmarcar e remover itens.
- **Seletores de status em tempo real** no painel e ação **"Alterar Status"** direto no item da barra lateral.
- **Sincronização** automática entre a barra lateral, o Quadro Kanban e o painel de detalhe após qualquer alteração.

## [1.1.0]

### Adicionado
- **Painel de Conta** na barra lateral: login/logout com um clique, foto de perfil (ou iniciais), nome, e-mail, plano e **barra de uso diário de tokens de IA**. Atalhos para abrir o chat e trocar de board.

## [1.0.2]

### Corrigido
- Seletor de status no Quadro Kanban com cores corretas (usa as variáveis de tema do VS Code; antes ficava texto branco em fundo branco).

## [1.0.1]

### Corrigido
- Ícone da Activity Bar agora usa a logo oficial em PNG (renderiza corretamente no VS Code e em editores baseados em Open VSX, como o Cursor).

## [1.0.0]
### Adicionado
- **Chronos AI em tela cheia** — chat com streaming em tempo real, renderização de Markdown, blocos de código com botão de copiar e histórico de conversas persistente.
- **Visão de tarefas** — tarefas pessoais e de boards agrupadas por status na barra lateral.
- **Quadro Kanban** — visualize e mova tarefas entre colunas.
- **Seleção de board** — alterne entre boards; o board ativo aparece na status bar.
- **Comandos** na Command Palette: login, criar tarefa, listar, trocar board, abrir chat e quadro.
- Avatar do usuário com foto de perfil (fallback para iniciais) e identidade visual do assistente.
