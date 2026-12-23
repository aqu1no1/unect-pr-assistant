# Unect PR Assistant

Acompanha Pull Requests de repositórios autorizados, identifica quem precisa agir para cada PR avançar e avisa essa pessoa pelo Telegram via n8n.

> Status: em desenvolvimento (MVP). O roadmap está na issue [#1](https://github.com/aqu1no1/unect-pr-assistant/issues/1).

## Stack

| Camada | Tecnologia |
|---|---|
| Aplicação | NestJS 12, TypeScript (ESM) compilado com SWC, Node.js 24 |
| Banco | PostgreSQL 17 + TypeORM |
| Filas | Redis 8 + BullMQ |
| Integrações | GitHub App (REST/Octokit, somente leitura), n8n → Telegram |
| Qualidade | oxlint (lint), oxfmt (formatação), Vitest, Supertest |
| Entrega | Docker, GitHub Actions, GHCR |

## Pré-requisitos

- Node.js 24 (`.nvmrc`)
- PNPM 11 (`corepack enable`)
- Docker com Docker Compose

## Como rodar localmente

```bash
corepack enable
pnpm install
cp .env.example .env
docker compose up -d --wait
pnpm migration:run
pnpm start:dev
```

A API sobe em `http://localhost:3000`:

```bash
curl http://localhost:3000/health
```

`GET /health`, `GET /health/live`, `GET /health/ready`, `GET /metrics` e `POST /webhooks/github` ficam na raiz; as demais rotas ficam sob `/api`.

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|---|---|---|
| `NODE_ENV` | sim | `development`, `test` ou `production` |
| `PORT` | sim | Porta HTTP da API |
| `LOG_LEVEL` | não | `fatal`, `error`, `warn`, `info` (padrão), `debug`, `trace` ou `silent` |
| `TZ` | não | Fuso horário do processo, com nome IANA (padrão `America/Sao_Paulo`). `SAO_PAULO` não é um nome válido e impede o boot |
| `APP_PUBLIC_URL` | sim | Endereço público da API, com `https://` fora do desenvolvimento; monta o callback do OAuth |
| `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID` | sim | App ID e ID da instalação da GitHub App |
| `GITHUB_APP_PRIVATE_KEY` | sim | Chave privada da App (PEM, quebras de linha reais ou `\n`) |
| `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET` | sim | Client ID e client secret da App, para identificar a pessoa na vinculação do Telegram |
| `GITHUB_WEBHOOK_SECRET` | sim | Segredo do webhook da App, com pelo menos 16 caracteres |
| `GITHUB_READ_BRANCH_RULES` | não | `false` (padrão) ou `true`: lê as regras de branch |
| `GITHUB_RATE_LIMIT_RESERVE_RATIO` | não | Parte da cota do GitHub reservada aos webhooks, de 0 a 0.9 (padrão `0.1`) |
| `RECONCILE_INTERVAL_MINUTES` | não | Minutos entre reconciliações de PRs, de 1 a 1440 (padrão `15`) |
| `RETENTION_WEBHOOK_EVENTS_DAYS` | não | Dias que as entregas do GitHub ficam guardadas (padrão `30`) |
| `RETENTION_NOTIFICATIONS_DAYS` | não | Dias que os avisos ficam guardados (padrão `90`) |
| `RETENTION_CLOSED_PRS_DAYS` | não | Dias que PRs fechados e pendências encerradas ficam guardados (padrão `180`) |
| `RETENTION_AUDIT_LOGS_DAYS` | não | Dias que a auditoria fica guardada, de 30 a 3650 (padrão `365`) |
| `BOT_BACKEND_SERVICE_TOKEN` | sim | Token que o n8n usa para chamar a API, com pelo menos 32 caracteres (`openssl rand -hex 32`) |
| `TELEGRAM_LINK_TOKEN_TTL_MINUTES` | não | Validade do link de vinculação, de 1 a 60 minutos (padrão `10`) |
| `SLA_REVIEW_HOURS`, `SLA_CHANGES_HOURS`, `SLA_BLOCKER_HOURS`, `SLA_MERGE_HOURS` | não | Prazos em horas úteis para review, correção, conflito ou check falhando e merge (padrão `24`, `48`, `24` e `24`) |
| `NOTIFICATION_REMINDER_HOURS` | não | Intervalo mínimo entre lembretes da mesma pendência (padrão `24`) |
| `ESCALATION_HOURS` | não | Horas úteis em aberto até avisar a gestão (padrão `72`) |
| `BUSINESS_DAYS` | não | Dias úteis, de `0` (domingo) a `6` (sábado), separados por vírgula (padrão `1,2,3,4,5`) |
| `BUSINESS_HOURS_START`, `BUSINESS_HOURS_END` | não | Horário comercial no `TZ`, em `HH:MM` (padrão `09:00` e `18:00`); avisos só saem dentro dele |
| `NOTIFICATIONS_PROVIDER` | não | `mock` (padrão, CI e desenvolvimento) ou `n8n` (homologação e produção) |
| `N8N_WEBHOOK_URL` | sim, com `n8n` | Webhook do n8n que entrega o aviso no Telegram |
| `N8N_SERVICE_TOKEN` | sim, com `n8n` | Token que o sistema envia ao n8n, com pelo menos 32 caracteres e diferente de `BOT_BACKEND_SERVICE_TOKEN` |
| `POSTGRES_HOST` | sim | Host do PostgreSQL |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | sim | Credenciais e banco do PostgreSQL (o Compose usa as mesmas) |
| `POSTGRES_PORT` | não | Porta do PostgreSQL (padrão `5432`) |
| `METRICS_TOKEN` | não | Token para ler `GET /metrics`, com pelo menos 32 caracteres e diferente de `BOT_BACKEND_SERVICE_TOKEN`; sem ele o endpoint responde `404` |
| `QUEUES_ENABLED` | não | `true` (padrão) ou `false`: liga as filas e o Redis; `false` só fora de produção (testes) |
| `REDIS_HOST` | sim, com filas ligadas | Host do Redis |
| `REDIS_PORT` | não | Porta do Redis (padrão `6379`); o Compose publica nela em `127.0.0.1` |
| `REDIS_PASSWORD` | não | Senha do Redis |
| `REDIS_DB` | não | Banco lógico do Redis, de 0 a 15 (padrão `0`) |
| `REDIS_KEY_PREFIX` | não | Prefixo das chaves e filas no Redis, por ambiente (padrão `unect-pr-assistant`) |

Permissões da App, eventos de webhook e como gerar a chave: [docs/github-app.md](docs/github-app.md).

Só vira variável o que muda entre ambientes, é segredo ou é decisão de produto ([docs/decisoes.md](docs/decisoes.md)). Ajuste técnico igual em todo ambiente é constante, ao lado de quem usa:

| Constante | Valor | Arquivo |
|---|---|---|
| `GITHUB_API_URL` | `https://api.github.com` | `src/github/github-client.ts` |
| `GITHUB_REQUEST_TIMEOUT_MS` | 10 s | `src/github/github-client.ts` |
| `POOL_SIZE` | 10 conexões | `src/database/data-source-options.ts` |
| `JOB_RETRY_POLICY` | 5 tentativas, backoff a partir de 2 s | `src/queues/job-options.ts` |
| `GITHUB_EVENTS_CONCURRENCY`, `PR_SYNC_CONCURRENCY`, `NOTIFICATIONS_CONCURRENCY` | 5, 2 e 1 | processor de cada fila |
| `NOTIFICATIONS_RATE_LIMIT` | 1 aviso por segundo (decisão T4) | `src/notifications/notifications.processor.ts` |
| `N8N_REQUEST_TIMEOUT_MS` | 10 s | `src/notifications/providers/n8n-notification.provider.ts` |
| `DEPENDENCY_TIMEOUT_MS` | 1,5 s por dependência no readiness | `src/health/dependency-health.ts` |
| `NOTIFICATION_PLANNING_INTERVAL_MS` | 15 min | `src/notifications/notifications.scheduler.ts` |

O banco guarda datas em `timestamptz`, então o `TZ` não altera o que é gravado: ele vale para datas formatadas e para regras de horário.

A aplicação valida as variáveis no boot e não sobe se alguma obrigatória estiver ausente ou inválida. O `.env.example` só tem valores fictícios; o `.env` não é versionado.

## Scripts

| Script | O que faz |
|---|---|
| `pnpm start:dev` | API em modo watch |
| `pnpm build` | Compila para `dist/` |
| `pnpm start:prod` | Roda o build compilado |
| `pnpm lint` | oxlint com regras type-aware |
| `pnpm format` / `pnpm format:check` | oxfmt: formata / verifica a formatação |
| `pnpm typecheck` | Checagem de tipos sem emitir arquivos |
| `pnpm test` / `pnpm test:cov` | Testes unitários (`src/**/*.spec.ts`) |
| `pnpm test:e2e` | Testes e2e (`test/**/*.e2e-spec.ts`), com PostgreSQL no ar |
| `pnpm test:int` | Testes de integração com PostgreSQL e Redis reais (`test/**/*.int-spec.ts`) |
| `pnpm migration:create <Nome>` | Cria uma migration nova |
| `pnpm migration:run` / `migration:revert` / `migration:show` | Aplica as pendentes / desfaz a última / lista o estado |

Modelo, convenções de migration, retenção e deploy das migrations: [docs/database.md](docs/database.md).

Filas, workers, retry, lock e reidratação: [docs/guias/filas-e-redis.md](docs/guias/filas-e-redis.md).

## Estrutura

```
src/
  main.ts            bootstrap
  app.module.ts      módulos globais
  app.setup.ts       pipes, prefixo, limites e logger (usado também nos testes e2e)
  config/            validação das variáveis de ambiente
  logger/            configuração do Pino e mascaramento
  health/            GET /health
  auth/              papéis, guards globais e política central de acesso
  github/            leitura do GitHub como GitHub App (porta + adapter Octokit)
  database/          DataSource, módulo do TypeORM e migrations
  queues/            Redis, BullMQ, lock por recurso e reidratação das filas
  <domínio>/         entities e enums (users, projects, repositories, pull-requests, ...)
test/                testes e2e e de integração
docs/                especificação e decisões
```

### Imports

- Entre módulos, use o alias `@/` apontando para `src/`: `import { Environment } from '@/config/environment.enum.js';`.
- Dentro do mesmo módulo (mesma pasta ou subpastas), use caminho relativo: `import { HealthController } from './health.controller.js';`.
- Em `test/`, use o alias `@test/` para os helpers de outra pasta: `import { createTestDataSource } from '@test/database/test-database.js';`. O código de `src/` não importa de `test/`.
- Nunca use `../` para sair da pasta: troque por `@/` ou `@test/`. O `pnpm lint` bloqueia (`no-restricted-imports`).
- Como o projeto é ESM, o import termina em `.js` mesmo apontando para um arquivo `.ts`.

Os aliases são declarados em `paths` no `tsconfig.json`. O build usa o SWC do Nest (`nest-cli.json`, com typecheck do `tsc`), que reescreve `@/` para caminhos relativos no `dist`, inclusive em `pnpm start:dev`. O Vitest resolve os aliases pelo `resolve.tsconfigPaths`.

## Imagem Docker

O `Dockerfile` é organizado para que o deploy reaproveite o máximo de cache:

| Estágio | Depende de | Muda quando |
|---|---|---|
| `pnpm` | `PNPM_VERSION` | a versão do pnpm muda |
| `store` | `pnpm-lock.yaml` | alguma dependência muda |
| `manifest` | `package.json` sem o campo `version` | scripts ou dependências mudam (bump de versão não invalida) |
| `prod-deps` / `build` | `store` + `manifest` (em paralelo) / + `src` | dependências / código |
| `runtime` | `node_modules` de produção + `dist` | código ou dependências de produção |

- Deploy que muda só código ou só a versão reaproveita as dependências e leva poucos segundos.
- A imagem final tem só `node`, as dependências de produção e o `dist`; sem npm, npx, corepack ou pnpm, rodando como `node`.
- No CI e no release, o build usa o cache de camadas do GitHub Actions (`scope=image`), então o release reaproveita o que o CI da `main` já construiu.
- `ARG PNPM_VERSION` precisa ser igual ao `packageManager` do `package.json`; o CI confere.

```bash
docker build -t unect-pr-assistant .
docker run --rm -p 127.0.0.1:3000:3000 unect-pr-assistant
```

## Fluxo de trabalho

1. Cada issue vira uma branch a partir da `main` atualizada e um PR que a fecha.
2. Todo PR adiciona uma linha em `[Unreleased]` no [`CHANGELOG.md`](CHANGELOG.md), salvo com a label `skip-changelog`.
3. O CI precisa estar verde: lint, formatação, typecheck, testes, build, secret scan, scan da imagem e changelog.

## Release

O release é manual e sai sempre da `main`:

1. Abrir um PR que atualiza `version` no `package.json` e transforma `[Unreleased]` em `## [X.Y.Z] - AAAA-MM-DD` no changelog.
2. Depois do merge: **Actions → Manual Release → Run workflow** na `main`, com a versão `vX.Y.Z`.
3. O workflow valida versão, changelog e tag, roda o CI, publica `ghcr.io/aqu1no1/unect-pr-assistant:X.Y.Z` e cria o GitHub Release com as notas do changelog.

Checklists de release, deploy e rollback em [`docs/release.md`](docs/release.md); servidor, backup e restore em [`docs/deploy.md`](docs/deploy.md).

## Documentação

- [Especificação do MVP](docs/especificacao-mvp.md)
- [Ciclo da request](docs/guias/ciclo-da-request.md)
- [Autorização](docs/guias/autorizacao.md)
- [Guia: filas e Redis](docs/guias/filas-e-redis.md)
- [Guia: webhook do GitHub](docs/guias/webhooks.md)
- [Guia: rotinas periódicas](docs/guias/rotinas-periodicas.md)
- [Guia: vinculação GitHub ↔ Telegram](docs/guias/vinculacao-telegram.md)
- [Guia: eventos e transações](docs/guias/eventos-e-transacoes.md)
- [Guia: consultas, paginação e administração](docs/guias/consultas-e-paginacao.md)
- [Notificações](docs/notificacoes.md)
- [Operação: health, métricas e runbook](docs/operacao.md)
- [Segurança: threat model, retenção e rotação de segredos](docs/seguranca.md)
- [Deploy: Compose de produção, backup e restore](docs/deploy.md)
- [Release e rollback](docs/release.md)
- [Piloto](docs/piloto.md)
