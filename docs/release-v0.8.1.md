# webMARS 0.8.1 · Atualização de segurança

O webMARS 0.8.1 reforça a proteção das credenciais Cloud, dos projetos guardados no navegador e dos ficheiros que chegam ao servidor de distribuição. O Manual em português passa à versão 0.3.1.

## Comparação com a v0.8.0

A comparação dos testes usa a cópia das fontes da v0.8.0 de 21 de novembro, identificada pela árvore Git local `36be1e019918df75c5e93aafde0797280495a236`. O ZIP 0.8.0 arquivado e essa cópia têm o mesmo carimbo `202611.21.1131`. Ao reconstruir o pacote, as diferenças ficaram limitadas aos fins de linha e aos identificadores e somas de verificação que deles dependem. A contagem dos testes provém das fontes. A última etiqueta pública anterior da aplicação é `v0.7.5`.

Os ficheiros de regressão Node passaram de 46 para 119. Os 73 ficheiros novos executam 114 testes. Nos 46 ficheiros já existentes, 22 foram revistos e a contagem aumentou de 696 para 757 testes, um acréscimo líquido de 61. Os dois ficheiros de cenários Chromium também foram revistos. A cache de arranque passou a ter um ficheiro Python com dez métodos de teste.

| Suíte | Fontes da v0.8.0 | v0.8.1 | Variação líquida |
| --- | ---: | ---: | ---: |
| Regressão Node | 696 | 871 | +175 |
| Cenários Chromium sobre as fontes e o pacote | 46 | 60 | +14 |
| Métodos Python da cache de arranque | 0 | 10 | +10 |

| Área | Comportamento verificado pelos testes |
| --- | --- |
| Credenciais e sessão Cloud | As credenciais, o cabeçalho de autorização e o contexto ficam limitados à origem configurada. Uma resposta tardia de logout preserva a sessão que a substituiu. O arquivo de uma publicação volta a verificar a conta selecionada. |
| Importação e recuperação | A abertura e a publicação aplicam limites de quantidade, tamanho em bytes e caminhos dos ficheiros. O arranque recupera um catálogo local danificado a partir de IndexedDB e respeita uma reposição intencional. As edições em conflito entre separadores podem ser recuperadas. |
| Editor em árabe | A interface mantém a direção da direita para a esquerda e o código Assembly conserva a ordem de leitura da esquerda para a direita. Um clique sobre uma diretiva posiciona o cursor na coluna apresentada. |
| Carregamento de recursos e métricas | Leituras HTTP interrompem-se quando excedem o limite de bytes ou de tempo. Uma consulta de referência do editor pode ser repetida depois de expirar. As confirmações de métricas distinguem os relatórios aceites e rejeitados. |
| Distribuição e servidor estático | A instalação verifica o manifesto e o inventário completo de ficheiros antes de ativar a release. O servidor respeita as preferências de compressão do cliente e fecha o ficheiro quando uma transferência é interrompida. |
| Ferramentas de manutenção | A limpeza e a geração de relatórios, traduções e metadados verificam os caminhos antes da escrita. O changelog de vários idiomas recupera de uma falha de escrita e preserva edições concorrentes. |
| Simulador, compilador e periféricos | Os testes abrangem literais do assembler, o uso de registos COP1 em precisão simples e dupla e o valor de `char` em atribuições compostas de Mini-C. Os testes de bitmap exercitam endereços na transição de 32 bits. MIDI e terminal validam os limites de pistas, filas e sequências de controlo. |

Os cenários de Cloud em Chromium usam um serviço BackMars simulado. A conformidade MIPS é verificada separadamente pela execução dos programas de referência no webMARS e no MARS 4.5.

O Manual 0.3.1 explica a recuperação de rascunhos entre separadores, a exportação e reimportação de um projeto em `.webmars.json` e a verificação de uma nova build antes de recarregar a aplicação.
