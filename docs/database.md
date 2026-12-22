# Banco de dados

PostgreSQL 17 com TypeORM. O schema **só muda por migration**: a entity descreve como o código lê a tabela, e a migration é quem cria e altera. As duas precisam bater, e um teste de integração falha se não baterem. `synchronize` fica desligado em todos os ambientes.

## Onde fica cada coisa

| Item | Caminho |
|---|---|
| Opções do DataSource (aplicação e CLI) | `src/database/data-source-options.ts` |
| DataSource da CLI do TypeORM | `src/database/data-source.ts` |
| Módulo do Nest | `src/database/database.module.ts` |
| Lista de entities | `src/database/entities.ts` |
| Migrations | `src/database/migrations/<timestamp>-<Nome>.ts` |
| Entities e enums | `src/<domínio>/entities/*.entity.ts`, `src/<domínio>/enums/*.enum.ts` |
| Testes de integração | `test/database/*.int-spec.ts` |

A aplicação e a CLI montam as opções pela mesma função, `createDataSourceOptions`. A aplicação abre um único pool, pelo `TypeOrmModule`. A CLI só abre o dela quando roda um comando.

## Conexão

| Variável | Obrigatória | Padrão |
|---|---|---|
| `POSTGRES_HOST` | sim | — |
| `POSTGRES_PORT` | não | `5432` |
| `POSTGRES_USER` | sim | — |
| `POSTGRES_PASSWORD` | sim | — |
| `POSTGRES_DB` | sim | — |

O pool tem tamanho fixo, na constante `POOL_SIZE` de `src/database/data-source-options.ts`.

As variáveis são validadas no boot junto com as demais. A CLI de migrations e os testes de integração validam só essas variáveis (`validateDatabaseEnv`), então rodar migrations não exige as credenciais da GitHub App.

## Modelo

```mermaid
erDiagram
    users ||--o{ project_members : "participa"
    projects ||--o{ project_members : "tem"
    projects ||--o{ repositories : "agrupa"
    repositories ||--o{ pull_requests : "recebe"
    repositories |o--o{ webhook_events : "origina"
    pull_requests ||--o{ reviews : "recebe"
    pull_requests ||--o{ pending_actions : "gera"
    users |o--o{ pending_actions : "responde por"
    pending_actions ||--o{ notifications : "dispara"
    users ||--o{ notifications : "recebe"
    users |o--o{ audit_logs : "executa"
    users |o--o{ account_link_requests : "confirma"
```

| Tabela | Guarda | Unicidade | Ao apagar o pai |
|---|---|---|---|
| `users` | Nome, papel (`MEMBER`, `DEVELOPMENT_MANAGER`, `PROJECT_DIRECTOR`), status, ID e login do GitHub, ID do Telegram | `github_user_id`, `telegram_user_id` | — |
| `projects` | Nome, status (`ACTIVE`, `ARCHIVED`) e a configuração das decisões M1, R1, R2 e T3: aprovações mínimas (1 a 10, padrão 1), responsável fixo pelo merge (vazio = autor do PR), aviso de review pedida a time (desligado) e título do PR nas mensagens (desligado) | `name` | Responsável pelo merge apagado: `SET NULL`, e o merge volta para o autor |
| `project_members` | Vínculo usuário ↔ projeto, status (`ACTIVE`, `ENDED`), início e fim | Um vínculo `ACTIVE` por usuário e projeto | Projeto ou usuário apagado: `CASCADE` |
| `repositories` | ID do repositório e da instalação no GitHub, nome completo, última reconciliação completa (`last_synced_at`), desde quando está desatualizado (`stale_since`) e os checks obrigatórios da decisão M2 (até 50; lista vazia = todos os checks do commit) | `github_repository_id` | Projeto com repositório não pode ser apagado: `RESTRICT` |
| `pull_requests` | Número, título, autor, estado, draft, `head_sha`, mergeable, datas, `last_synced_at` e `github_updated_at` (data do GitHub, para recusar dado mais antigo) | `repository_id` + `number` | Repositório apagado: `CASCADE` |
| `reviews` | Estado da review de cada revisor por PR e ciclo, `commit_id`, data | `pull_request_id` + `reviewer_github_user_id` + `cycle` | PR apagado: `CASCADE` |
| `pending_actions` | Pendência: PR, responsável (usuário ou time do GitHub, com o usuário interno quando cadastrado), tipo, ciclo, desde quando, status | `dedup_key` | PR apagado: `CASCADE`; usuário apagado: `SET NULL` |
| `notifications` | Aviso enviado ou tentado: pendência, destinatário, status, tentativas, código do último erro | `dedup_key` | Pendência ou destinatário apagado: `CASCADE` |
| `webhook_events` | Entrega do GitHub: `delivery_id`, evento, ação, repositório, número do PR, `head_sha`, status, datas | `delivery_id` | Repositório apagado: `SET NULL` |
| `audit_logs` | Quem fez o quê, em qual recurso, quando, com metadados sanitizados | — | Usuário apagado: `SET NULL` (o registro fica) |
| `account_link_requests` | Pedido de vinculação do Telegram: `telegram_user_id`, hash do `state` e da confirmação, usuário identificado, validade e uso | `telegram_user_id`, `state_hash`, `confirmation_hash` | Usuário apagado: `CASCADE` |

Os IDs do GitHub e do Telegram ficam em `bigint` e chegam ao TypeScript como `string`. Eles passam de 2⁵³, e como `number` perderiam precisão.

### O que nunca é gravado

Payload completo de webhook, diff, código, comentários, logs de CI e tokens OAuth (decisão D6). Fora `audit_logs.metadata`, o schema não tem coluna `text`, `json` ou `varchar` acima de 256 caracteres, e um teste de integração falha se aparecer uma. `audit_logs.metadata` só recebe metadados já sanitizados.

## Retenção

Os prazos seguem as decisões D1 a D4 de [decisoes.md](decisoes.md). A limpeza automática entra com a issue de operação. Os índices em `created_at` e `closed_at` já estão aí para ela.

| Tabela | Retenção | Coluna de referência |
|---|---|---|
| `webhook_events` | 30 dias | `created_at` |
| `notifications` | 90 dias | `created_at` |
| `pull_requests`, `reviews`, `pending_actions` | 180 dias após o fechamento do PR | `pull_requests.closed_at` (reviews e pendências saem junto, por `CASCADE`) |
| `audit_logs` | 1 ano | `created_at` |
| `account_link_requests` | Até o uso ou a expiração (decisão D5). Os expirados saem no próximo pedido de vinculação | `expires_at` |
| `users`, `projects`, `project_members`, `repositories` | Enquanto existirem. Usuário sai por inativação, e vínculo por encerramento | — |

## Comandos

| Comando | O que faz |
|---|---|
| `pnpm migration:create NomeDaMigracao` | Gera `src/database/migrations/<timestamp>-NomeDaMigracao.ts` |
| `pnpm migration:run` | Compila e aplica as pendentes |
| `pnpm migration:revert` | Compila e desfaz a **última** (roda o `down`) |
| `pnpm migration:show` | Compila e lista `[X]` aplicadas e `[ ]` pendentes |
| `pnpm test:int` | Testes de integração contra o PostgreSQL |

`pnpm migration:create` chama o `typeorm migration:create` da própria CLI, que gera o timestamp e o nome da classe, e depois formata o arquivo com o oxfmt. Os comandos de run, revert e show compilam antes e rodam a CLI do TypeORM (`pnpm typeorm`) sobre `dist/`, com as variáveis do `.env`.

O nome segue o padrão verbo + alvo (ver Convenções), conferido na revisão. **Toda migration é criada por esse comando**, porque o timestamp define a ordem, e um timestamp inventado pode fazer a migration rodar antes de outra da qual ela depende.

Os testes de integração usam o banco `<POSTGRES_DB>_test`, apagado e recriado a cada execução. O banco de desenvolvimento não é tocado.

## Deploy

As migrations rodam como **passo único antes de a nova versão subir**, a partir da própria imagem e sem pnpm. Elas não rodam a cada réplica que inicia:

```bash
docker run --rm --env-file .env ghcr.io/aqu1no1/unect-pr-assistant:<versão> \
  node node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js
```

O deploy só sobe a versão nova se esse passo terminar sem erro. Cada migration roda na própria transação (`migrationsTransactionMode: 'each'`). No PostgreSQL o DDL é transacional, então uma migration que falha não deixa nada aplicado pela metade. As anteriores continuam aplicadas.

O CI roda o mesmo comando sobre a imagem gerada, contra um PostgreSQL vazio.

## Convenções

- **Nome**: verbo + alvo em PascalCase (`Create`, `Add`, `Alter`, `Drop`, `Rename`, `Backfill`). A classe é o nome mais o timestamp (`CreateUsersTable1797536446632`).
- **API do `queryRunner` primeiro** (`createTable`, `addColumn`, `createIndex`, `createForeignKey`). SQL cru só onde a API não cobre, e sempre parametrizado (`$1`), nunca com valores interpolados.
- **Tabelas** em snake_case no plural e **colunas** em snake_case. A entity mapeia para camelCase com `@Column({ name: 'github_user_id' })`.
- **Constraints sempre nomeadas**: `PK_<tabela>`, `FK_<tabela>_<referência>`, `IDX_<tabela>_<colunas>`, `UQ_<tabela>_<colunas>`, `CHK_<tabela>_<coluna>`. Sem nome, o `down` depende de descobrir o hash gerado. Um teste de integração confere o padrão em todas.
- **Tipos padrão**:

  | Dado | Tipo |
  |---|---|
  | ID (PK) | `uuid`, UUID v7 gerado na aplicação |
  | FK para outra tabela | `uuid` |
  | ID do GitHub ou do Telegram | `bigint` (`string` no TypeScript) |
  | Status e tipos | `varchar` + `CHECK` nomeado, valores em MAIÚSCULAS, com o enum TypeScript correspondente |
  | Datas | `timestamptz`; `created_at` e `updated_at` com `default now()` |
  | Booleano | `boolean` com default explícito |
  | Metadados livres e sanitizados | `jsonb` |

- **FK**: `CASCADE` quando o filho não faz sentido sem o pai, `SET NULL` em relação opcional e `RESTRICT` para impedir apagar o pai que ainda tem filhos.
- **CHECK com coluna que aceita `NULL`**: no PostgreSQL, uma comparação com `NULL` não é falsa, e o CHECK deixa passar. Escreva `"coluna" IS NOT NULL AND ...` quando o valor for obrigatório naquele caso.
- **O `down` desfaz na ordem inversa**: FK antes do índice, índice antes da coluna, coluna antes da tabela. `down` irreversível ou com perda de dados é registrado neste arquivo, na seção abaixo, e não em comentário.
- **Mudança de modelo com dados**: expand → migrate → contract, em migrations separadas. Primeiro a coluna nova, nullable. Depois o backfill, parametrizado e idempotente. Depois o `NOT NULL`. A coluna antiga só sai quando o código parar de lê-la.
- **Migration já aplicada nunca é editada**: crie outra.
- **Migration não importa código da aplicação** (serviços, enums). Ela é uma foto no tempo: copie para dentro dela a constante mínima de que precisa.

## Receita: criar uma migration

1. Crie ou altere a entity e o enum TypeScript.
2. `pnpm migration:create AddXToY`.
3. Escreva o `up` com a API do `queryRunner`, dando nome a toda constraint.
4. Escreva o `down`, desfazendo na ordem inversa.
5. Se mexer em dados: query parametrizada, idempotente e em lotes se houver muitas linhas.
6. `pnpm migration:run`, depois `pnpm migration:revert` e `pnpm migration:run` de novo.
7. `pnpm migration:show` para conferir.
8. `pnpm test:int`: ele falha se a entity e a migration divergirem.

## Checklist de revisão de migration

- [ ] Criada com `pnpm migration:create`
- [ ] Nome verbo + alvo, PascalCase
- [ ] API do `queryRunner`; SQL cru só onde precisa, parametrizado
- [ ] FKs, índices, únicos e checks com nome
- [ ] Coluna `NOT NULL` em tabela com dados: nullable → backfill → `NOT NULL`
- [ ] Dados: parametrizado, idempotente, em lotes se for muita linha
- [ ] `down` na ordem inversa, ou perda documentada
- [ ] Entity e enum TypeScript atualizados
- [ ] Testado `run → revert → run`

## Downs com perda de dados

| Migration | O que se perde no `down` |
|---|---|
| Todas as `Create*Table` iniciais | A tabela inteira e os dados dela. Use só em ambiente sem dados que importem |
| `AddPullRequestTargetToWebhookEvents` | O PR de origem das entregas (repositório, número e `head_sha`) e o `github_updated_at` dos PRs. Entrega ainda `RECEIVED` seria ignorada depois de um novo `up` |
| `AddSyncStatusToRepositories` | `last_synced_at` e `stale_since` dos repositórios. A próxima reconciliação preenche de novo |
| `CreateAccountLinkRequestsTable` | Os pedidos de vinculação em andamento: a pessoa precisa pedir outro link. Os vínculos já feitos ficam em `users` |
| `AddKindToNotifications` | O tipo de cada aviso (aviso, lembrete ou escalonamento). `ACCEPTED` vira `SENT` e `CANCELLED` vira `FAILED` |
