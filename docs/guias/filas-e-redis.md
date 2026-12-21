# Filas e Redis

O processamento assíncrono usa BullMQ sobre Redis. O PostgreSQL é a fonte da verdade e a fila é derivada dele (decisão I4): o Redis roda sem persistência, e o que se perder nele é recriado a partir do banco no boot.

## Visão geral

| Fila (`Queue`) | Jobs | `jobId` | Retenção | Concorrência | Reidratação no boot |
|---|---|---|---|---|---|
| `github-events` | `GithubEventJob.PROCESS` | `github-event-<deliveryId>` | concluído por 24 h, falha mantida | `GITHUB_EVENTS_CONCURRENCY` (5) | `webhook_events` com status `RECEIVED` |
| `pr-sync` | `PrSyncJob.RECONCILE_ALL`, `PrSyncJob.RECONCILE_REPOSITORY`, `PrSyncJob.REFRESH_MERGEABLE` | `pr-sync-<repositoryId>`, `pr-mergeable-<repositoryId>-<número>-<consulta>` | removido ao concluir e ao falhar | `PR_SYNC_CONCURRENCY` (2) | não: o job scheduler é recriado no boot ([rotinas periódicas](rotinas-periodicas.md)) |
| `notifications` | `NotificationJob.SEND` | `notification-<notificationId>` | concluído por 24 h, falha mantida | `NOTIFICATIONS_CONCURRENCY` (1) | `notifications` com status `PENDING` |

Onde está cada peça:

| Peça | Arquivo |
|---|---|
| Nomes das filas | `src/queues/queue.enum.ts` |
| Conexão Redis, BullMQ, filas, lock e reidratação | `src/queues/queues.module.ts` |
| Opções padrão dos jobs | `src/queues/job-options.ts` |
| Contrato de cada job | `src/<domínio>/enums/<domínio>-job.enum.ts` |
| Producer | `src/<domínio>/<fila>.producer.ts` |
| Porta do handler, processor e módulo do worker | `src/<domínio>/<handler>.port.ts`, `<fila>.processor.ts`, `<fila>-worker.module.ts` |

## Configuração

| Variável | Padrão | Uso |
|---|---|---|
| `QUEUES_ENABLED` | `true` | `false` desliga filas e Redis; só é aceito fora de produção |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, `REDIS_DB` | —, `6379`, —, `0` | Conexão. `REDIS_HOST` é obrigatório com as filas ligadas |
| `REDIS_KEY_PREFIX` | `unect-pr-assistant` | Prefixo das filas (`<prefixo>:<fila>:...`) e das chaves diretas (`<prefixo>:lock:...`) |

Tentativas, backoff e concorrência são constantes: `JOB_RETRY_POLICY` em `src/queues/job-options.ts` e `*_CONCURRENCY` no processor de cada fila (jobs simultâneos por réplica).

O `REDIS_KEY_PREFIX` por ambiente permite que desenvolvimento e homologação usem o mesmo Redis sem colisão. Use só minúsculas, dígitos e `-`: o BullMQ usa `:` nas próprias chaves.

A conexão é validada no boot com um `PING`. Se o Redis estiver fora do ar, a aplicação não sobe (`RedisUnavailableError`), em vez de subir e falhar no primeiro job.

## Contrato do job

```ts
export enum GithubEventJob {
	PROCESS = 'PROCESS',
}

export interface GithubEventJobData {
	webhookEventId: string;
	correlationId: string;
}
```

- Payload pequeno: só IDs e o `correlationId`. O worker busca no banco o que precisa, então o job nunca carrega um retrato velho nem dado sensível.
- Renomear o valor de uma fila ou de um tipo de job abandona os jobs antigos no Redis. Não renomeie: crie um novo e migre.

## Producer

```ts
@Injectable()
export class GithubEventsProducer {
	constructor(@InjectQueue(Queue.GITHUB_EVENTS) private readonly queue: BullQueue) {}

	async enqueue({ webhookEventId, deliveryId }: GithubEventToEnqueue): Promise<void> {
		await this.queue.add(
			GithubEventJob.PROCESS,
			{ webhookEventId, correlationId: deliveryId } satisfies GithubEventJobData,
			{ jobId: githubEventJobId(deliveryId) },
		);
	}
}
```

- Os producers (`GithubEventsProducer`, `PrSyncProducer`, `NotificationsProducer`) são globais: qualquer módulo os injeta sem importar nada.
- `jobId` determinístico `<tipo>-<id>`: o BullMQ ignora um `add` com um `jobId` que ainda existe na fila, em qualquer estado. Enfileirar duas vezes a mesma entrega roda uma vez só. Separador `-`, nunca `:`.
- Como o `jobId` só deduplica enquanto o job existe no Redis, a deduplicação que precisa durar fica no PostgreSQL (`UNIQUE` em `delivery_id` e `dedup_key`).
- Em `pr-sync` o job é removido ao concluir e ao falhar: com o `jobId` fixo por repositório, um job retido impediria a próxima reconciliação. A falha fica no log do worker e no repositório marcado como `stale` (#8).

### Opções padrão

Definidas uma vez em `defaultJobOptions` e aplicadas a toda fila:

```ts
{
	attempts: JOB_RETRY_POLICY.attempts,
	backoff: { type: 'exponential', delay: JOB_RETRY_POLICY.backoffDelayMs, jitter: 0.5 },
	removeOnComplete: { age: 24 * 60 * 60 },
	removeOnFail: false,
}
```

- Exponencial com jitter: com esses valores, ~2 s, 4 s, 8 s e 16 s, cada atraso sorteado entre 50% e 100% do valor, para réplicas e jobs que falharam juntos não voltarem juntos.
- `removeOnFail: false`: o job que esgota as tentativas fica na lista de falhas do BullMQ, para investigação e para o `/health` (#15), e o worker registra um log `error` "Job falhou sem novas tentativas".
- Um producer pode sobrescrever uma opção no próprio `add`, como o `pr-sync` faz com a retenção.

## Worker

O worker só traduz o job numa chamada de service. A regra fica no service, atrás de uma porta, e é testável sem fila:

```ts
export interface GithubEventHandler {
	process(webhookEventId: string, context: JobContext): Promise<void>;
}
```

| Fila | Porta | Token | Módulo do worker |
|---|---|---|---|
| `github-events` | `GithubEventHandler` | `GITHUB_EVENT_HANDLER` | `GithubEventsWorkerModule` |
| `pr-sync` | `PrSyncHandler` | `PR_SYNC_HANDLER` | `PrSyncWorkerModule` |
| `notifications` | `NotificationSender` | `NOTIFICATION_SENDER` | `NotificationsWorkerModule` |

A issue que implementa a regra registra o worker no `AppModule`, apontando o handler para o seu service:

```ts
GithubEventsWorkerModule.register({
	imports: [WebhooksModule],
	handler: { useExisting: GithubEventProcessingService },
}),
```

- O worker só é registrado com `QUEUES_ENABLED=true`. Enquanto nenhum módulo registra o worker de uma fila, os jobs dela esperam na fila sem ser perdidos.
- `context.isLastAttempt` diz se é a última tentativa. O status `FAILED` no banco só é gravado nela; nas anteriores, o service **relança o erro**, e é isso que faz o BullMQ agendar a próxima tentativa.
- `context.correlationId` vai para os logs do service.
- **Idempotência**: um job pode rodar mais de uma vez (retry, crash no meio, reidratação). Cada passo confere se já foi feito.
- A concorrência é a constante `*_CONCURRENCY` do processor, passada em `@Processor(Queue.X, { concurrency })`.

### Erros com tratamento próprio

| Erro lançado pelo service | O que o worker faz |
|---|---|
| Qualquer erro | Relança: nova tentativa com backoff até `JOB_RETRY_POLICY.attempts` |
| `ResourceLockedError` | Adia o job em 1 s, sem gastar tentativa |
| `GithubError` `RATE_LIMITED` com `retryAfterSeconds` | Adia o job pelo tempo pedido pelo GitHub, sem gastar tentativa |
| `UnrecoverableError` (BullMQ) | Falha na hora, sem novas tentativas |
| `DeliveryOutcomeUnknownError` (só notificações) | Marca a notificação `UNKNOWN` e falha sem novas tentativas |
| Tipo de job desconhecido | `UnrecoverableError` |

### Timeout de notificação não é reenviado

A chamada ao n8n pode dar timeout depois de o n8n já ter entregue a mensagem. Reenviar pode duplicar o aviso. O `NotificationSender` lança `DeliveryOutcomeUnknownError` nesse caso; o worker grava `status = 'UNKNOWN'` (só se ainda estava `PENDING`) e falha o job com `UnrecoverableError`. Como a reidratação só pega `PENDING`, a notificação também não volta à fila depois de um restart. `429` e `5xx` continuam com retry normal.

## Processamento serializado por PR

Dois jobs diferentes (um webhook e uma reconciliação, ou dois webhooks) podem querer atualizar o mesmo PR ao mesmo tempo. O service trava o PR antes de mexer nele:

```ts
constructor(private readonly lock: ResourceLock) {}

await this.lock.runExclusive(pullRequestLockKey(repository.id, number), async () => {
	await this.save(repository.id, await this.github.getPullRequest(ref, number));
});
```

- A chave usa repositório e número, e não o ID do PR, porque o primeiro webhook chega antes de o PR existir no banco.
- `ResourceLock` é global. Com as filas ligadas, é o `RedisResourceLock`: `SET <prefixo>:lock:pr-<repositoryId>-<número> <token> EX 120 NX`, atômico entre réplicas, liberado por um script que só apaga a chave se o token ainda for o seu.
- Se outro job tem o lock, `runExclusive` lança `ResourceLockedError` e o worker adia o job em 1 s. A ação nunca roda pela metade em paralelo.
- O TTL de 120 s solta o lock de uma réplica que morreu no meio. Uma ação travada precisa terminar bem antes disso.
- O mesmo `SET ... NX` serve para deduplicação curta e para rotinas `@Cron` que precisam rodar uma vez no cluster (#8, #14).

## Reidratação no boot

No `onApplicationBootstrap`, o `QueueRehydrator` lê do banco, em lotes de 500, o que está pendente e enfileira de novo com o mesmo `jobId`:

- `webhook_events` com `status = 'RECEIVED'` → `github-events`.
- `notifications` com `status = 'PENDING'` → `notifications`.

O que ainda está na fila não duplica, porque o `jobId` é o mesmo. O que o Redis perdeu (restart sem persistência, `FLUSHALL`, crash no meio do job) volta. Um job que estava ativo quando a réplica caiu, com o Redis de pé, volta sozinho: o BullMQ o detecta como *stalled* depois do `lockDuration` e o devolve à fila.

Para isso funcionar, quem grava a linha (webhook, motor de pendências) grava **antes** de enfileirar, e o service muda o status ao terminar.

## Testes

- `test/setup-env.ts` põe `QUEUES_ENABLED=false`: os testes e2e sobem sem Redis. Nesse modo cada fila é um `DisabledQueue`, cujo `add` falha com `QueuesDisabledError`, e o lock é em memória.
- Teste que enfileira troca a fila por um dublê no `getQueueToken`:

  ```ts
  const queue = { add: vi.fn<() => Promise<void>>().mockResolvedValue(undefined) };

  Test.createTestingModule({ imports: [AppModule] })
  	.overrideProvider(getQueueToken(Queue.GITHUB_EVENTS))
  	.useValue(queue);
  ```

- Processor: instancie e chame `process(job)` com `fakeJob()` de `src/queues/testing/fake-job.ts`.
- Integração (`test/queues/queues.int-spec.ts`): Redis e PostgreSQL reais, com `REDIS_KEY_PREFIX` aleatório. Cobre `jobId` repetido, retry com backoff até a falha, reidratação, restart no meio do processamento, timeout de notificação e lock por PR.

## Receita: fila nova

1. Adicione o nome em `Queue` (`src/queues/queue.enum.ts`). Ele entra sozinho no `registerQueue` e no `DisabledQueue`.
2. Crie `src/<domínio>/enums/<domínio>-job.enum.ts` com o enum dos tipos e a interface do payload (só IDs).
3. Crie o producer com `jobId` determinístico `<tipo>-<id>`, e registre-o em `PRODUCERS` no `queues.module.ts`.
4. Crie a porta do handler e o processor: `@Processor(Queue.X, { concurrency: X_CONCURRENCY })`, `extends WorkerHost`, `process` chamando a porta dentro de `runJob`, `jobName(Object.values(XJob), job)` no `switch` e `@OnWorkerEvent('failed')` com `logFailedJob`.
5. Crie o módulo do worker com `registerWorker` e registre-o no `AppModule` quando o service existir.
6. Se o trabalho nasce de uma linha no banco, reidrate: adicione a consulta no `QueueRehydrator`.
7. Health (#15): falhas ficam em `queue.getFailedCount()`, porque `removeOnFail` é `false`; acrescente a fila ao indicador.
8. Testes: unitário do processor com `fakeJob` e um caso no teste de integração.

## Operação

```bash
redis-cli --scan --pattern 'unect-pr-assistant:github-events:*' | head
redis-cli zrange unect-pr-assistant:github-events:failed 0 -1
redis-cli hgetall unect-pr-assistant:github-events:github-event-<deliveryId>
```

Para reprocessar uma entrega que falhou de vez: corrija a causa, volte o `webhook_events.status` para `RECEIVED`, remova o job falho (`queue.remove('github-event-<deliveryId>')`) e reinicie a aplicação ou enfileire de novo pelo producer.
