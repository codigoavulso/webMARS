# Self-hosting, privacidade e suporte

## Antes de abrir a instância

- [ ] webMARS e BackMars têm URLs e versões registadas.
- [ ] HTTPS, CORS, limites e fallback `/e`/`/p` foram testados.
- [ ] `SECRET_KEY`, pepper e SMTP estão fora do código, em ficheiro `0600`.
- [ ] Diretório da base de dados é privado e existe backup verificado.
- [ ] Registo, verificação, reset, publicação e revisão fixa passaram smoke tests.
- [ ] Política de retenção, logs, suporte e incidente está publicada.
- [ ] A área de privacidade descreve a recolha automática de métricas, se configurada.
- [ ] A conta com ID 1 foi identificada como administradora; o nome de utilizador e o marcador interno não concedem esse acesso a outras contas.
- [ ] O painel Ajuda → Estatísticas de utilização foi testado com uma conta administrativa para 60 minutos, 24 horas e 30 dias, e permanece oculto para os restantes utilizadores.
- [ ] Logout e revogação de acesso fecham a janela e limpam dados apresentados e caches.
- [ ] Existe contacto institucional para utilizadores.

## Separação de dados

- Local: fontes, preferências, execução e downloads no browser/dispositivo.
- Cloud: conta e projetos enviados explicitamente ao BackMars.
- Biblioteca: snapshot sanitizado publicado explicitamente; leitura anónima.
- SMTP: apenas códigos temporários e avisos; credenciais só no servidor.
- Métricas da instalação oficial: contadores e tempos aproximados enviados automaticamente,
  com sessão temporária e categorias limitadas; fontes, input/output e contas ficam fora.
- Estatísticas administrativas: agregados acessíveis apenas à conta com ID 1; sessões não são pessoas únicas ou contas registadas.
- Recuperação de métricas: resumos sem confirmação conservados localmente, com limites
  de espaço e retenção; podem seguir no próximo envio normal.
- Manual: pesquisa local. O pacote webMARS pode medir aberturas e visualizações
  de capítulos por parte através do coletor da instalação.

## Estatísticas e leitura dos dados

O coletor Python/SQLite é um serviço separado do BackMars e do site estático.
O endpoint de eventos pertence à origem da app; a leitura de agregados usa
`/api/statistics/metrics` no BackMars com autenticação administrativa. O coletor
fica em loopback e a antiga leitura pública `/_metrics/public` é recusada.
A conta com identificador imutável 1 é a administradora, independentemente do seu
nome ou email. Mudar o nome dessa conta mantém a permissão; o mesmo nome noutra
conta não concede acesso. O marcador interno tem uma função estatística distinta.
A base de métricas conserva relatórios de sessão durante 35 dias. O operador
informa a política na área de privacidade de Ajuda/Sobre e nas páginas correspondentes.

Na instalação oficial, as preferências de interface não controlam a recolha e
não existe um diálogo de aceitação nem uma caixa de estatísticas. Cada instalação
própria configura o seu coletor. O cliente envia um resumo acumulado no arranque,
de hora a hora e no fecho; ações e erros atualizam os contadores locais. Os tempos
são medidos e enviados em milissegundos; interação e presença são relógios separados.
Se um resumo ficar sem confirmação, pode ser incluído com outros pendentes no
próximo envio normal, usando um envelope v5 com relatórios v4. Não existe um ciclo
adicional de tentativas em segundo plano. Limites locais ou armazenamento bloqueado
podem impedir a recuperação; um fecho abrupto continua sem garantia de entrega.

Os agregados usam as diferenças comunicadas nos relatórios recebidos no período,
incluindo sessões iniciadas anteriormente. A contagem de inícios é apresentada
separadamente. A receção não corresponde necessariamente à hora exata das ações.
Recibos antigos sem diferenças guardadas são identificados como cobertura parcial;
não são reconstruídos a partir dos totais atuais. Os eventos do formato antigo
continuam separados. Não receber um fecho não significa que a sessão continue online.

Os detalhes de processamento persistem durante 24 horas e podem ser consultados por
páginas; os resumos por hora são conservados durante 35 dias. Os registos reduzidos
de rejeições do coletor e do proxy incluem estados, tamanhos e durações, sem IP,
cookies, identificadores de sessão ou conteúdos dos relatórios. Os logs gerais do
site seguem uma política separada.

Compare períodos equivalentes sob a mesma política de recolha. Um crescimento de
sessões não demonstra mais pessoas únicas; uma execução bem-sucedida não prova
a correção de um exercício. Estas métricas não são um sistema de avaliação.

## Pedido de suporte seguro

Enviar: hostname, versões, browser/SO, passos, URL público e mensagem de erro.

Nunca enviar: App Password, `SECRET_KEY`, pepper, cookie, código temporário,
base de dados ou ficheiros de alunos numa conversa pública.
