# Autorização

O acesso depende de duas coisas ao mesmo tempo: o **papel** da pessoa e o **vínculo ativo** com o projeto. Tudo fica em `src/auth/`, e nenhuma rota, consulta, comando do bot ou worker reimplementa a regra.

## Papéis

| Papel | Quem é | Acesso |
|---|---|---|
| `MEMBER` | assessor | só projetos com vínculo ativo (`project_members.status = 'ACTIVE'`) |
| `DEVELOPMENT_MANAGER` | gerente | todos os projetos ativos, leitura de gestão e administração |
| `PROJECT_DIRECTOR` | diretor | todos os projetos ativos, leitura de gestão e administração |

Fonte: decisões A1 a A7 em [`docs/decisoes.md`](../decisoes.md). Gerente e diretor estão em `GLOBAL_ROLES` (`src/auth/global-roles.ts`). Ninguém altera o próprio papel (A4); essa regra é aplicada pelas rotas de administração ([consultas e administração](consultas-e-paginacao.md#administração)).

Regras que valem para todos os papéis:

- Usuário `INACTIVE` é negado em toda rota com papel e não recebe aviso.
- Projeto `ARCHIVED` não aparece para ninguém nas consultas da política.
- Encerrar o vínculo ou inativar o usuário corta consultas e avisos na hora (A6): a política lê `users`, `projects` e `project_members` do banco em cada pergunta, sem cache.

## Peças

| Peça | Arquivo | Papel |
|---|---|---|
| `@Public()` | `decorators/public.decorator.ts` | marca rota sem autenticação (ex.: `GET /health`) |
| `@Roles([...])` | `decorators/roles.decorator.ts` | papéis aceitos na rota; método sobrepõe a classe |
| `@ProjectAccess({ resource, param })` | `decorators/project-access.decorator.ts` | diz qual parâmetro identifica o recurso de projeto |
| `@CurrentUser()` | `decorators/current-user.decorator.ts` | entrega o `AuthenticatedUser` que a autenticação colocou na request |
| `ServiceUserGuard` | `guards/service-user.guard.ts` | autentica o n8n e identifica a pessoa pelo Telegram vinculado |
| `RolesGuard` | `guards/roles.guard.ts` | nega por padrão (A7), exige usuário ativo e papel |
| `ProjectAccessGuard` | `guards/project-access.guard.ts` | chama a `AccessPolicy` com o recurso da rota |
| `AccessPolicy` | `access-policy.service.ts` | política central |
| `scopeToProjects()` | `project-scope.ts` | filtro de escopo dentro da query |

### Nega por padrão

```ts
@Roles(ALL_ROLES)
@ProjectAccess({ resource: ProjectResource.PULL_REQUEST, param: 'id' })
@Get('pull-requests/:id')
show(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {}
```

- Rota sem `@Public()` e sem `@Roles()` responde `403`, inclusive para gerente e diretor.
- Rota com `@Roles()` sem usuário na request responde `401`.
- `@CurrentUser()` não substitui guard: ele só lê o que a autenticação preencheu.

## Política central (`AccessPolicy`)

| Pergunta | Método |
|---|---|
| Posso ver o projeto X? | `canAccessProject(user, projectId)` |
| Posso ver este repositório, PR ou pendência? | `canAccess(user, resource, id)` / `assertCanAccess(...)` |
| Quais projetos posso ver? | `visibleProjects(user)` (query builder para paginar e contar) e `visibleProjectIds(user)` |
| Esta pessoa pode receber aviso da pendência Y? | `canReceivePendingActionNotice(userId, pendingActionId)` |
| Este aviso ainda pode ser enviado? | `canDeliverNotification(notificationId)` |

- **O projeto sai do registro persistido.** Para PR o caminho é `pull_requests → repositories → projects`; para pendência, `pending_actions → pull_requests → repositories → projects`. Nunca use um `projectId` enviado pelo cliente para autorizar um PR ou uma pendência.
- **Proibido responde igual a inexistente.** `assertCanAccess` lança a mesma `NotFoundException` para recurso de outro projeto, recurso que não existe e ID que nem é UUID. O `ProjectAccessGuard` roda antes do `ParseUUIDPipe`, então o ID malformado também vira `404`.
- **Papel e status vêm do banco.** A condição de acesso confere `users.status` e `users.role` na mesma query; um gestor rebaixado ou inativado perde a visão global na hora, mesmo que a request ainda carregue o papel antigo.

### Revalidação nos workers

O vínculo pode ter sido encerrado depois que o job foi criado. Antes de enviar qualquer aviso, o worker pergunta de novo:

```ts
if (!(await this.policy.canDeliverNotification(notification.id))) {
	return;
}
```

`canDeliverNotification` resolve destinatário e projeto pelo próprio registro da notificação e responde `false` para usuário inativo, vínculo encerrado, projeto arquivado ou notificação inexistente.

## Escopo dentro da query

Listagem e contagem filtram no SQL, nunca em memória depois:

```ts
const qb = this.pullRequests.createQueryBuilder('pr').innerJoin('pr.repository', 'repository');
scopeToProjects(qb, 'repository.project_id', user);

const [data, total] = await qb.orderBy('pr.id', 'ASC').take(perPage).skip((page - 1) * perPage).getManyAndCount();
```

- O filtro entra **antes** de `take`, `skip` e `getCount`, então paginação e `total` já saem filtrados.
- A coluna do projeto é escrita pelo desenvolvedor (`alias.coluna`) e validada por formato; valores (`user.id`, status, papéis) vão sempre como parâmetro.
- `projectAccessCondition(projectColumn, userColumn)` monta a mesma condição quando o usuário também vem de uma coluna (ex.: `notification.recipient_user_id`).

## Checklist de rota nova

- [ ] Tem `@Public()` ou `@Roles(...)` explícito
- [ ] Recurso de projeto passa pela política central (`@ProjectAccess` ou `AccessPolicy`)
- [ ] Listagem filtra o escopo na query (`scopeToProjects`)
- [ ] Proibido responde igual a inexistente
- [ ] Teste negativo para cada papel

Os testes de referência estão em `test/auth/access-policy.int-spec.ts` e `test/auth/authorization.int-spec.ts`.
