# webMARS 0.8.2 · Execução e edição de programas extensos

## Alterações para quem usa o webMARS

- As execuções longas fazem menos trabalho repetido para atualizar a interface. As ferramentas do simulador limitam o histórico e as filas que mantêm em memória.
- O editor usa texto simples acima de 20 000 linhas ou 262 144 unidades UTF-16. O código continua visível e editável. O realce de sintaxe e a numeração regressam quando o documento volta a ficar dentro dos limites.
- A recuperação de projetos da reciclagem aguarda que o armazenamento termine a operação e respeita a navegação entretanto efetuada. As consultas Cloud e de ajuda descartam respostas que já não correspondem à vista ou sessão ativa.
- O comportamento de `BGEZAL` e `BLTZAL` segue o MARS 4.5. O endereço de retorno só é escrito quando o ramo é tomado. O assembler também junta diagnósticos duplicados de diretivas de dados, e o Mini-C diagnostica sintaxe com aninhamento excessivo.
- O aviso de fila de entrada cheia está disponível nos 20 idiomas. O Manual 0.3.2 documenta o modo de texto simples e o limite de 4 096 frames no Stack Visualizer.

## Validação

Em relação à v0.8.1, a regressão Node passou de 119 para 284 ficheiros. Os novos testes abrangem memória, execução em lote, pontos de paragem, backstep, código automodificável, MMIO, filas de entrada e limites de processamento. Os cenários Chromium incluem a recuperação assíncrona de projetos.
