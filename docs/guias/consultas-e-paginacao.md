# Consultas, paginação e administração

O MVP não tem frontend. O n8n consome as consultas para os comandos do Telegram, e a gestão usa as rotas de `/api/admin`. Tudo passa pela política central de [autorização](autorizacao.md).

## Autenticação

Cada request do n8n leva duas coisas:

```http
Authorization: Bearer <BOT_BACKEND_SERVICE_TOKEN>
x-telegram-user-id: 123456789
```

- `ServiceUserGuard` (`src/auth/guards/service-user.guard.ts`) é o primeiro guard global. Ele confere o token em tempo constante e procura a pessoa pelo Telegram vinculado ([vinculação](vinculacao-telegram.md)).
- Token errado, Telegram ausente ou inválido, ou Telegram sem vínculo: `401`, sem dizer qual dos três.
- Sem `Authorization` não há usuário, e o `RolesGuard` nega a rota com papel.
- A pessoa é lida do banco em toda request. Inativar alguém corta o acesso na hora.

## Rotas de consulta

| Rota | Quem | O que devolve |
|---|---|---|
| `GET /api/projects` | todos | projetos visíveis, por nome |
| `GET /api/projects/:projectId/pull-requests` | quem vê o projeto | PRs com as pendências abertas |
| `GET /api/pull-requests/:id` | quem vê o projeto | um PR com as pendências abertas |
| `GET /api/me/pending-actions` | todos | minhas pendências abertas, mais antigas primeiro |
| `GET /api/management/overdue-pending-actions` | gerente e diretor | pendências que passaram do SLA |

Filtros de `pull-requests`:

| Parâmetro | Valores | Padrão |
|---|---|---|
| `state` | `OPEN`, `CLOSED`, `MERGED` | `OPEN` |
| `author` | login do GitHub | — |
| `pendingType` | `REVIEW`, `CHANGES`, `CONFLICT`, `FAILING_CHECKS`, `MERGE` | — |
| `sort` | `updatedAt`, `openedAt`, `number` | `updatedAt` |
| `direction` | `asc`, `desc` | `desc` |

A visão de gestão aceita `projectId` e `responsibleUserId`. "Vencida" é `pendingSince` mais o SLA do tipo em horas úteis, no mesmo calendário dos avisos ([notificações](../notificacoes.md)); a lista vem pela data de vencimento, mais antiga primeiro.

- O título do PR só aparece quando o projeto tem `expose_pr_title`; senão vem `null`. O link do GitHub vem sempre.
- PR ou projeto proibido responde `404` igual a um inexistente.

## Paginação

Toda listagem aceita `page` (a partir de 1) e `perPage` (padrão 20, teto 100) e responde:

```json
{ "data": [], "page": 1, "perPage": 20, "total": 0 }
```

- `perPage` acima de 100 vira 100; `page` ou `perPage` abaixo de 1 é `400`.
- O escopo do usuário entra na query **antes** de `take`, `skip` e da contagem. `total` conta só o que a pessoa pode ver.
- `take`/`skip` paginam entidades. `limit`/`offset` cortam linhas, e um join 1:N quebra a contagem.
- Toda ordenação termina com `id` como desempate, para a mesma linha não aparecer em duas páginas.
- As pendências de cada página de PRs vêm numa segunda query (`IN (:...ids)`), para o join 1:N não entrar na paginação.

Para uma lista longa sem "página N", use cursor pelo `id` (UUID v7 é ordenado pelo tempo): `WHERE id < :cursor ORDER BY id DESC`, pedindo `limit + 1` para saber se há próxima página.

## Ordenação e filtros com lista branca

Nome de coluna não pode ser parâmetro SQL. O TypeORM só escapa o `orderBy` quando reconhece a propriedade; qualquer outra string vai crua para o `ORDER BY`.

```ts
export const PULL_REQUEST_SORTABLE = {
	updatedAt: 'pr.githubUpdatedAt',
	openedAt: 'pr.openedAt',
	number: 'pr.number',
} as const;

@IsOptional()
@IsIn(Object.keys(PULL_REQUEST_SORTABLE))
sort: keyof typeof PULL_REQUEST_SORTABLE = 'updatedAt';
```

- O DTO recusa campo fora da lista com `400`; o service só lê `PULL_REQUEST_SORTABLE[query.sort]`.
- Valores sempre como parâmetro (`:state`, `IN (:...ids)`). O `%` do `LIKE` vai no valor, nunca no SQL.
- Filtro desconhecido é recusado pelo `forbidNonWhitelisted`.

## Administração

Todas as rotas de `/api/admin` são de gerente e diretor (decisão A4).

| Rota | Faz |
|---|---|
| `GET` / `POST /users`, `PATCH /users/:id` | lista, cria, altera; `status` ativa e inativa |
| `GET` / `POST /projects`, `PATCH /projects/:id` | lista, cria, altera; `status: ARCHIVED` arquiva |
| `GET` / `POST /projects/:projectId/repositories` | lista e cadastra repositório |
| `PATCH` / `DELETE /repositories/:id` | altera e remove repositório |
| `GET` / `POST /projects/:projectId/members` | lista vínculos ativos e vincula |
| `DELETE /projects/:projectId/members/:userId` | encerra o vínculo (não apaga) |

- Ninguém altera o próprio `role` nem o próprio `status`: `403`.
- Toda escrita grava `audit_logs` na mesma transação: quem fez, o quê, em qual recurso e quais campos mudaram (sem os valores pessoais).
- Duplicado (mesmo GitHub, mesmo repositório, vínculo já ativo) é `409`; referência que não existe é `400` ou `404`.
- O Telegram não é editável aqui: ele só muda pela [vinculação](vinculacao-telegram.md).
- Depois de cadastrar um repositório, a sincronização inicial é enfileirada. Se o Redis estiver fora, a próxima reconciliação faz o trabalho.

## Checklist de listagem nova

- [ ] Escopo do usuário na query (`scopeToProjects` ou `AccessPolicy.visibleProjects`)
- [ ] `PaginationQueryDto` com teto e `page >= 1`
- [ ] Ordenação e filtros por lista branca
- [ ] Desempate estável por `id`
- [ ] Teste negativo por papel, incluindo `total`
