# Changelog

Todas as alterações relevantes deste projeto são documentadas aqui.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o versionamento segue [Semantic Versioning](https://semver.org/lang/pt-BR/spec/v2.0.0.html).

Todo PR adiciona uma linha em `[Unreleased]` na seção adequada (`Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`). PRs sem impacto para quem usa ou opera o sistema podem usar a label `skip-changelog`. No release, `[Unreleased]` vira uma seção datada `## [X.Y.Z] - AAAA-MM-DD`.

## [Unreleased]

## [0.1.0] - 2026-12-23

### Added

- Aplicação NestJS 12 com TypeScript estrito, ESM e PNPM. (#3)
- Validação das variáveis de ambiente no boot: variável obrigatória ausente ou inválida impede a aplicação de subir. (#3)
- Logs estruturados com Pino, request id por requisição e mascaramento de headers e campos sensíveis. (#3)
- Endpoint `GET /health` e prefixo `/api` para as demais rotas. (#3)
- Docker Compose de desenvolvimento com PostgreSQL e Redis expostos só em `127.0.0.1`. (#3)
- Imagem Docker multi-stage com cache de dependências que sobrevive a bump de versão, só dependências de produção, sem npm, npx ou corepack, rodando como usuário sem privilégios e com healthcheck. (#3)
- Lint com oxlint e formatação com oxfmt. (#3)
- Alias de import `@/` para `src/`, com build pelo SWC do Nest e typecheck do `tsc`. (#3)
- CI com lint, formatação, typecheck, testes unitários e e2e, build, Gitleaks, Trivy e verificação de changelog, com cache de camadas Docker compartilhado com o release. (#3)
- Workflow de release manual que valida versão e changelog, publica a imagem no GHCR e cria o GitHub Release. (#3)
- Modelo de dados do MVP no PostgreSQL com TypeORM: usuários, projetos, vínculos, repositórios, PRs, reviews, pendências, notificações, eventos de webhook e auditoria, com constraints nomeadas e IDs do GitHub e do Telegram em `bigint`. (#4)
- Configuração por projeto e repositório prevista nas decisões: aprovações mínimas, responsável fixo pelo merge, aviso de review de time, título do PR nas mensagens e checks obrigatórios, todos com default conservador. (#4)
- Migrations reversíveis, uma transação por migration, e os comandos `migration:create`, `migration:run`, `migration:revert` e `migration:show`. (#4)
- Variáveis de conexão do PostgreSQL validadas no boot (`POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_POOL_SIZE`). (#4)
- Testes de integração com PostgreSQL real e CI rodando `run → revert até o fim → run` pela CLI e as migrations a partir da imagem Docker. (#4)
- `docs/database.md` com modelo, retenção por tabela, convenções, receita e checklist de revisão de migration. (#4)
- Cliente somente leitura da API do GitHub autenticado como GitHub App, atrás da porta `GITHUB_READ_PORT`: PRs abertos, PR com `mergeable`, reviews, revisores pedidos, checks e status do commit e regras de branch (desligadas por padrão), juntando rulesets e proteção clássica e marcando como não verificável o que o sistema não consegue avaliar. (#6)
- Paginação completa, timeout por requisição, retentativa em rate limit (`Retry-After` e `X-RateLimit-Reset`), secondary rate limit devolvido como `RATE_LIMITED` para a fila reagendar, e indisponibilidade com backoff exponencial e jitter, limite de 4 tentativas, ETag com `If-None-Match` e erros normalizados (`NOT_FOUND`, `FORBIDDEN`, `RATE_LIMITED`, `UNAVAILABLE`, `UNEXPECTED`). (#6)
- Variáveis `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_API_URL`, `GITHUB_READ_BRANCH_RULES` e `GITHUB_REQUEST_TIMEOUT_MS` validadas no boot; a chave privada inválida impede o boot sem aparecer na mensagem. (#6)
- `docs/github-app.md` com permissões mínimas, eventos de webhook e configuração da App. (#6)
- Autorização deny-by-default com guards globais: rota sem `@Public()` nem `@Roles()` é negada, usuário inativo é negado em toda rota com papel e `@CurrentUser()` entrega o usuário autenticado. (#5)
- Política central de acesso (`AccessPolicy`): assessor vê só projetos com vínculo ativo, gerente e diretor veem todos os projetos ativos; projeto, repositório, PR e pendência são resolvidos pelo registro persistido e o proibido responde `404` igual ao inexistente. (#5)
- Filtro de escopo dentro da query (`scopeToProjects`), aplicado antes de paginação e contagem. (#5)
- Revalidação antes do envio de avisos (`canDeliverNotification`, `canReceivePendingActionNotice`): vínculo encerrado ou usuário inativo deixa de receber na hora, inclusive avisos já enfileirados. (#5)
- Guias `docs/guias/ciclo-da-request.md` e `docs/guias/autorizacao.md`. (#5)
- Filas BullMQ sobre Redis (`github-events`, `pr-sync`, `notifications`) com nomes centralizados, contrato de job por domínio, producers globais com `jobId` determinístico e workers por fila atrás de portas, com concorrência configurável. (#10)
- Conexão com o Redis validada no boot e variáveis `QUEUES_ENABLED`, `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_KEY_PREFIX`, `QUEUE_JOB_ATTEMPTS`, `QUEUE_BACKOFF_DELAY_MS` e `*_CONCURRENCY`; filas desligáveis só fora de produção. (#10)
- Retry limitado com backoff exponencial e jitter, falhas mantidas visíveis na fila, adiamento sem gastar tentativa em lock ocupado e em rate limit do GitHub. (#10)
- Lock por recurso no Redis (`SET NX EX`) para serializar o processamento de um mesmo PR entre workers e réplicas. (#10)
- Reidratação no boot: entregas `RECEIVED` e notificações `PENDING` no banco voltam para a fila. (#10)
- Status `UNKNOWN` em `notifications`: timeout de envio não é reenviado, nem automaticamente nem depois de restart. (#10)
- Testes de integração com Redis e PostgreSQL reais, Redis no CI e guia `docs/guias/filas-e-redis.md`. (#10)
- `POST /webhooks/github`: assinatura HMAC-SHA256 sobre o corpo cru, limite de 1 MB, entrega única por `delivery_id` e gravada antes do `202`; evento, instalação ou repositório fora do escopo fica registrado como ignorado. Exige a variável nova `GITHUB_WEBHOOK_SECRET`. (#7)
- Processamento das entregas: o worker consulta o estado atual do PR no GitHub e não deixa dado antigo sobrescrever o mais novo. (#7)
- Migration `AddPullRequestTargetToWebhookEvents` e guia `docs/guias/webhooks.md`. (#7)
- Reconciliação periódica de PRs, com um agendamento só no cluster e um job por repositório: PR ausente da lista só fecha depois de confirmado, e falha marca o repositório como desatualizado (`stale_since`) sem apagar nada. (#8)
- `mergeable` ainda não calculado pelo GitHub fica como desconhecido e é reconsultado até 3 vezes. (#8)
- Variáveis `RECONCILE_INTERVAL_MINUTES` e `GITHUB_RATE_LIMIT_RESERVE_RATIO`, migration `AddSyncStatusToRepositories` e guia `docs/guias/rotinas-periodicas.md`. (#8)
- Vinculação verificada GitHub ↔ Telegram: link de uso único com validade curta, OAuth do GitHub, confirmação das duas contas e desvinculação, com auditoria. Exige as variáveis novas `APP_PUBLIC_URL`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET` e `BOT_BACKEND_SERVICE_TOKEN`. (#12)
- Limite de pedidos nas rotas de vinculação, contado no Redis: por pessoa nas chamadas do n8n e por IP no callback. (#12)
- Variável `TELEGRAM_LINK_TOKEN_TTL_MINUTES`, migration `CreateAccountLinkRequestsTable` e guia `docs/guias/vinculacao-telegram.md`. (#12)
- Motor de pendências: a cada leitura do PR, regras puras calculam quem precisa agir (review, correção, conflito, check falhando ou merge) e desde quando, com ciclos e `dedup_key` nova por ciclo. Dado incompleto não gera cobrança e o merge só é declarado liberado com as regras da branch verificadas. (#9)
- Eventos internos `pending_action.created` e `pending_action.resolved`, emitidos depois do commit, e guia `docs/guias/eventos-e-transacoes.md`. (#9)
- Avisos no Telegram via n8n: aviso imediato quando a pendência nasce, lembrete no vencimento do prazo em horas úteis e depois no máximo um por intervalo, e escalonamento à gestão. Tudo deduplicado no banco por pendência e ciclo. (#11)
- Autorização revalidada antes de cada envio (pendência aberta, pessoa ativa, Telegram vinculado e acesso ao projeto); o que deixou de valer é cancelado. Avisos só no horário comercial e só em chat privado. (#11)
- Status `ACCEPTED` e `CANCELLED` e tipo do aviso em `notifications`; timeout fica `UNKNOWN` sem reenvio e `429` respeita o `Retry-After`. (#11)
- Variáveis de prazos, horário comercial, escalonamento e do n8n (`NOTIFICATIONS_PROVIDER`, `N8N_WEBHOOK_URL`, `N8N_SERVICE_TOKEN`), migration `AddKindToNotifications` e `docs/notificacoes.md`. (#11)
- `GET /health/live` (sem dependências) e `GET /health/ready` (PostgreSQL, Redis e filas, com timeout por dependência), sem detalhe interno na resposta. (#15)
- Correlation ID, fila e job em todo log feito dentro de um job, inclusive no log de falha. (#15)
- `GET /metrics` no formato Prometheus, protegido pela variável nova `METRICS_TOKEN`: idade da última sincronização e repositórios desatualizados, jobs por fila e estado, falhas do GitHub e do envio de avisos, entregas e avisos por status. (#15)
- Runbook e alertas sugeridos em `docs/operacao.md`. (#15)
- Autenticação do n8n por token de serviço com a pessoa identificada pelo Telegram vinculado (`x-telegram-user-id`). (#13)
- Consultas `GET /api/projects`, `/api/projects/:projectId/pull-requests` (filtros por estado, autor e pendência), `/api/pull-requests/:id`, `/api/me/pending-actions` e a visão de gestão `/api/management/overdue-pending-actions`, com paginação de teto 100 e ordenação por lista branca. (#13)
- Administração em `/api/admin` para gerente e diretor: usuários, projetos, repositórios e vínculos, com auditoria de toda escrita e sincronização inicial do repositório cadastrado. (#13)
- Guia `docs/guias/consultas-e-paginacao.md`. (#13)
- Rotina diária de retenção na fila nova `maintenance`: entregas do GitHub, avisos, PRs fechados, pendências encerradas, auditoria e pedidos de vinculação vencidos, com prazos nas variáveis novas `RETENTION_*`. (#14)
- Rate limit do webhook do GitHub por IP real, com contagem no Redis compartilhada entre réplicas. (#14)
- Headers de segurança com Helmet (CSP `default-src 'none'`, HSTS, `no-referrer`). (#14)
- Teste que varre as rotas registradas: toda rota declara papéis, e as públicas ficam numa lista explícita. (#14)
- Threat model, retenção e rotação de segredos em `docs/seguranca.md`. (#14)
- Testes de aceitação de ponta a ponta: review pedida com aviso e lembrete únicos, changes requested e novo ciclo, conflito e `mergeable` desconhecido, PR mergeado, vínculo encerrado, webhook forjado ou repetido e visibilidade por papel. (#16)
- `docker-compose.prod.yml` com app, migrations controladas, PostgreSQL, Redis com senha e Nginx com HTTPS. (#16)
- Smoke da stack de produção no CI, com backup e restore testados num ambiente limpo. (#16)
- Guias de deploy, backup e restore (`docs/deploy.md`), release e rollback (`docs/release.md`) e piloto (`docs/piloto.md`). (#16)

### Changed

- Os logs mascaram chaves sensíveis (tokens, segredos, assinaturas, `authorization`, `payload`, `body`) em qualquer profundidade, não só nos caminhos conhecidos. (#14)
- O rate limit saiu do módulo de vinculação para o `RateLimitModule`, com um limite nomeado por grupo de rota. (#14)
- O healthcheck da imagem Docker usa `/health/live`. `/health` continua como liveness, e as respostas de health trazem só `status` e o status de cada dependência. (#15)
- Um único `tsconfig.json` para build, typecheck e testes, e um único `vitest.config.ts` com os projetos `unit` e `e2e`. (#27)
- O lint bloqueia imports com `../` (`no-restricted-imports`), e o README documenta o alias `@test/`. (#31)
- Fuso horário do processo na variável `TZ`, validada no boot, com padrão `America/Sao_Paulo`. (#32)

### Fixed

- No boot, a reidratação reenfileira também notificações `PENDING` e eventos `RECEIVED` cujo job já tinha esgotado as tentativas. Antes, o job com falha guardado no BullMQ bloqueava o novo, e o trabalho ficava parado para sempre. (#51)
- A administração responde `400`, e não `500`, quando recebe `null` num campo obrigatório. `githubUserId`, `githubLogin` e `mergeOwnerUserId` continuam aceitando `null` para limpar o valor. (#49)
- Depois de uma noite ou fim de semana saíam dois lembretes seguidos da mesma pendência. Agora o próximo lembrete conta `NOTIFICATION_REMINDER_HOURS` desde o último lembrete planejado. (#47)
- Depois de um `304` do GitHub, os check runs voltavam vazios: o cache de ETag guardava o corpo que a paginação altera. Isso escondia a pendência de merge enquanto os checks não mudavam. (#45)

### Removed

- Variáveis `GITHUB_API_URL`, `GITHUB_REQUEST_TIMEOUT_MS`, `POSTGRES_POOL_SIZE`, `QUEUE_JOB_ATTEMPTS`, `QUEUE_BACKOFF_DELAY_MS` e `*_CONCURRENCY`: os mesmos valores padrão viraram constantes no código. Se estiverem no `.env`, são ignoradas. (#32)

### Security

- O Nginx bloqueia `/metrics` em qualquer grafia (maiúsculas, barra final ou barras repetidas), não só no caminho exato. (#42)
- Imagem de runtime atualiza os pacotes do Alpine no build, para não herdar CVE já corrigida na base (ex.: busybox). (#25)
- O log HTTP deixa de registrar a query das URLs, que no callback do OAuth traz `code` e `state`. (#12)
