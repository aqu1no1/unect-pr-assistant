# Ciclo da request

Como uma requisição HTTP atravessa o NestJS neste projeto e em que peça cada tipo de regra deve morar.

## Ordem de execução

```
middlewares → guards → interceptors (entrada) → pipes → controller → service
            ← interceptors (saída) ← exception filters (só se algo lançou erro)
```

Decorators de parâmetro (`@Param()`, `@Query()`, `@CurrentUser()`) são resolvidos junto com os pipes, depois de todos os guards.

## Quando usar cada peça

| Peça | Sabe qual handler vai rodar? | Uso neste projeto |
|---|---|---|
| Middleware | Não | parse do body, raw body do webhook, request id |
| Guard | Sim, lê metadata com `Reflector` | autenticação, papel, acesso ao projeto, rate limit |
| Interceptor | Sim | log de erro, serialização, timeout |
| Pipe | Só o valor do parâmetro | validar DTO, `ParseUUIDPipe` |
| Filter | Recebe a exceção | formato único de erro |

- **"Pode ou não pode" é sempre guard.** Middleware não lê `@Roles()` nem `@Public()`, e interceptor roda tarde demais: os pipes e o handler já teriam executado.
- **Pipe valida formato, service valida regra de negócio.** O DTO garante que o campo é um UUID; quem decide se o vínculo está ativo é a política de acesso.
- **Middleware não decide acesso.** Ele só prepara a request (body, request id). O limite de body (`JSON_BODY_LIMIT`) responde `413` antes de qualquer guard.

## Guards globais

Os guards de acesso são registrados com `APP_GUARD` em `src/auth/auth.module.ts`. Assim eles recebem injeção de dependência (o `ProjectAccessGuard` usa a `AccessPolicy`), o que `app.useGlobalGuards()` no `main.ts` não permite.

A ordem dos providers é a ordem de execução:

```ts
providers: [
	AccessPolicy,
	{ provide: APP_GUARD, useClass: RolesGuard },
	{ provide: APP_GUARD, useClass: ProjectAccessGuard },
],
```

O guard que autentica o usuário final (#12, #13) entra **antes** do `RolesGuard`, no mesmo módulo, e é ele que preenche `request.user`.

## O que já roda hoje

| Etapa | Onde | O que faz |
|---|---|---|
| Middleware | `app.setup.ts`, `pino-http` | body JSON com limite, request id, log da request |
| Guard | `RolesGuard` | nega rota sem `@Public()` nem `@Roles()`; exige usuário ativo com papel permitido |
| Guard | `ProjectAccessGuard` | resolve o recurso pelo registro persistido e consulta a `AccessPolicy` |
| Pipe | `ValidationPipe` global | `whitelist`, `forbidNonWhitelisted`, `transform` |

Veja [autorizacao.md](autorizacao.md) para papéis, política central e o checklist de rota nova.
