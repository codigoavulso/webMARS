# ParkMgr · correspondência com o SRS

Os dois executáveis partilham o modelo de dados, a faturação, a pesquisa de percursos, a leitura dos registos e o desenho do terminal. Em C1 o programa corre no MIPS simulado, recebe teclas e cliques pela TTY e transmite sequências ANSI. Em C99 nativo usa o terminal e os ficheiros do diretório de execução. Os nomes abaixo identificam as funções a abrir em cada módulo.

## Requisitos funcionais

| RF | Comportamento e implementação | Código |
| --- | --- | --- |
| 01 | `park_init` valida 1–8 pisos e 1–50 colunas, aloca a tabela de ponteiros e uma linha de lugares por piso. `park_clear` liberta as linhas. | [parque.c](../src/parque.c) |
| 02 | Os estados `LIVRE`, `OCUPADO`, `RESERVADO` e `DEFEITO` cabem nos dois bits de `Spot.state`. Piso e coluna ocupam outros campos de bits. | [park.h](../src/park.h) |
| 03 | `Park` reúne dimensões, lugares, ativos, tarifário, estado do registo e piso visível. As operações recebem o endereço do parque. | [park.h](../src/park.h) |
| 04 | `park_valid_plate` valida de seis a oito caracteres ASCII entre A–Z, 0–9 e hífen. `Stay.plate[9]` reserva espaço para o terminador. | [parque.c](../src/parque.c) |
| 05 | `park_find` percorre as estadias e compara a matrícula completa. `park_enter` rejeita um segundo registo ativo. | [parque.c](../src/parque.c) |
| 06 | `Stay.type` usa o enum `VehicleType`. O tipo seleciona o multiplicador do tarifário na função de cálculo. | [park.h](../src/park.h) e [tarifario.c](../src/tarifario.c) |
| 07 | `park_enter` aceita coordenadas ou atribui o primeiro lugar livre em ordem de piso e coluna. A inserção só altera a ocupação depois de validar o pedido e obter memória para a estadia. | [parque.c](../src/parque.c) |
| 08 | `checkout` calcula e grava o recibo antes de chamar `park_leave`. A remoção reencadeia os ponteiros, liberta o nó e devolve a baía ao estado livre. Uma falha no recibo mantém o veículo ativo. | [main.c](../src/main.c), [parque.c](../src/parque.c) e [log.c](../src/log.c) |
| 09 | `pm_now` e `pm_date` usam o relógio e a formatação UTC. A versão nativa usa `time_t`, `gmtime` e `strftime`. O MIPS obtém milissegundos do simulador e converte-os em minutos e data civil. | [platform.c](../src/platform.c) |
| 10 | `Tariff` conserva primeira hora, taxa seguinte, mínimo e três multiplicadores. Os preços de fábrica vêm de `PARK_FIRST`, `PARK_NEXT` e `PARK_MINIMUM`. | [park.h](../src/park.h) e [tarifario.c](../src/tarifario.c) |
| 11 | `price_bands` trata separadamente os minutos 59, 60 e 61. `add_band` conserva a fração até ao arredondamento final e testa o limite numérico antes das operações. | [tarifario.c](../src/tarifario.c) |
| 12 | `tariff_select` instala `linear_price` ou `progressive_price` no campo `calc`. `tariff_price` invoca o ponteiro escolhido. | [tarifario.c](../src/tarifario.c) |
| 13 | `park_route` pesquisa em largura a partir das duas portas numa fila circular. A primeira visita fixa o próximo vértice rumo à saída. Cada aresta corresponde a um corredor ou a uma rampa entre pisos adjacentes. | [grafo.c](../src/grafo.c) |
| 14 | `route_segments` agrega os avanços consecutivos na mesma direção e chama o callback `print_segment`. `route_print` acrescenta a porta e a distância. | [grafo.c](../src/grafo.c) |
| 15 | `Route.path` conserva os vértices. A união `Distance` começa com os passos em `unsigned short` e guarda o resultado em metros após a conversão. | [park.h](../src/park.h) e [grafo.c](../src/grafo.c) |
| 16 | `ui_dashboard` interpreta cliques na planta, nas operações e na barra de tarefas, bem como a navegação por teclado. `park_console` usa a mesma tabela de nove callbacks para as operações escolhidas no ecrã ou escritas por nome ou número. | [screen.c](../src/screen.c) e [main.c](../src/main.c) |
| 17 | **Adaptação à TTY e ao C1.** `ui_choose` apresenta as opções disponíveis. `edit_config` mostra o valor atual e aceita também comandos no formato `chave valor`. Os campos usam `ui_line`, `pm_uint` e `pm_decimal` para ler e validar os inteiros e centésimos pedidos no SRS. | [main.c](../src/main.c), [screen.c](../src/screen.c) e [platform.c](../src/platform.c) |
| 18 | A barra dá acesso à ajuda e à saída. O campo de comandos aceita `help`, `quit`, `debug on` e `debug off`. Se houver alterações, `finish_shift` permite guardar e sair, sair sem guardar ou regressar à portaria. `PARK_DEBUG_ENABLED` controla a compilação do diagnóstico e `Park.debug` controla a sessão. | [main.c](../src/main.c) e [park.h](../src/park.h) |
| 19 | A planta identifica cada lugar pela letra L/O/R/X e pela cor. Selecionar um lugar abre as operações aplicáveis ao seu estado. As operações recebem o piso e a coluna já escolhidos. | [screen.c](../src/screen.c) e [main.c](../src/main.c) |
| 20 | `park_list` ordena ponteiros para as estadias com o comparador `compare_registration`. Os nós da lista mantêm a sua identidade e os seus endereços. | [parque.c](../src/parque.c) |
| 21 | `compare_arrival` ordena pela entrada mais antiga e desempata por matrícula. O mesmo mecanismo de ordenação recebe o segundo callback. | [parque.c](../src/parque.c) |
| 22 | `park_save` escreve a configuração e a fotografia dos lugares e estadias. `park_load` repõe o último estado completo válido num parque temporário e verifica os registos antes de substituir o parque em memória. | [io.c](../src/io.c) |
| 23 | `park_audit_exit` acrescenta uma linha a `history.log` com os dois instantes UTC, o tipo de saída, a matrícula, as coordenadas e o preço em cêntimos. | [log.c](../src/log.c) |
| 24 | `park_console` arranca com 4×20 e o tarifário de fábrica quando os ficheiros estão ausentes. A variante nativa distingue `ENOENT` dos erros de abertura com `errno` e `perror`. | [main.c](../src/main.c), [io.c](../src/io.c) e [platform.c](../src/platform.c) |
| 25 | `park_log` usa o enum `LogLevel`, `va_list` e os formatos `%s`, `%d`, `%%`. Aplica o limiar de gravidade e o estado de depuração antes de formatar a mensagem. | [log.c](../src/log.c) |
| 26 | `append_history` conserva um descritor estático local. Cada mensagem admitida de INFO, WARN ou ERROR abre o histórico em modo de adição e fecha-o depois da escrita. Os recibos de saída têm auditoria própria. | [log.c](../src/log.c) |

## Decisões de portabilidade

- **Valores monetários.** Os dois alvos trabalham com cêntimos inteiros e multiplicadores em centésimos. A interface aceita, por exemplo, `0.50` e `0,50`. A fração da taxa progressiva conserva-se até ao arredondamento do total. Este contrato permite exercitar tarifários decimais no C1, que tem suporte parcial aos tipos nativos de C.
- **Entrada e ficheiros.** A versão nativa usa `FILE *`, a versão MIPS usa descritores das syscalls e a TTY lê bytes por MMIO. Ambas validam os mesmos limites e campos em texto. Na versão C1, a abertura para leitura usa o estado de erro disponível no simulador, que agrega algumas falhas de abertura. O logger fecha o ficheiro em cada evento para confirmar a escrita antes de libertar um lugar.
- **Ordenação.** A versão nativa usa `qsort`; a C1 faz a ordenação no próprio vetor de ponteiros. Ambas recebem o callback da ordem escolhida. Os comparadores partilham as regras para matrículas e permanência.
- **Organização.** O contrato público comum está em `park.h`. `main.c` inclui os módulos na mesma unidade de tradução, o que permite compilar o projeto na aba de entrada do webMARS e com o Makefile nativo.
- **Memória.** `pm_alloc` e `pm_free` contam os blocos em uso. Os nomes das matrículas ficam dentro dos próprios nós. Os caminhos de falha dão ao chamador a oportunidade de libertar o que já foi adquirido e conservar o estado anterior; a operação pode ser repetida.
- **Terminal.** A interface desenha uma grelha de 80×25 em caracteres e cores ANSI. O rato da TTY do webMARS envia a coluna e a linha em sequências SGR. Na execução nativa, os cliques dependem do suporte do terminal e as operações também estão disponíveis por teclado.

## Verificação

| Requisito de qualidade | Evidência ou decisão |
| --- | --- |
| RNF-01 | O Makefile usa C99 com `-Wall -Wextra -Wpedantic -Werror`. A análise de compilação foi verificada com Clang para i686. |
| RNF-02 | O contador de alocações é conferido depois de criar, carregar, alterar e destruir os parques de teste. O roteiro invoca Valgrind quando disponível. Na verificação em Windows foi usado o contador. |
| RNF-03 | **Adaptação da política de erro.** A alocação passa por `pm_alloc`; os caminhos de erro de alocação e de carregamento libertam os recursos já adquiridos. A falha é devolvida à portaria e o operador pode recuperar a sessão. |
| RNF-04 | Os módulos partilham o contrato de `park.h`. A tabela de comandos é constante e o estado operacional vive em `Park`. O módulo de ecrã trata a leitura de teclas, cliques e terminadores de linha. |
| RNF-05 | `ui_line` e `pm_file_line` limitam o comprimento e os conversores rejeitam valores fora da gama. O roteiro de consola introduz também um comando de 200 caracteres. |
| RNF-06 | As operações públicas de modelo, periféricos, persistência e interface têm contratos Doxygen no header. |
| RNF-07 | `seed.dat` exercita veículos de dois tipos, duas posições e os estados reservado e defeito. Os testes complementam o cenário com o parque vazio, o parque cheio e dados corrompidos. |

| Caso do SRS | Observação verificada |
| --- | --- |
| T01–T03, T08 | Primeira atribuição N0/C0, matrícula inválida ou repetida e recusa de entrada num parque cheio. |
| T04–T05 | Minutos 59, 60 e 61 com mínimo e primeira hora distintos. Comparação do preço às quatro horas nas duas estratégias. |
| T06 | N3/C7 num parque 4×20 chega à porta L em 10 passos e 50 m. A pesquisa também aceita um único piso, uma única coluna e a origem sobre a própria porta. |
| T07 | Ida e volta de dimensões, preços, tipos, matrículas, horas e marcações de lugar. Leitura de dados inválidos conserva o parque aberto. |
| T09 | Contador de alocações regressa ao valor inicial depois da destruição dos parques. O roteiro pode ainda executar Valgrind num sistema que o disponibilize. |
| T10 | Os quatro níveis são exercitados; o limiar WARN conserva WARN e ERROR. O recibo de saída mantém-se no histórico financeiro. |

O [roteiro de testes](../tests/run_tests.sh) usa o [conjunto de dados de exemplo](../tests/seed.dat) num diretório temporário. Os [testes do modelo](../tests/checks.c) exercitam as funções diretamente. O [guia do operador](README.md) permite repetir a demonstração interativa de cinco minutos.

No Chromium, o exemplo foi aberto por `/e/parkmgr`, compilado em C1-NATIVE e executado com a TTY ligada ao MIPS. Com a área do terminal reduzida de 880×600 para 660×450, um clique selecionou N1/C3 e a entrada ficou nesse lugar. **Esc** e a resposta inicial **Não** conservaram o veículo na confirmação de saída. **Y** confirmou o débito de 1,50 EUR e libertou a baía. Uma segunda sessão verificou o menu por teclado, a atribuição automática, a reposição do tarifário guardado e a rota de 50 m escolhida na planta.
