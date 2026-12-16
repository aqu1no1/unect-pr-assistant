# Unect PR Assistant

Acompanha Pull Requests de repositórios autorizados, identifica quem precisa agir para cada PR avançar e avisa essa pessoa pelo Telegram via n8n.

> Status: em desenvolvimento (MVP). O roadmap está na issue [#1](https://github.com/aqu1no1/unect-pr-assistant/issues/1).

## Stack

| Camada | Tecnologia |
|---|---|
| Aplicação | NestJS 12, TypeScript (ESM), Node.js 24 |
| Banco | PostgreSQL 17 + TypeORM |
| Filas | Redis 8 + BullMQ |
| Integrações | GitHub App (REST/Octokit, somente leitura), n8n → Telegram |
| Qualidade | oxlint, Prettier, Vitest, Supertest |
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
pnpm start:dev
```

A API sobe em `http://localhost:3000`:

```bash
curl http://localhost:3000/health
```

`GET /health` fica na raiz; as demais rotas ficam sob `/api`.

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
|---|---|---|
| `NODE_ENV` | sim | `development`, `test` ou `production` |
| `PORT` | sim | Porta HTTP da API |
| `LOG_LEVEL` | não | `fatal`, `error`, `warn`, `info` (padrão), `debug`, `trace` ou `silent` |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | sim (Compose) | Credenciais do PostgreSQL local |
| `POSTGRES_PORT`, `REDIS_PORT` | não | Portas locais publicadas em `127.0.0.1` |

A aplicação valida as variáveis no boot e não sobe se alguma obrigatória estiver ausente ou inválida. O `.env.example` só tem valores fictícios; o `.env` não é versionado.

## Scripts

| Script | O que faz |
|---|---|
| `pnpm start:dev` | API em modo watch |
| `pnpm build` | Compila para `dist/` |
| `pnpm start:prod` | Roda o build compilado |
| `pnpm lint` | oxlint com regras type-aware |
| `pnpm format` / `pnpm format:check` | Formata / verifica a formatação |
| `pnpm typecheck` | Checagem de tipos sem emitir arquivos |
| `pnpm test` / `pnpm test:cov` | Testes unitários (`src/**/*.spec.ts`) |
| `pnpm test:e2e` | Testes e2e (`test/**/*.e2e-spec.ts`) |

## Estrutura

```
src/
  main.ts            bootstrap
  app.module.ts      módulos globais
  app.setup.ts       pipes, prefixo, limites e logger (usado também nos testes e2e)
  config/            validação das variáveis de ambiente
  logger/            configuração do Pino e mascaramento
  health/            GET /health
test/                testes e2e
docs/                especificação e decisões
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

## Documentação

- [Especificação do MVP](docs/especificacao-mvp.md)
