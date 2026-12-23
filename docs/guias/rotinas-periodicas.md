# Rotinas periódicas

A reconciliação é a rede de segurança dos webhooks: a cada intervalo, ela relê os PRs abertos de cada repositório e corrige o que se perdeu.

## Qual ferramenta usar

| Preciso de | Use |
|---|---|
| Repetir em intervalo, uma vez no cluster, com retry | Job scheduler do BullMQ (`upsertJobScheduler`) |
| Repetir em horário de calendário | Job scheduler com `pattern` e `tz` explícito |
| Fazer algo uma vez, daqui a pouco | Job com `delay` |
| `@Cron` do Nest | Só com lock no Redis, porque ele roda em todas as réplicas |

## Como a reconciliação funciona

1. No boot, `PrSyncScheduler` registra o agendamento `reconcile-repositories`. Ele tem ID fixo: várias réplicas mantêm um só.
2. `RECONCILE_ALL` só distribui: enfileira um `RECONCILE_REPOSITORY` por repositório de projeto ativo. O `jobId` `pr-sync-<repositoryId>` impede dois jobs do mesmo repositório ao mesmo tempo.
3. `RECONCILE_REPOSITORY` lista **todas** as páginas de PRs abertos e junta os que o banco ainda tem como abertos.
4. Cada PR é relido no GitHub, em lotes de 5, pelo mesmo `PullRequestRefreshService` do webhook. O PR ausente da lista só fecha se essa consulta confirmar.

| Configuração | Padrão | Uso |
|---|---|---|
| `RECONCILE_INTERVAL_MINUTES` | `15` | Intervalo entre reconciliações (decisão M6) |
| `GITHUB_RATE_LIMIT_RESERVE_RATIO` | `0.1` | Parte da cota reservada aos webhooks (decisão M5) |

### Sincronização inicial

Quem cadastra um repositório chama `PrSyncProducer.enqueueRepository(repository.id, correlationId)` **depois do commit**. Sem essa chamada, por exemplo num cadastro direto no banco, o repositório entra na próxima reconciliação.

### Quando algo falha

| Falha | Efeito |
|---|---|
| Listagem incompleta | Nada é fechado; repositório fica stale; nova tentativa com backoff |
| Um PR com erro | Os outros são gravados; repositório fica stale; nova tentativa |
| PR travado por outro worker | Pulado: ele já está sendo atualizado |
| Rate limit, ou cota abaixo da reserva | Repositório fica stale; job adiado até a cota voltar, sem gastar tentativa |

`repositories.stale_since` guarda desde quando os dados podem estar velhos e volta a vazio no sucesso seguinte. `last_synced_at` guarda a última reconciliação completa.

### `mergeable` desconhecido

O GitHub calcula `mergeable` sob demanda e responde `null` até terminar. `null` é gravado como desconhecido, nunca como "sem conflito", e o PR é reconsultado em 15 s, 30 s e 60 s. Depois disso, só na próxima reconciliação ou webhook.

## Fuso

Datas ficam em `timestamptz`. A reconciliação usa intervalo e não depende de fuso. Rotina com regra de calendário informa o fuso no próprio agendamento.

## Checklist de rotina periódica

- [ ] Uma execução por intervalo no cluster (job scheduler ou lock no Redis)
- [ ] Idempotente
- [ ] Lotes ou paginação; erro por item não derruba o resto
- [ ] Log de quantidade e duração
- [ ] Fuso explícito quando a regra é de calendário
- [ ] Teste chamando o handler direto, sem esperar o agendamento

## Outras rotinas

| Agendamento | Fila | Quando | O que faz |
|---|---|---|---|
| `plan-notifications` | `notifications` | a cada 15 minutos | Planeja lembretes e escalonamentos ([notificações](../notificacoes.md)) |
| `retention-purge` | `maintenance` | todo dia às 03:00 no fuso `TZ` | Apaga o que passou do prazo de retenção ([segurança](../seguranca.md#retenção)) |
