# Auditoria da v0.8.0

## Primeira ronda

A auditoria partiu dos 2 056 ficheiros versionados em `f06c26f`. Essa revisão
já incluía duas alterações posteriores à etiqueta `v0.7.5`, entre elas o
arranque por etapas com Brotli. Para medir o efeito da reestruturação, foram
gerados os dois pacotes na mesma máquina, com Node.js 24.18 e as definições
de compressão de origem.

| Medida | Antes | v0.8.0 | Redução |
| --- | ---: | ---: | ---: |
| ZIP de distribuição | 26 564 203 bytes | 12 135 480 bytes | 54,3% |
| Distribuição descompactada | 53 568 573 bytes | 25 259 209 bytes | 52,8% |
| Ficheiros na distribuição | 2 010 | 1 953 | 57 |
| Tabelas de pseudoinstruções e chamadas de sistema | 318 319 bytes | 97 396 bytes | 69,4% |
| Catálogo inglês no código-fonte | 165 826 bytes | 88 347 bytes | 46,7% |
| 37 capturas do Manual | 3 617 597 bytes | 2 479 874 bytes | 31,5% |

O ZIP anterior guardado em `dist`, da build `202611.18.0228` da v0.7.5,
ocupava 10 186 792 bytes e antecede o arranque por etapas. A v0.8.0 ocupa
mais 1 948 688 bytes do que esse arquivo e inclui 31 recursos de arranque com
representações Brotli e gzip para alojamento estático. As percentagens da
tabela medem a reestruturação a partir da revisão que já tinha esse mecanismo.

## O que saiu

- **19 cópias do código da interface.** Cada idioma tinha um pacote com o
  mesmo editor e duas representações comprimidas. O motor passa a incluir a
  tradução inglesa de recurso. Nos outros idiomas, o navegador pede o
  catálogo e a interface em paralelo, pela ordem de execução correta. Isso
  acrescenta um pedido nesses idiomas e permite que todos partilhem o editor.
- **Caminhos de execução substituídos.** O painel de preferências e o gestor
  de projetos já tinham substituído seis diálogos de texto e o antigo seletor
  Cloud. Saíram também dois cálculos de disposição móvel sem chamadas e
  auxiliares sem leitores. A gravação e o restauro de janelas partilham o
  código comum, mantendo os filtros próprios de cada operação.
- **Dados representados duas vezes.** As 388 pseudoinstruções guardavam cada
  modelo de expansão como texto e como lista de símbolos. A nova tabela
  deriva os símbolos do texto. Os 39 registos de chamadas de sistema e as
  2 188 mensagens inglesas também passaram a ser descritos uma única vez.
  Os objetos produzidos pelas três tabelas foram comparados com os anteriores,
  incluindo a ordem das entradas e os metadados.
- **Manutenção repetida.** Os testes e a medição de cobertura passam a
  descobrir os mesmos 45 ficheiros de testes. As verificações de tradução
  partilham o inventário de scripts da aplicação. Os testes do Pipeline Lab
  usam a mesma rotina de preparação e o benchmark reutiliza o carregador
  de Mini-C dos testes.
- **Relatório de trabalho datado.** A revisão de projetos e persistência das
  versões 0.6.5–0.6.6 está disponível em
  `git show v0.7.5:docs/TODO_0.7.0.txt`. Continuam em aberto a migração
  integral do armazenamento para IndexedDB e a divisão dos maiores módulos
  de execução e interface. Ambas exigem verificações próprias de compatibilidade.

## Duplicados com consumidores

| Recurso | Motivo para o conservar |
| --- | --- |
| 21 caminhos para o mesmo PDF de referência MIPS | O ficheiro principal e os endereços por idioma abrem diretamente num alojamento estático. |
| Dados, licença, ícone e capturas repetidas no Manual | O Manual tem distribuição própria e dados de referência fixados por hash. As imagens foram recomprimidas e comparadas píxel a píxel, conservando também os metadados PNG. |
| Exemplos, bibliotecas e ferramentas carregados por nome | Os manifestos selecionam 59 exemplos, 18 bibliotecas e 21 ferramentas. Os caminhos dependem do idioma e algumas ferramentas só carregam os seus módulos quando são abertas. |
| Patches de migração do coletor e do BackMars | O guia de métricas ainda os referencia para instalações existentes. O código do coletor tem um ciclo de distribuição próprio. |

## Verificação

Duas compilações independentes produziram o mesmo ZIP. A comparação com MARS
4.5 reproduziu os oito programas idênticos e os três com diferenças de
expansão já documentadas. Os 604 testes da aplicação e os 15 testes do
Manual passaram. O pacote arrancou no Chrome nos 20 idiomas, com o catálogo e
a direção de escrita esperados. Um programa MIPS imprimiu `42` em inglês,
português e árabe. O programa Mini-C compilado a pedido também imprimiu
`42`. O ensaio incluiu a vista móvel árabe e o arranque em inglês quando
o catálogo português falha. Os detalhes do ambiente estão na
[matriz de portabilidade](portability.md).

## Segunda ronda

A build `202611.20.1040` mantém a versão 0.8.0. A comparação usa o ZIP
da primeira ronda, com a mesma configuração de compressão.

| Medida | Primeira ronda | Segunda ronda | Redução |
| --- | ---: | ---: | ---: |
| ZIP de distribuição | 12 135 480 bytes | 12 057 556 bytes | 77 924 bytes |
| Distribuição descompactada | 25 259 209 bytes | 24 873 122 bytes | 386 087 bytes |
| Manifesto e catálogos de comentários dos exemplos | 1 360 086 bytes | 1 022 816 bytes | 337 270 bytes |
| Manifesto de exemplos carregado no arranque | 44 088 bytes | 17 533 bytes | 60,2% |

- **Exemplos.** Os idiomas que se aplicam a todos os exemplos são definidos
  uma vez. Os catálogos de comentários partilham um índice, carregado quando
  se abre um exemplo partilhado. Saíram 95 traduções de cinco comentários
  que já não existem nas fontes. As 266 combinações de programa partilhado
  e idioma produziram código idêntico ao anterior. Os 1 254 ficheiros
  Assembly, C e cabeçalhos conservam os seus endereços.
- **Simulador, compilador e ferramentas.** A análise de instruções, a
  geração de código para acessos a arrays, estruturas e ponteiros e a
  contagem de instruções reutilizam os mesmos caminhos. Saíram 456 linhas
  neste conjunto. As ferramentas usam a tradução fornecida pelo gestor.
  A atualização da interface deixou de consultar duas janelas legadas
  que já não existiam.
- **Validação e empacotamento.** Foram consolidadas as rotinas de preparação
  das sessões MARS-OS, dos testes e dos benchmarks. A validação executa o
  inventário partilhado de testes diretamente em Node. O trabalho nos
  scripts de desenvolvimento e nos testes retirou 268 linhas. O
  empacotador usa um único conjunto de bytes para gerar os recursos, o
  identificador, o manifesto de integridade e a cópia de distribuição.
- **Árvore de trabalho.** Saíram oito ficheiros obsoletos e 15 pastas vazias.
  As seis peças do plano inicial do gestor deram lugar ao
  [guia de armazenamento e recuperação](project-storage.md), com o plano
  original preservado no histórico. O relatório datado de C0 foi absorvido
  pelo guia Mini-C. A folha de estilos da antiga secção de descoberta
  saiu juntamente com as pastas vazias dessa secção.

Passaram os 605 testes da aplicação, incluindo a comparação com MARS 4.5,
e os 15 testes do Manual. O pacote foi gerado duas vezes com o mesmo
SHA-256 e verificado ficheiro a ficheiro. No Chrome arrancaram os 20
idiomas e abriram as 21 ferramentas.
O contador e as estatísticas de instruções foram verificados durante
execução e retrocesso, além da atualização dos rótulos numa mudança de
idioma. A ligação permanente do Piano MIPS abriu o código com os comentários
em português. Foram também repetidos os ensaios de Assembly, Mini-C e
recuperação do catálogo em inglês. Usou-se um BackMars local simulado
para a sessão anónima.
