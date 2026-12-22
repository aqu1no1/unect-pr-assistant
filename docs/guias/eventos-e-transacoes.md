# Eventos e transações

O motor de pendências transforma o retrato de um PR em "quem precisa agir agora e desde quando". Este guia mostra como ele grava isso sem duplicar, sem perder e sem avisar o que não aconteceu.

## Onde fica cada parte

| Parte | Arquivo | O que faz |
|---|---|---|
| Fatos do PR | `src/pull-requests/pull-request-facts.service.ts` | Lê no GitHub reviews, revisores pedidos, checks do `head` e regras da branch, e junta com a configuração do projeto e do repositório |
| Regras | `src/pending-actions/rules/evaluate-pending-actions.ts` | Função pura: recebe os fatos e devolve as pendências esperadas e os tipos que ficaram desconhecidos |
| Diferença | `src/pending-actions/rules/reconcile-pending-actions.ts` | Função pura: compara o esperado com o que está no banco e diz o que criar e o que encerrar |
| Gravação | `src/pending-actions/pending-actions.service.ts` | Transação, deduplicação e eventos |

O `PullRequestRefreshService` chama o recálculo a cada leitura do PR, pelo webhook e pela reconciliação. Leitura mais antiga que a gravada não recalcula.

## Regras

| Situação | Pendência para | Conta desde |
|---|---|---|
| Review pedida a uma pessoa e ainda não enviada | revisor | primeira vez que o sistema viu o pedido |
| Review pedida a um time | o time (`responsible_kind = TEAM`), sem pessoa | primeira vez que o sistema viu o pedido |
| Changes requested no commit atual | autor | envio da review |
| Novo push depois de changes requested | revisor que pediu correção | primeira vez que o sistema viu o push |
| Conflito confirmado (`mergeable = false`) | autor | detecção |
| Check obrigatório falhando no commit atual | autor | detecção |
| Aprovado, checks ok, sem conflito, regras verificadas | responsável pelo merge (decisão R1) | último requisito cumprido |
| PR fechado ou mergeado | encerra todas | — |

- O GitHub não informa quando uma review foi pedida nem quando um check terminou. O prazo conta a partir de quando o sistema viu o fato, nunca da abertura do PR, e a pendência aberta guarda o `pending_since` original nos recálculos seguintes.
- PR em draft não gera pendência de review nem de merge.
- Só vale a review mais recente de cada revisor entre `APPROVED`, `CHANGES_REQUESTED` e `DISMISSED`. Um comentário depois de pedir correção não apaga o pedido.
- Checks obrigatórios: os de `repositories.required_checks` mais os das regras da branch. Lista vazia vale todos.

### Desconhecido não gera cobrança

Quando falta dado para decidir, o tipo fica **desconhecido**: nenhuma pendência nova é criada e a que já estava aberta continua aberta, sem ser encerrada. Não há um status a mais na tabela.

| Tipo | Fica desconhecido quando |
|---|---|
| Conflito | `mergeable = null` |
| Check falhando | Check pendente ou check obrigatório que ainda não apareceu |
| Merge | Qualquer um dos de cima, regras da branch não lidas (`GITHUB_READ_BRANCH_RULES=false`, o padrão), regra não verificável, merge queue, code owners, conversas resolvidas obrigatórias ou `mergeable_state` diferente de `clean` |

Aprovação sozinha nunca vira "pronto para merge". Com a leitura de regras desligada, o sistema nunca declara o merge liberado (decisões G4 e M3).

## Ciclos e deduplicação

A `dedup_key` é `<tipo>:<pr>:<user|team>-<id do GitHub>:<ciclo>` e é única no banco.

- Pendência que continua esperada e já está aberta: nada muda.
- Pendência que deixou de ser esperada: é encerrada.
- Pendência esperada de novo depois de encerrada: abre o ciclo seguinte, com `dedup_key` nova, para que um novo aviso seja possível.

A gravação usa `INSERT ... ON CONFLICT DO NOTHING RETURNING id` e `UPDATE ... WHERE status = 'OPEN' RETURNING id`. Só as linhas devolvidas viram evento: dois processos nunca criam nem encerram a mesma pendência duas vezes.

## Transação: só o `manager`

```ts
const emitted = await this.dataSource.transaction(async (manager) => {
	await manager.findOneOrFail(PullRequest, { where: { id }, lock: { mode: 'pessimistic_write' } });
	const existing = await manager.find(PendingAction, { where: { pullRequestId: id } });
	const changes = reconcilePendingActions(id, evaluation, existing, new Date());
	return [...(await this.create(manager, id, changes.toCreate)), ...(await this.resolve(manager, changes.toResolve))];
});
this.emit(emitted);
```

- Dentro do callback, só o `manager`. `this.repository.save()` usa outra conexão e fica fora da transação.
- O lock na linha do PR serializa dois workers recalculando o mesmo PR, além do lock por PR da fila.
- Os eventos são acumulados e emitidos depois do commit. Emitidos dentro da transação, um rollback deixaria um aviso de algo que não aconteceu, e o listener poderia ler o banco antes do commit.

## Eventos internos

| Evento | Quando |
|---|---|
| `pending_action.created` | Pendência nova gravada |
| `pending_action.resolved` | Pendência encerrada |

- Constantes em `src/pending-actions/events/`. O payload (`PendingActionEvent`) leva só o ID: o listener busca de novo o que precisa, porque o estado pode ter mudado.
- Listener fica em `src/<domínio>/listeners/`, um por responsabilidade, com `try/catch`: com `emit`, ninguém captura o erro por ele.
- Evento interno roda em memória: não sobrevive a restart e não tem retry. Por isso o listener só enfileira trabalho. Quem garante o aviso é a fila e a tabela `notifications`.

| Quero | Use |
|---|---|
| Regra essencial do fluxo | Chamada direta ao service |
| Efeito colateral (enfileirar aviso, métrica) | Evento interno com `emit` |
| Trabalho que não pode se perder, com retry ou atraso | Fila BullMQ |

## Custo na API do GitHub

Cada leitura de PR aberto faz mais quatro chamadas (reviews, revisores pedidos, checks e regras da branch, esta só com `GITHUB_READ_BRANCH_RULES=true`). O cache por ETag devolve `304` sem gastar cota quando nada mudou. PR fechado ou mergeado não faz essas chamadas.
