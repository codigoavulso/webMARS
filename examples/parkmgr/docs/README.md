# ParkMgr · posto de portaria

O posto mostra as barreiras, a planta do piso e a ocupação total do parque. Começa com quatro pisos de vinte lugares. O operador pode admitir veículos, cobrar a saída, alterar o tarifário e mostrar o caminho até à rua.

![Posto de portaria no piso zero, com o foco no lugar ocupado C1. A barra inferior oferece Menu, Comando, Ajuda e Sair.](terminal.png)

## Abrir no webMARS

1. Em **Exemplos → Dispositivos e sistema**, abre **ParkMgr**. O endereço estável do exemplo é `/e/parkmgr`.
2. Com `main.c` ativo, compila o projeto em **C1-NATIVE** e monta o assembly gerado.
3. Em **Ferramentas**, abre **TTY Device + ANSI Terminal** e escolhe **Ligar ao MIPS**. A portaria ocupa uma grelha de 80 colunas por 25 linhas.
4. Executa o programa. Clica numa operação para a abrir. Para começar pelo teclado, dá o foco à TTY e usa as setas e **Enter**.

O ParkMgr usa o idioma selecionado no webMARS quando abres o exemplo. Para experimentar outro idioma, seleciona-o e abre uma nova cópia pelo catálogo. A TTY apresenta os textos em ASCII, com transliteração nos idiomas que usam outros alfabetos. Por exemplo, em inglês o botão **Guardar** aparece como **Save**. O comando `guardar` e a tecla `7` funcionam em todos os idiomas. A compilação nativa dos ficheiros originais usa português.

### O que se vê no posto

| Indicação | Como a ler |
| --- | --- |
| Barreira e número de lugares livres | A barreira fecha quando nenhum piso tem um lugar utilizável. A percentagem de ocupação conta os veículos presentes. |
| Planta do piso | **L** livre, **O** ocupado, **R** reservado e **X** em defeito. Clica num lugar para ver as operações disponíveis. Num lugar livre podes registar uma entrada, consultar a rota ou alterar o estado. Num lugar ocupado podes consultar a rota ou tratar da saída do veículo. Num lugar reservado ou em defeito podes alterar o estado ou consultar a rota. |
| Seletor de pisos | Clica no número do piso. Com o foco nas operações, **←** e **→** mudam de piso. Os pisos e as colunas começam em zero. |
| Operações e barra de tarefas | **↑** e **↓** percorrem as operações, **Enter** abre a selecionada. **Tab** passa das operações para a planta, depois para a barra e de volta às operações. Na planta, as setas escolhem o lugar e **Enter** abre as ações. Na barra, **←** e **→** escolhem **Menu**, **Comando**, **Ajuda** ou **Sair**. |
| Aviso | Apresenta o resultado da operação mais recente. |

### Preencher e confirmar

**Enter** aceita a escolha realçada. Na entrada de um veículo, os valores iniciais são **Ligeiro** e o primeiro lugar livre. Se começares por clicar numa baía da planta, o programa já conhece as coordenadas. Podes corrigir uma matrícula inválida ou duplicada no próprio formulário. **Esc** cancela a operação antes de a aplicar. Nas perguntas de sim ou não, um clique na resposta ou as teclas **S/s**, **Y/y** e **N/n** respondem imediatamente. O realce mostra qual seria a resposta de **Enter**.

Para escrever diretamente, abre **Comando** ou prime **:** no posto. Aceita nomes como `entrada`, `rota` e `guardar`, os números de `1` a `9`, os comandos de piso `<` e `>`, `help`, `debug on`, `debug off` e `quit`. Ao sair com alterações, **Sim** guarda e termina, **Não** termina sem guardar e **Esc** mantém a portaria aberta. Ao carregar um estado sobre alterações por guardar, **Enter** conserva a sessão atual. Escolhe **Sim** para a substituir.

## Demonstração de cinco minutos

| Tempo | Operação | O que observar |
| --- | --- | --- |
| 0:00-1:00 | Num parque vazio, abre **Entrada**, introduz `AB-12-CD` e aceita as sugestões com **Enter**. Tenta a mesma matrícula outra vez. | O lugar N0/C0 passa a **O**. A segunda tentativa é rejeitada e continua a existir um único veículo. |
| 1:00-2:00 | Clica no lugar N0/C1, escolhe **Estado** e reserva-o. Abre **Veículos ativos** com as setas e **Enter**. | A planta distingue a reserva e a ocupação. A lista identifica o veículo e a sua posição. |
| 2:00-3:00 | Clica no piso 3 e no lugar C7. Escolhe **Rota**. | Com as dimensões de fábrica, o percurso segue pelo corredor até C0 e pela rampa até N0. A saída **L** fica a 10 passos, ou **50 m**. |
| 3:00-4:00 | Em **Tarifário / config**, abre **Plano** e escolhe **Progressiva**. Guarda pelo **Menu**, muda o plano para **Linear** e usa **Carregar**. Confirma a reposição. | Volta a vigorar o tarifário progressivo guardado. |
| 4:00-5:00 | Regressa ao piso 0, clica no lugar ocupado e escolhe **Saída**. Cancela com **Esc** e repete, desta vez confirmando. Escolhe **Sair** e guarda o turno. | Ao cancelar, o lugar continua ocupado. Ao confirmar, fica livre e o recibo de **1,50 EUR** fica em `history.log`. |

## Como se calcula o preço

Os preços configuram-se em cêntimos. Uma estadia inferior a 60 minutos paga o mínimo. Aos 60 minutos aplica-se o preço da primeira hora. A partir do minuto 61, cada hora adicional iniciada acrescenta a taxa seguinte. Se o mínimo configurado exceder a soma das horas, prevalece o mínimo. Por fim, aplica-se o multiplicador do veículo e arredonda-se ao cêntimo.

| Estadia de um ligeiro | Linear | Progressiva |
| --- | ---: | ---: |
| 59 minutos | 1,50 EUR | 1,50 EUR |
| 60 minutos | 1,50 EUR | 1,50 EUR |
| 61 minutos | 2,50 EUR | 2,50 EUR |
| 240 minutos | 4,50 EUR | 4,00 EUR |

Os multiplicadores de fábrica são 1,00 para ligeiros, 0,50 para motos e 2,00 para pesados. A estratégia progressiva aplica metade da taxa horária a partir da quarta hora. As entradas e saídas usam a hora UTC, com resolução de um minuto.

## Planta e saídas

Cada lugar tem acesso ao corredor do seu piso. Há uma rampa em C0 e outra na última coluna, em ambos os sentidos. A porta **L** abre para a rua em N0/C0. A porta **R** abre no último piso e na última coluna. Cada avanço horizontal e cada mudança de piso pela rampa equivalem a 5 m. O percurso começa já no corredor ao lado do lugar, pelo que a distância a partir de uma porta é zero. Em empate, a indicação escolhe a porta L.

Os estados **O**, **R** e **X** condicionam o estacionamento na baía. O corredor à sua frente continua transitável.

## Ficheiros de operação

| Ficheiro | Conteúdo |
| --- | --- |
| `config.dat` | Dimensões e tarifário em texto, incluindo os três multiplicadores e a estratégia. |
| `state.dat` | Fotografias sucessivas do parque. Cada fotografia inclui dimensões, preços, veículos e lugares marcados. |
| `history.log` | Histórico cronológico. Uma saída conserva a matrícula, o lugar, os instantes de entrada e saída e o preço registado. |

No simulador, estes ficheiros pertencem ao sistema de ficheiros virtual do webMARS. Na versão nativa são abertos no diretório de execução. O comando **Guardar** cria um ponto de reposição. **Carregar** valida a fotografia antes de substituir o parque em memória.

## Executar em C99 nativo

Num terminal compatível com ANSI, a partir da raiz do repositório, usa uma pasta dedicada aos dados da demonstração.

```sh
make -C examples/parkmgr
mkdir -p tmp/parkmgr-demo
cd tmp/parkmgr-demo
../parkmgr-native/parkmgr
```

Para experimentar o conjunto de dados de teste, copia `examples/parkmgr/tests/seed.dat` para uma **nova pasta de execução**, com o nome `state.dat`. O cenário contém a moto `AB-1234` em N0/C2, o pesado `XY-4321` em N3/C7, uma reserva e um lugar em defeito.

Para correr os testes num diretório temporário próprio, executa `make -C examples/parkmgr test` a partir da raiz. O roteiro usa Valgrind quando o encontra no sistema. O teste verifica também o contador de alocações do próprio gestor.

O documento de requisitos original está disponível em [SRS.pdf](SRS.pdf). As correspondências entre requisitos, funções e adaptações ao perfil C1 encontram-se no [relatório de implementação](RELATORIO.md).
