# Changelog

Todas as alterações relevantes deste projeto são documentadas aqui.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o versionamento segue [Semantic Versioning](https://semver.org/lang/pt-BR/spec/v2.0.0.html).

Todo PR adiciona uma linha em `[Unreleased]` na seção adequada (`Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`). PRs sem impacto para quem usa ou opera o sistema podem usar a label `skip-changelog`. No release, `[Unreleased]` vira uma seção datada `## [X.Y.Z] - AAAA-MM-DD`.

## [Unreleased]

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

### Changed

- Um único `tsconfig.json` para build, typecheck e testes, e um único `vitest.config.ts` com os projetos `unit` e `e2e`. (#27)

### Security

- Imagem de runtime atualiza os pacotes do Alpine no build, para não herdar CVE já corrigida na base (ex.: busybox). (#25)
