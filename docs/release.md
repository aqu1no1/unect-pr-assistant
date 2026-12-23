# Release e rollback

O release é manual, sai sempre da `main` e publica a imagem `ghcr.io/aqu1no1/unect-pr-assistant:X.Y.Z` pelo workflow **Manual Release**.

## Checklist de release

- [ ] CI da `main` verde, inclusive o smoke da stack de produção.
- [ ] Decisões que afetam a versão aprovadas em `docs/decisoes.md`, ou mantidas no default de propósito.
- [ ] PR de release com `version` no `package.json` e `[Unreleased]` virando `## [X.Y.Z] - AAAA-MM-DD` no changelog; seção `[Unreleased]` nova e vazia.
- [ ] Migrations novas lidas: reversíveis, sem lock longo em tabela grande, sem apagar coluna que a versão anterior ainda usa.
- [ ] Variáveis novas no `.env` do servidor antes do deploy.
- [ ] Merge do PR de release.
- [ ] **Actions → Manual Release → Run workflow** na `main`, com `vX.Y.Z`.
- [ ] Imagem publicada e GitHub Release criado com as notas.

## Checklist de deploy

- [ ] Backup feito na hora, antes do deploy ([deploy](deploy.md#backup)).
- [ ] `APP_IMAGE` trocado para a versão nova no `.env`.
- [ ] `docker compose -f docker-compose.prod.yml pull && docker compose -f docker-compose.prod.yml up -d --wait`.
- [ ] `/health/ready` em `200`.
- [ ] Um webhook real aparece em *Recent Deliveries* com `202`.
- [ ] `/api/me/pending-actions` responde pelo n8n.
- [ ] Nos 30 minutos seguintes: nenhum `error` novo no log, `unect_repository_stale` em zero, filas sem acumular ([operação](operacao.md)).

## Rollback

| Situação | O que fazer |
|---|---|
| App novo não sobe, migrations ok | Voltar `APP_IMAGE` para a versão anterior e `up -d --wait` |
| Migration falhou no meio | Cada migration roda na própria transação: o banco fica na última que passou. Voltar `APP_IMAGE` e subir |
| Versão nova rodando mal, migration compatível | Voltar `APP_IMAGE` e subir; a migration fica |
| Versão nova rodando mal, migration incompatível com a anterior | Reverter a migration com a imagem **nova**: `docker compose -f docker-compose.prod.yml run --rm migrate node node_modules/typeorm/cli.js migration:revert -d dist/database/data-source.js` (uma por vez), depois voltar `APP_IMAGE` |
| Dados corrompidos | [Restore](deploy.md#restore) do backup feito antes do deploy |

- Avisos que saíram entre o deploy e o rollback não voltam; o dedup impede que saiam de novo.
- Depois do rollback, abrir issue com o que falhou e a correção, e só então um release novo (`X.Y.Z+1`). Tag publicada não é reaproveitada.
