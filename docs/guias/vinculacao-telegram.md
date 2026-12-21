# Vinculação GitHub ↔ Telegram

Username digitado não prova nada. Aqui a prova vem dos dois lados: o Telegram diz quem falou com o bot, e o OAuth do GitHub diz quem é o dono da conta.

## Fluxo

1. A pessoa manda `/vincular`. O n8n chama `POST /api/telegram-links` com o ID do Telegram e responde com o link.
2. A pessoa abre o link e autoriza no GitHub.
3. O GitHub volta para `GET /api/telegram-links/callback`. O sistema gasta o link, identifica a conta e confere se é um usuário interno ativo e sem vínculo.
4. A página mostra a conta do GitHub e o ID do Telegram. **O vínculo só é gravado quando a pessoa confirma** (`POST /api/telegram-links/confirm`).

### Por que a confirmação

O link pode ser encaminhado. Sem ela, bastaria mandar o próprio link a um colega: um clique dele ligaria a conta GitHub dele ao Telegram de quem enviou. O token da confirmação nasce no callback, então quem enviou o link não o conhece e não consegue confirmar pela vítima. O ID do Telegram também deve aparecer na resposta do bot ao `/vincular`, para a pessoa comparar.

## Contrato com o n8n

Autenticação: `Authorization: Bearer <BOT_BACKEND_SERVICE_TOKEN>` (decisão T5).

| Comando | Chamada | Resposta |
|---|---|---|
| `/vincular` | `POST /api/telegram-links` com `{ "telegramUserId": "123456789" }` | `201` com `url` e `expiresAt`; `409` com `code: ALREADY_LINKED` |
| `/desvincular` | `DELETE /api/telegram-links/123456789` | `204`; `404` se não há vínculo |

- O ID vai como **texto**, e vem sempre de `message.from.id` do Telegram, nunca do que a pessoa digitou.
- Responda só em conversa privada: o link é pessoal.
- `401` é token errado, `400` é ID inválido e `429` é excesso de pedidos.

## Regras

| Regra | Como |
|---|---|
| Uso único | `UPDATE` que só marca `consumed_at` se ainda estiver vazio e dentro do prazo |
| Prazo | `TELEGRAM_LINK_TOKEN_TTL_MINUTES` (decisão D5), do início até a confirmação |
| Um link por pessoa | Pedir outro invalida o anterior |
| Banco sem segredo | Só o SHA-256 do `state` e do token de confirmação |
| Token OAuth | Usado para ler o ID e o login, e descartado |
| Vínculo existente | Nunca é trocado: precisa de `/desvincular` antes |
| Limite | 10 por minuto por rota: por ID do Telegram nas rotas do n8n, por IP no callback e na confirmação |

A contagem do limite fica no Redis e vale para todas as réplicas. O IP real vem do Nginx (`TRUSTED_PROXY_HOPS` em `src/app.setup.ts`, 1 proxy). Mudar o número de proxies exige mudar a constante.

O log HTTP nunca registra a query das URLs, porque a do callback traz `code` e `state`.

## Auditoria

`audit_logs.action` recebe `TELEGRAM_LINKED`, `TELEGRAM_UNLINKED` ou `TELEGRAM_LINK_REFUSED`. A recusa traz o motivo em `metadata.reason`:

| Motivo | Quando |
|---|---|
| `INVALID_STATE` | Link ausente, adulterado, já usado ou substituído |
| `EXPIRED` | Passou do prazo |
| `DENIED` | A pessoa cancelou no GitHub |
| `GITHUB_UNAVAILABLE` | O GitHub falhou ou recusou o `code` |
| `UNKNOWN_USER` | Conta GitHub não cadastrada |
| `INACTIVE_USER` | Usuário inativo |
| `ALREADY_LINKED` | Uma das contas já tem vínculo |

A página usa a mesma mensagem para conta desconhecida e inativa.
