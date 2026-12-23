# Operação

Se o webhook parar ou o n8n cair, o sistema fica em silêncio, e silêncio parece "nenhuma pendência". Este guia mostra como ver a saúde do sistema e o que fazer em cada falha.

## Health

| Rota | Confere | Use para |
|---|---|---|
| `GET /health/live` | Só se o processo responde | Liveness e `HEALTHCHECK` da imagem: reiniciar o container |
| `GET /health/ready` | PostgreSQL, Redis e filas (com `QUEUES_ENABLED=true`), 1,5 s por dependência | Readiness: tirar a instância do balanceamento |
| `GET /health` | Igual ao liveness | Compatibilidade |

- A resposta traz só `status` e o status de cada dependência. Mensagens de erro, hosts e portas ficam no log, nunca na resposta.
- Readiness falha com `503` quando o PostgreSQL ou o Redis cai. Liveness continua `200`, para o container não ser reiniciado em loop por causa de uma dependência.
- Os probes não entram no log automático das requests.

## Logs

- JSON do Pino, um evento por linha, com `req.id` em toda request. Um `x-request-id` válido recebido é reaproveitado e devolvido na resposta.
- Todo log feito dentro de um job traz `correlationId`, `queue`, `jobId` e `job`. No webhook, o `correlationId` é o `X-GitHub-Delivery`; nos avisos, o ID da notificação; nas rotinas agendadas, o ID do agendamento.
- Só IDs e metadados, sempre como campos do objeto. Tokens, assinaturas e chaves são mascarados (`[REDACTED]`).

| Nível | Quando |
|---|---|
| `debug` | Passo a passo, início de rotina |
| `log` / `info` | Fato de negócio: entrega recebida, pendência criada, aviso enviado |
| `warn` | Anormal mas tratado: assinatura inválida, retry, repositório `stale` |
| `error` | Falhou e precisa de atenção |

## Métricas

`GET /metrics`, formato Prometheus, com `Authorization: Bearer <METRICS_TOKEN>`. Sem `METRICS_TOKEN` o endpoint responde `404`. No Nginx, a rota não deve ser publicada para fora da rede interna.

| Métrica | Tipo | O que mostra |
|---|---|---|
| `unect_repository_last_sync_age_seconds{repository}` | gauge | Segundos desde a última reconciliação concluída |
| `unect_repository_stale{repository}` | gauge | `1` quando a última reconciliação falhou |
| `unect_queue_jobs{queue,state}` | gauge | Jobs `waiting`, `active`, `delayed` e `failed` por fila |
| `unect_github_request_failures_total{kind}` | counter | Falhas do GitHub depois das retentativas |
| `unect_notification_delivery_failures_total{code}` | counter | Falhas no envio ao n8n (`HTTP_429`, `HTTP_503`, `OUTCOME_UNKNOWN`...) |
| `unect_webhook_events_recent{status}` | gauge | Entregas do GitHub nas últimas 24 horas, por status |
| `unect_notifications_recent{status}` | gauge | Avisos criados nas últimas 24 horas, por status |
| `unect_process_*`, `unect_nodejs_*` | — | Métricas padrão do processo |

Nenhuma métrica leva pessoa, login, Telegram ou título de PR. Uma coleta que falha vira `warn` no log e deixa a métrica vazia; ela nunca derruba o endpoint nem a aplicação.

## Alertas sugeridos

| Alerta | Condição | Severidade | Runbook |
|---|---|---|---|
| API fora | `/health/ready` diferente de `200` por 2 minutos | crítico | [PostgreSQL ou Redis fora](#postgresql-ou-redis-fora) |
| Repositório sem sincronizar | `unect_repository_last_sync_age_seconds > 3 * RECONCILE_INTERVAL_MINUTES * 60` | alto | [Repositório stale](#repositório-stale) |
| Repositório desatualizado | `unect_repository_stale == 1` por 30 minutos | alto | [Repositório stale](#repositório-stale) |
| GitHub falhando | `increase(unect_github_request_failures_total[15m]) > 10` | alto | [GitHub fora](#github-fora-ou-rate-limit) |
| Webhook parado | `sum(unect_webhook_events_recent) == 0` em horário comercial, com PRs abertos | alto | [Webhook parado](#webhook-parado) |
| Fila acumulando | `unect_queue_jobs{state="waiting"} > 100` por 15 minutos | médio | [Redis fora](#postgresql-ou-redis-fora) |
| Jobs falhando | `unect_queue_jobs{state="failed"}` subindo | médio | [Reprocessar entregas](#reprocessar-entregas) |
| n8n falhando | `increase(unect_notification_delivery_failures_total[15m]) > 5` | alto | [n8n fora](#n8n-fora) |
| Aviso de resultado desconhecido | `unect_notifications_recent{status="UNKNOWN"} > 0` | médio | [n8n fora](#n8n-fora) |

## Runbook

### GitHub fora ou rate limit

- Sinais: `unect_github_request_failures_total{kind="UNAVAILABLE"}` ou `{kind="RATE_LIMITED"}` subindo, repositórios ficando `stale`.
- O sistema já reagenda os jobs pelo `Retry-After` e para a reconciliação abaixo da reserva de cota (`GITHUB_RATE_LIMIT_RESERVE_RATIO`), deixando a cota para os webhooks.
- Conferir <https://www.githubstatus.com>. Nada a fazer até voltar: a próxima reconciliação corrige o que faltou.
- `FORBIDDEN` persistente: a GitHub App perdeu permissão ou foi removida do repositório. Ver `docs/github-app.md`.

### n8n fora

- Sinais: `unect_notification_delivery_failures_total{code=~"HTTP_5..|ECONNREFUSED"}` subindo, avisos parados em `PENDING`.
- Falhas temporárias tentam de novo com backoff; na última tentativa o aviso vira `FAILED`.
- `OUTCOME_UNKNOWN`: a chamada caiu depois do envio. O aviso fica `UNKNOWN` e **não** é reenviado, para não duplicar. Conferir no histórico do n8n se a mensagem saiu.
- `HTTP_401` ou `HTTP_403`: `N8N_SERVICE_TOKEN` diferente do configurado no Header Auth do n8n.

### PostgreSQL ou Redis fora

- Sinais: `/health/ready` em `503`, erros de conexão no log.
- PostgreSQL: a API não consegue gravar entregas nem pendências. Restaurar o serviço; depois, conferir `migration:show`.
- Redis: as filas param. Ao voltar, a reidratação no boot reenfileira entregas `RECEIVED` e avisos `PENDING` a partir do banco; reiniciar a aplicação força a reidratação.

### Repositório stale

- Sinais: `unect_repository_stale == 1` ou idade da sincronização alta.
- Procurar no log `Reconciliação incompleta` ou `Falha ao reconciliar o PR` com o `repositoryId`.
- Causas comuns: App sem acesso ao repositório, repositório renomeado ou arquivado, GitHub fora. Corrigido o motivo, a próxima reconciliação limpa o `stale_since`.

### Webhook parado

- Sinais: nenhuma entrega nas últimas horas em horário comercial, com PRs abertos.
- Na GitHub App, em *Advanced → Recent Deliveries*: ver status das entregas. `401` indica `GITHUB_WEBHOOK_SECRET` diferente; erro de conexão indica Nginx ou DNS.
- Enquanto o webhook não volta, a reconciliação periódica mantém os PRs em dia, com atraso de até `RECONCILE_INTERVAL_MINUTES`.

### Reprocessar entregas

- Entregas `FAILED` em `webhook_events` não são reprocessadas sozinhas. Para reprocessar, voltar o status para `RECEIVED` e reiniciar a aplicação (a reidratação enfileira de novo):

```sql
UPDATE webhook_events SET status = 'RECEIVED', processed_at = NULL WHERE status = 'FAILED' AND created_at > now() - interval '1 day';
```

- O processamento é idempotente: a entrega relê o estado atual do PR no GitHub, então reprocessar não duplica nada.
- O *Redeliver* da GitHub App não serve para isso: o `delivery_id` repetido é ignorado. Use o `UPDATE` acima.
