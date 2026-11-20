import { html, callout, screenshot, steps, table } from "./shared.mjs";

export const statisticsChapters = [
  {
    id: "estatisticas-utilizacao",
    number: "20",
    part: "Aprender e manter",
    title: "Estatísticas de utilização",
    summary: "Consultar, com uma conta administrativa, a atividade comunicada à instalação, os recursos usados e a cobertura de cada medição.",
    intro: "O painel é reservado a administradores e reúne estatísticas agregadas da instalação. Permite observar visitas e adoção de recursos sem apresentar contas, sessões individuais ou o conteúdo dos projetos.",
    level: "Todos os níveis",
    readingMinutes: 16,
    keywords: ["estatísticas", "métricas", "sessões", "relatórios", "presença", "interação", "gráficos", "arranque", "processamento", "privacidade"],
    sources: ["assets/js/app-modules/19-usage-statistics.js", "assets/js/usage-metrics.js", "ops/raspberry-pi/webmars-sessions.py", "docs/usage-metrics.md"],
    sections: [
      {
        id: "abrir-e-escolher-periodo",
        title: "Abrir e escolher um período",
        content: html`
          ${steps([
            "Inicie sessão Cloud na conta com ID 1, que é a administradora independentemente do seu nome ou email. Depois escolha <strong>Ajuda → Estatísticas de utilização</strong>; esta opção não aparece para outras contas nem para visitas anónimas.",
            "Em <strong>Período</strong>, selecione os últimos 60 minutos, 6 horas, 24 horas, 7 dias ou 30 dias.",
            "Em <strong>Público</strong>, escolha tráfego público, provável humano, sem classificação, utilização interna, testes, provável automação ou todo o tráfego. O tráfego público inclui sessões sem classificação; não representa pessoas confirmadas.",
            "Leia os quatro indicadores principais: sessões com relatórios no período, sessões com interação, tempo visível e erros. A contagem de sessões iniciadas aparece separadamente em Resultados observados.",
            "Em <strong>Resultados observados</strong>, consulte o tempo de interação, as execuções bem-sucedidas e os relatórios de fecho. Abra <strong>Análise</strong> para consultar idiomas, dispositivos, origens e classificação do tráfego.",
            "Abra <strong>Mostrar valores</strong> para consultar os valores do gráfico. O separador <strong>Diagnóstico</strong> detalha o arranque e a execução.",
            "Use <strong>Atualizar</strong> para pedir uma leitura nova. A janela também atualiza automaticamente a cada minuto enquanto está visível e aberta; o separador de envios locais não faz esta consulta."
          ])}
          <p>A <strong>Panorâmica</strong> apresenta os indicadores, a evolução e o volume de relatórios recebidos. Abra <strong>Recursos</strong> para consultar ferramentas, funcionalidades, exemplos e tempo por janela, <strong>Versões</strong> para comparar os builds ou <strong>Nuvem</strong> para consultar a atividade de contas e projetos confirmada pelo servidor.</p>
          <p>A janela apresenta a atividade comunicada nos relatórios recebidos durante o período, incluindo sessões iniciadas anteriormente. Consulte a data de cobertura e o aviso de dados parciais: os recibos antigos que não guardavam diferenças entre relatórios não permitem reconstruir os tempos e contadores de cada intervalo. Os registos anteriores continuam conservados. A classificação descreve sinais observados; não identifica pessoas.</p>
          ${table(["Período", "Intervalos do gráfico", "Pergunta a que ajuda a responder"], [
            ["Últimos 60 minutos", "Intervalos de uma hora", "Quantas sessões comunicaram atividade recentemente?"],
            ["Últimas 6 horas", "Intervalos de uma hora", "Em que horas chegaram os relatórios da aula?"],
            ["Últimas 24 horas", "Horas de xx:00 a xx:59", "Em que horas se concentra a utilização?"],
            ["Últimos 7 dias", "Sete dias de calendário", "Em que dias da semana houve mais utilização?"],
            ["Últimos 30 dias", "Dias de 00:00 a 23:59", "Como evoluem as visitas e a adoção ao longo das semanas?"]
          ])}
          ${screenshot("./assets/screenshots/usage-statistics-light.png", "Exemplo de uma panorâmica semanal numa edição anterior", "Imagem ilustrativa anterior à recolha por relatórios de sessão; os valores são fictícios e os controlos podem diferir.")}
          <p>O gráfico usa a hora de Lisboa e atribui cada diferença de contadores à receção do relatório. Essa hora não é o instante exato de cada ação: um relatório horário pode reunir utilização da hora anterior, e um envio recuperado pode chegar mais tarde. A mesma sessão pode aparecer em vários intervalos, sem ser contada duas vezes no total do período. Para consultar as contas Cloud numa vista de 6 horas ou 7 dias, use <strong>Últimas 24 horas</strong> no separador <strong>Nuvem</strong>.</p>
        `
      },
      {
        id: "recuperacao-e-segmentos",
        title: "Consultar os grupos de sessões",
        content: html`
          <p>O separador <strong>Análise</strong> apresenta tabelas simples de idiomas, dispositivos de entrada, origens e classificação do tráfego. Cada linha mostra as sessões do grupo dentro do público e período selecionados.</p>
          <p>O tráfego público inclui sessões sem classificação; uma sessão com interação não é uma identidade humana verificada. Os sinais de automação e os marcadores de utilização interna ou teste ajudam a separar públicos, mas não constituem um registo de pessoas.</p>
          <p>Os relatórios acumulam contadores, sem conservar a sequência de todas as ações. Por isso, esta vista não calcula percursos de recuperação após erros nem tempos entre um erro e o sucesso seguinte. Compare os totais e as categorias de erro com períodos e públicos equivalentes.</p>
        `
      },
      {
        id: "diagnostico-do-arranque-e-da-execucao",
        title: "Consultar tempos e erros no Diagnóstico",
        content: html`
          <p><strong>Tempo visível por janela</strong>, em <strong>Recursos</strong>, acumula milissegundos observados nos painéis e ferramentas. Uma ferramenta atrás de outra ainda contribui se parte dela estiver visível nos pontos amostrados. Várias janelas podem contribuir para o mesmo intervalo. Leia estes valores como tempo de exposição de cada janela.</p>
          <p><strong>Duração das operações</strong> mostra a contagem, a média e, quando pode ser determinado, o máximo das compilações e montagens comunicadas no período, em milissegundos. Um máximo acumulado de uma sessão antiga não é necessariamente o máximo do período; nesse caso, aparece um travessão. O relógio mede o trabalho do compilador ou montador no navegador.</p>
          <p><strong>Erros detalhados</strong> mostra categorias fixas, como sintaxe, etiqueta duplicada, leitura de memória ou divisão por zero. Cada operação contribui uma vez para cada categoria que apresenta. O CSV inclui as categorias e os tempos agregados.</p>
          <p>As categorias de erro distinguem pontos fixos de compilação, montagem e execução, como sintaxe, etiqueta duplicada ou leitura de memória. A aplicação envia a categoria e a contagem, sem a mensagem de erro, o endereço ou o número da chamada de sistema. Uma sessão pode contribuir para várias categorias.</p>
          <p><strong>Arranque da aplicação</strong> mostra a contagem, a média e o máximo quando determinável, além dos intervalos de um segundo: menos de um segundo, de um a menos de dois, sucessivamente até de sete a menos de oito e, por fim, oito segundos ou mais. As falhas comunicadas têm uma linha própria. As durações são recolhidas em milissegundos.</p>
          <p>Em <strong>Recursos</strong> também pode consultar ferramentas, exemplos e comandos como compilar, montar, repor e pausar. A contagem indica utilizações acumuladas; a coluna de sessões conta quantas sessões usaram cada recurso.</p>
        `
      },
      {
        id: "resumo-e-medicoes",
        title: "Interpretar o resumo e as medições completas",
        content: html`
          <p>Os cartões e o gráfico usam os relatórios recebidos no período e público selecionados. Os tempos e contadores correspondem ao crescimento comunicado nesses relatórios, incluindo o de sessões que começaram antes. Os envios repetidos não somam novamente o mesmo uso.</p>
          ${table(["Medição", "Como interpretar"], [
            ["Sessões com relatórios", "Sessões do simulador com arranque concluído e um relatório recebido no período; não corresponde a pessoas únicas."],
            ["Sessões iniciadas", "Sessões observadas pela primeira vez no período, incluindo as recuperadas por um primeiro relatório de fecho; é uma contagem distinta da atividade recebida."],
            ["Sessões com interação", "Sessões que comunicaram novo tempo de interação ou o primeiro sinal de interação no período; não comprova a identidade ou atenção da pessoa."],
            ["Tempo visível", "Crescimento comunicado do tempo com a página visível, em milissegundos."],
            ["Tempo de interação", "Crescimento comunicado do tempo com a página visível, focada e interação recente, em milissegundos."],
            ["Erros", "Compilações, montagens e execuções com erro comunicadas no período."],
            ["Execuções bem-sucedidas", "Execuções terminadas normalmente; não demonstra correção do exercício."],
            ["Fecho recebido", "Sessões com um relatório de fecho recebido no período; um reload também pode produzir esse relatório."],
            ["Sem fecho recebido", "Sessões sem relatório final de fecho; não significa que continuem online."],
            ["Relatórios de recolha", "Envios recebidos, separados em relatório inicial, horário e de fecho."]
          ])}
          <p>Os dados chegam no arranque, de hora a hora e no fecho. Uma sessão aberta há menos de uma hora pode ter apenas o seu relatório inicial. A falta de um fecho pode deixar tempos e contadores incompletos; não prova que a visita tenha terminado nem que continue aberta. O servidor mantém o resumo acumulado e uma diferença compacta por relatório, sem criar uma linha por ação.</p>
          ${callout("note", "Dois relógios separados", "<p>Interação e presença podem medir o mesmo intervalo com regras diferentes. Não some os dois tempos. O período representa quando a atividade foi comunicada ao servidor, não uma cronologia exata das ações.</p>")}
        `
      },
      {
        id: "graficos-e-filtros",
        title: "Escolher gráficos e filtrar os resultados",
        content: html`
          <p>Em <strong>Panorâmica</strong>, passe o ponteiro sobre o gráfico para ler a data e o total de sessões com relatórios nesse intervalo. Com o teclado, use Tab para focar o gráfico, as setas para mudar de intervalo e Home ou End para ir ao primeiro ou ao último. Abra <strong>Mostrar valores</strong> para consultar a tabela.</p>
          <p><strong>Período</strong> e <strong>Público</strong> aplicam-se aos agregados das sessões. Mudar de separador reutiliza os dados carregados. Voltar a um período consultado há menos de 30 segundos usa a cache local; <strong>Atualizar</strong> pede uma nova leitura.</p>
          <p>As tabelas de <strong>Recursos</strong> mostram utilizações e sessões por ferramenta, funcionalidade e exemplo, além do tempo visível por janela. Uma sessão pode usar várias categorias, pelo que a soma das linhas pode exceder o total de sessões.</p>
          <p><strong>Métricas enviadas</strong> mostra os pedidos efetuados na sessão atual deste navegador, com destino, conteúdo, hora, duração e resposta. Um pedido pode incluir a recuperação de resumos anteriores ainda pendentes. Após um reload, <strong>Sem confirmação do servidor</strong> significa que a página anterior não observou a resposta, não que o servidor tenha rejeitado o envio. Uma resposta HTTP 200 que rejeite parte dos relatórios é assinalada como rejeição.</p>
          <p><strong>Processamento</strong> apresenta os registos persistentes das últimas 24 horas e o trabalho local desta janela. Use <strong>Carregar processamento anterior</strong> para consultar páginas anteriores. Os resumos por hora são conservados durante 35 dias. As durações são em milissegundos e podem sobrepor-se; não devem ser somadas à duração de um pedido.</p>
        `
      },
      {
        id: "builds",
        title: "Consultar sessões e atualizações por versão",
        content: html`
          <p>Abra <strong>Versões</strong> para consultar as sessões e quantas comunicaram uma atualização de build. A tabela segue os filtros de período e público e também é incluída em <strong>Exportar CSV</strong>.</p>
          <p>A tabela usa os builds comunicados nos relatórios do período. Uma sessão que muda de build pode contribuir para mais de uma linha, sem duplicar o total de sessões do período. Um travessão representa um build desconhecido. Os recibos históricos sem detalhe não permitem reconstruir esta distribuição retroativamente.</p>
        `
      },
      {
        id: "perguntas-praticas",
        title: "Responder a perguntas concretas e exportar dados",
        content: html`
          ${table(["Pergunta", "Leitura recomendada", "Verificação essencial"], [
            ["Estamos a crescer?", "Acompanhe separadamente as sessões iniciadas e as sessões com relatórios nos últimos 7 ou 30 dias.", "Consulte a cobertura e os avisos de dados parciais. Uma alteração na recolha pode simular crescimento."],
            ["As visitas estão a usar a app?", "Compare as sessões com relatórios e com interação, o tempo visível e as execuções bem-sucedidas.", "Os contadores correspondem à atividade comunicada no período, incluindo sessões iniciadas antes."],
            ["Em que ações aparecem mais dificuldades?", "Em Diagnóstico, consulte os pontos fixos de erro e as durações das operações.", "Confira o volume de sessões e use períodos comparáveis."],
            ["Que ferramentas são mais usadas?", "Consulte a tabela de ferramentas em Recursos.", "Distingua o número de utilizações do número de sessões que usaram cada ferramenta."],
            ["Os meus testes estão a distorcer os resultados?", "Compare Público com Utilização interna, Testes e Todo o tráfego.", "Os sinais de teste e automação influenciam a classificação; público não equivale a humanos verificados."],
            ["Quantas contas foram usadas?", "Atividade Cloud confirmada pelo servidor: operações e métodos de entrada.", "Contas ativas no período não são o total de contas registadas na base de dados."]
          ])}
          <p>Use <strong>Exportar CSV</strong> para descarregar os totais, a evolução temporal, os builds, os recursos, as categorias de erro, as durações das operações e as partes do Manual. O ficheiro inclui as datas do período e o início de cobertura do novo formato.</p>
          <p>O CSV é um retrato dos agregados carregados no momento. Não contém a lista de pessoas, emails, fontes nem sessões individuais. Para responder a uma pergunta administrativa sobre todas as contas registadas, o operador deve consultar os dados próprios do BackMars.</p>
        `
      },
      {
        id: "o-que-e-enviado",
        title: "Que informação alimenta os gráficos",
        content: html`
          <p>A instalação oficial envia automaticamente relatórios estatísticos para o seu próprio coletor: no arranque, de hora a hora e no fecho da sessão. As ações e os erros atualizam contadores locais, sem originar um pedido por ação. A informação ao utilizador encontra-se na área de privacidade de <strong>Ajuda / Sobre</strong> e no apêndice de privacidade do Manual. As preferências de interface não controlam este envio.</p>
          <p>Quando falta confirmação, o navegador conserva o resumo pendente, dentro dos limites locais de espaço e retenção. O próximo envio normal pode juntar esses resumos num único pedido de recuperação, sem iniciar um ciclo de tentativas adicionais. O transporte v5 agrupa relatórios v4; uma visita normal com menos de uma hora continua a fazer apenas o envio inicial e o de fecho. Armazenamento bloqueado, limites de espaço ou interrupções abruptas podem impedir a recuperação.</p>
          <p>Os relatórios incluem contagens de compilação, montagem e execução, exemplos, ferramentas e funcionalidades, além de tempos acumulados em milissegundos. Idioma, dispositivo de entrada, origem e tipos de erro são categorias limitadas. Os tempos de presença e interação são aproximações medidas localmente; o novo formato não envia pings de minuto a minuto.</p>
          <p>A recolha exclui fontes, nomes de ficheiros, conteúdo dos projetos, entrada e saída, mensagens de erro, endereços de memória, números de chamadas de sistema, emails, identificadores de conta e URLs completas. Um identificador aleatório temporário permite substituir o resumo acumulado da mesma visita. Os gráficos administrativos apresentam apenas agregados.</p>
          <p>O separador <strong>Manual</strong> mostra sessões de consulta e visualizações de capítulos por parte. A consulta integrada contribui para a mesma sessão da app; uma visita ao Manual independente tem uma sessão própria, fora dos totais principais do simulador. A mudança de secção dentro do mesmo capítulo não soma uma visualização. Estes números estão disponíveis no CSV. Os termos de pesquisa permanecem no dispositivo. Os detalhes de alojamento e dados constam de <a href="#/apendices/privacidade">Mapa de dados e privacidade</a>.</p>
        `
      },
      {
        id: "limites-da-analise",
        title: "Avaliar crescimento sem confundir as medidas",
        content: html`
          ${table(["Observação", "Conclusão possível", "Conclusão que não demonstra"], [
            ["Mais sessões medidas", "Mais visitas observadas sob a mesma política de recolha", "Mais pessoas únicas ou mais contas Cloud"],
            ["Mais sessões a abrir uma ferramenta", "Maior adoção observada dessa ferramenta", "Mais cliques ou uso continuado durante toda a visita"],
            ["Mais execuções bem-sucedidas", "Mais saídas normais do runtime", "Respostas corretas, aprovação ou conclusão de exercícios"],
            ["Mais presença visível", "Mais tempo observado com a página visível", "Atenção contínua ou trabalho efetivo de cada pessoa"],
            ["Fecho recebido", "O navegador conseguiu comunicar um relatório final", "Contagem em tempo real de quem está online"]
          ])}
          <p>Bloqueadores, falhas de rede, suspensão, páginas ocultas e visitas curtas podem reduzir a cobertura. Um reload normal ou de atualização conserva a sessão; voltar mais tarde e abrir outro separador cria uma visita nova. A indisponibilidade do armazenamento pode impedir essa continuidade. As estatísticas são declaradas pelo cliente e não servem para avaliar alunos ou contar utilizadores registados.</p>
          <p>Compare períodos equivalentes, tendo em conta horários de aulas e alterações de recolha. O número de contas da Cloud só pode ser apurado pelos dados administrativos do BackMars; não se deduz deste painel.</p>
        `
      },
      {
        id: "indisponibilidade-e-instalacao",
        title: "Painel vazio e instalação própria",
        content: html`
          <p><strong>Sem dados para estes filtros</strong> pode significar um período sem sessões do novo formato ou um público demasiado restrito. Confirme os filtros e a data de cobertura antes de concluir que o serviço está vazio. Os dados históricos do formato anterior não são misturados nestes totais.</p>
          <p><strong>Estatísticas indisponíveis nesta instalação</strong> indica falha ou ausência do serviço agregado. O editor e o simulador continuam utilizáveis. Num alojamento apenas estático, o coletor não está incluído no ZIP e tem de ser instalado à parte.</p>
          <p>O operador configura o BackMars e identifica a conta com ID 1, além do coletor Python/SQLite em loopback. Essa conta é a administradora independentemente do nome ou email. A janela lê <code>/api/statistics/metrics</code> com a sessão autenticada; <code>/_metrics/public</code> deixa de disponibilizar a leitura pública. O coletor conserva registos durante 35 dias. Veja <a href="#/administrar-estender/estatisticas">Instalar e manter as estatísticas</a> para os passos do operador.</p>
        `
      }
    ]
  }
];
