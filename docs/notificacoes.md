# Notificações

O sistema avisa no Telegram, via n8n, quem precisa agir numa pendência. O n8n já fala com o bot: o sistema chama um webhook do n8n, e o n8n entrega a mensagem.

## Quando um aviso nasce

| Tipo | Quando | Para quem | Deduplicação |
|---|---|---|---|
| `NOTICE` | A pendência é criada (decisão P5) | Responsável | `<pendência>:notice` |
| `REMINDER` | O prazo do tipo vence em horas úteis, e depois a cada `NOTIFICATION_REMINDER_HOURS` | Responsável | `<pendência>:reminder-<n>` |
| `ESCALATION` | A pendência passa de `ESCALATION_HOURS` úteis em aberto (P10) | Cada gerente e diretor ativo com Telegram | `<pendência>:escalation-<usuário>` |

- A pendência já é por ciclo (#9). Um ciclo novo é outra pendência, com outros avisos.
- A `dedup_key` é única: o mesmo aviso gravado duas vezes vira `ON CONFLICT DO NOTHING`.
- Sem aviso individual: review pedida a um time (R2) e responsável sem cadastro (R4). O escalonamento vale para elas.
- Os lembretes e escalonamentos são planejados por um job agendado a cada 15 minutos, só dentro do horário comercial. O primeiro lembrete sai no vencimento; os seguintes, só quando já passaram `NOTIFICATION_REMINDER_HOURS` desde o último lembrete planejado. Assim, um lembrete que caiu na noite ou no fim de semana não é seguido de outro logo depois.

| Prazo | Variável | Padrão |
|---|---|---|
| Review | `SLA_REVIEW_HOURS` | 24 horas úteis |
| Correção | `SLA_CHANGES_HOURS` | 48 horas úteis |
| Conflito ou check falhando | `SLA_BLOCKER_HOURS` | 24 horas úteis |
| Merge | `SLA_MERGE_HOURS` | 24 horas úteis |

Horas úteis usam `BUSINESS_DAYS`, `BUSINESS_HOURS_START` e `BUSINESS_HOURS_END` no fuso `TZ`. Feriados não entram (P6).

## Do evento ao envio

1. O motor de pendências emite `pending_action.created` depois do commit.
2. O listener grava o aviso em `notifications` e enfileira `notification-<id>`, adiado até o próximo horário comercial.
3. O worker, imediatamente antes de enviar, revalida tudo. Se algo deixou de valer, o aviso vira `CANCELLED`:
   - aviso ainda `PENDING`;
   - pendência aberta e PR aberto;
   - pessoa ativa e com Telegram vinculado;
   - para aviso e lembrete, a pessoa ainda é a responsável e tem acesso ao projeto (#5);
   - para escalonamento, a pessoa ainda é gerente ou diretor.
4. Fora do horário comercial, o job é adiado sem gastar tentativa.
5. O resultado grava o status:

| Resultado do n8n | Status | Retry |
|---|---|---|
| `200`, `201` ou `204` | `SENT` (entregue) | — |
| `202` | `ACCEPTED` (aceito, sem confirmação de entrega) | — |
| `429` | continua `PENDING` | sim, depois do `Retry-After` |
| `5xx`, `408` ou conexão recusada | continua `PENDING`; `FAILED` na última tentativa | sim, com backoff |
| Outro `4xx` | `FAILED` | não |
| Timeout ou conexão cortada depois do envio | `UNKNOWN` | **não**: pode já ter sido entregue |

A fila envia no máximo um aviso por segundo (T4). Se o Redis perder o job, ou se o job tiver esgotado as tentativas, a reidratação do boot reenfileira os avisos `PENDING`: a tabela, e não a fila, é a garantia.

## Contrato com o n8n

`POST N8N_WEBHOOK_URL`

| Header | Valor |
|---|---|
| `Authorization` | `Bearer <N8N_SERVICE_TOKEN>` |
| `Content-Type` | `application/json` |
| `Idempotency-Key` | ID do aviso; o mesmo em toda tentativa |

```json
{
	"notificationId": "019b4f3a-0000-7000-8000-000000000000",
	"kind": "NOTICE",
	"chatId": "123456789",
	"parseMode": "HTML",
	"text": "<b>Nova pendência</b>\nProjeto: Projeto A\nRepositório: acme/repo\nPR: #7\nPendência: Review pendente\nEm aberto há: 2 horas\n<a href=\"https://github.com/acme/repo/pull/7\">Abrir no GitHub</a>"
}
```

- O n8n repassa `chatId`, `text` e `parseMode` ao `sendMessage` do Telegram e responde `200` só depois de o Telegram aceitar. Se enfileirar e responder antes, use `202`.
- O n8n deve descartar uma segunda chamada com o mesmo `Idempotency-Key`.
- `chatId` é sempre o chat privado da pessoa (T1). Não há envio a grupo: os grupos autorizados (T2) ficam para quando a decisão for aprovada.

## Autenticação (decisão T5)

| Direção | Token | Onde |
|---|---|---|
| Sistema → n8n | `N8N_SERVICE_TOKEN` | Header Auth no webhook do n8n |
| n8n → sistema | `BOT_BACKEND_SERVICE_TOKEN` | Guard de token de serviço da API |

Os dois têm pelo menos 32 caracteres e nunca o mesmo valor: o boot falha se forem iguais. Com `NOTIFICATIONS_PROVIDER=n8n`, URL e token são obrigatórios. Nenhum aparece em log.

## Conteúdo (decisão T3)

- Sempre: tipo do aviso, projeto, repositório, número do PR, tipo da pendência, tempo em aberto e link.
- Título do PR só com `projects.expose_pr_title = true`, truncado em 120 caracteres.
- Todo texto externo é escapado para o modo HTML do Telegram, e `@` ganha um caractere invisível para não virar menção.
- A mensagem de merge só existe quando o motor verificou aprovação, checks, conflito e regras da branch (#9). Ela nunca diz "liberado" sem essa evidência.

## Testes e desenvolvimento

`NOTIFICATIONS_PROVIDER=mock` registra o aviso em memória e não chama rede. O CI e os testes usam sempre o mock.
