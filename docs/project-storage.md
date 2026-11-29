# Projetos, recuperação e Cloud

O painel Projeto e os atalhos dos menus abrem o mesmo gestor. As vistas
disponíveis são Este dispositivo, Cloud, Biblioteca pública, As minhas
publicações e Reciclagem. Selecionar um item permite inspecioná-lo. Só uma
ação explícita troca o projeto ativo ou altera o conteúdo.

## Onde vive cada operação

| Código | Responsabilidade |
| --- | --- |
| `19-project-workspace.js` | Modelo do projeto, caminhos, instantâneos e reconciliação dos ficheiros do projeto com os separadores da sessão. |
| `19-project-files.js` | Regras de cópia, mudança de nome, movimentação e eliminação de ficheiros e pastas. O runtime confirma as ações e guarda as alterações antes de atualizar o editor. |
| `19-project-storage.js` | Leitura e gravação do projeto ativo e do catálogo em localStorage. Concilia as alterações pendentes com a versão gravada noutro separador, repõe os valores anteriores se falhar a gravação conjunta e encaminha as gravações confirmadas para o espelho. |
| `19-workspace-session.js` | Gravação automática dos separadores e da disposição das janelas. Recuperação de sessões antigas e instantâneo próprio por separador antes de uma atualização. |
| `19-cloud-projects.js` | Formato dos documentos Cloud, versões remotas conhecidas e comparação de ficheiros e pastas. |
| `19-cloud-client.js` | Seleção do servidor, pedidos HTTP autenticados, verificação de sessão e leitura de projetos. |
| `19-cloud-project-sync.js` | Compara projetos locais e remotos, aplica a escolha em caso de conflito e confirma gravações e mudanças de nome com a versão lida do BackMars. |
| `20-app-runtime.js` | Liga o modelo ao editor e ao gestor e aplica os resultados das operações locais e do BackMars à interface. |
| `20-project-bootstrap.js` | Escolha do catálogo e do projeto ativo a recuperar no arranque. |
| `20-project-repository.js` | Espelho de recuperação e registos de sessões no IndexedDB. |
| `21-project-manager.js` e `11-ui-file-manager.js` | Navegação, seleção, pesquisa, inspeção e menu de ações. |
| `19-public-library.js` | Rotas públicas, revisões e índices de exemplos. |
| `19-public-projects.js` | Formato dos projetos públicos, validação de ligações e pedidos de publicação e revisão. |

O catálogo confirmado em localStorage é a referência para o runtime e para o
gestor. Uma lista vazia confirmada tem precedência sobre espelhos e sessões
antigas. As escritas para o espelho são serializadas, leem o último catálogo
confirmado e aguardam a conclusão da transação IndexedDB.
Um catálogo da Reciclagem em falta ou ilegível não equivale a uma lista
vazia: o espelho conserva as entradas disponíveis para recuperação.

Antes de guardar, cada separador verifica se o catálogo mudou desde a sua
última gravação. Aplica as suas alterações ao catálogo mais recente e conserva
os projetos acrescentados ou removidos entretanto. Se o projeto que está a
ser editado tiver sido alterado ou eliminado noutro separador, a gravação é
recusada e o editor mantém o texto para poder ser descarregado.
Ao recarregar, um rascunho só substitui o texto do ficheiro quando pertence
ao mesmo projeto e à mesma revisão do ficheiro. Se a revisão tiver mudado,
o catálogo conserva o conteúdo confirmado e o rascunho abre num separador
independente.

## Regras a preservar

- Os ficheiros do projeto existem independentemente dos separadores. Fechar
  um separador termina a edição nessa vista. Ao confirmar o descarte,
  o ficheiro conserva o último texto guardado. Fechar ou selecionar um projeto
  tem efeitos distintos de o remover.
- Guardar localmente, descarregar, sincronizar e publicar são comandos
  distintos. Uma falha de quota ou persistência mantém o trabalho acessível.
  Ao eliminar um projeto local, confirmar primeiro a escrita na reciclagem.
- Escolher um caminho normalizado e um ID livre ao importar ou restaurar.
  Conservar as fontes e o conteúdo dos separadores recuperados. Aplicar os
  limites de tamanho e validar a estrutura antes de gravar.
  As preferências do projeto não incluem o endereço do BackMars: este é
  escolhido na configuração da instância ou nas preferências do utilizador.
- A ligação a uma cópia privada depende da identidade remota. Os pedidos
  de escrita usam o token de concorrência fornecido pelo BackMars. Em
  caso de conflito, preservar as duas versões até o utilizador escolher.
  Se houver edições durante a comparação, voltar a mostrar a versão atual.
  «Manter ambas» cria uma cópia com identidade própria e só substitui o
  original depois do envio, se ainda corresponder à versão revista.
  A remoção local preserva as entidades Cloud e as publicações.
- Carregar o conteúdo remoto quando se inspeciona, abre ou copia um
  projeto. Distinguir falta de ligação, sessão expirada, erro de resposta e
  uma lista vazia válida. Descartar respostas que pertencem a outra pesquisa
  ou sessão. Abrir pela vista Cloud preserva qualquer projeto local com o
  mesmo nome; substituir é uma ação distinta de sincronização, que verifica
  alterações feitas no editor enquanto se aguardava o pedido ou a confirmação.
- Uma transição de autenticação invalida as verificações de sessão pendentes,
  mesmo no mesmo BackMars. Uma resposta antiga de `/me` não pode reabrir
  localmente uma sessão já terminada. A resposta ao logout só altera o
  estado da sessão que iniciou o pedido.
- Uma publicação é um instantâneo independente. Abrir e exportar uma
  revisão fixa usa a mesma origem, incluindo quando a publicação está
  arquivada. Uma cópia para edição recebe uma identidade local própria.
  Publicar e gerir publicações próprias exige o BackMars configurado para os
  links públicos desta instalação. Antes de alterar uma publicação, o
  runtime confirma que a sessão ainda corresponde à conta que iniciou a ação.
  Os endereços públicos estão descritos no [guia de ligações](stable-links.md).

## Verificar alterações

- [Ciclo de vida dos projetos](../tests/project-lifecycle.test.mjs) cobre
  persistência, falhas, eliminação, restauro, importação e revisões arquivadas.
- [Gestor no navegador](../tests/browser/project-manager.test.mjs) cobre
  gravações em separadores diferentes e respostas recebidas após terminar
  sessão.
- [Recuperação no arranque](../tests/startup-recovery.test.mjs) cobre
  sessões anteriores, catálogos vazios e separadores avulsos.
- [Sincronização Cloud](../tests/cloud-sync-contract-regression.test.mjs),
  [estados do gestor](../tests/file-manager-status-regression.test.mjs) e
  [ligações públicas](../tests/public-links.test.mjs) cobrem os contratos
  com a interface e o BackMars.

A migração integral do armazenamento principal para IndexedDB, a normalização
transacional de ficheiros e pastas e a fila persistente de sincronização
constam da proposta original. A especificação de outubro de 2026, incluindo
as propostas ainda em aberto e a matriz de aceitação original, está no Git
em `v0.7.5:docs/project-manager/`.
