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

### Changed

- Um único `tsconfig.json` para build, typecheck e testes, e um único `vitest.config.ts` com os projetos `unit` e `e2e`. (#27)

### Security

- Imagem de runtime atualiza os pacotes do Alpine no build, para não herdar CVE já corrigida na base (ex.: busybox). (#25)
