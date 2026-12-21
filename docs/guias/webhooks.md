# Webhook do GitHub

O GitHub avisa cada mudança de PR em `POST /webhooks/github`. A rota é pública na internet, então a assinatura é a única prova de que a entrega veio do GitHub.

## As quatro perguntas

| Pergunta | Como é respondida |
|---|---|
| Quem mandou? | HMAC-SHA256 do corpo cru, no header `X-Hub-Signature-256` |
| Já processei? | `delivery_id` único em `webhook_events` (`UQ_webhook_events_delivery_id`) |
| Está na ordem? | O worker consulta o estado atual no GitHub e só grava se `updated_at` for igual ou mais novo que `pull_requests.github_updated_at` |
| E se não chegar? | [Reconciliação periódica](rotinas-periodicas.md) |

O GitHub não assina um timestamp, então não há janela contra replay. A proteção vem do `delivery_id` único e do processamento idempotente.

## Caminho de uma entrega

1. `app.setup.ts` lê o corpo cru só nesta rota, com limite de 1 MB. As demais continuam com o parser JSON.
2. `GithubSignatureGuard` confere a assinatura com `timingSafeEqual`.
3. `GithubWebhookService` lê só os campos necessários e grava a entrega em `webhook_events`.
4. Depois de gravar, enfileira o ID em `github-events` e responde `202`, sem esperar a fila.
5. `GithubEventProcessingService`, no worker, trava o PR, consulta o GitHub e atualiza `pull_requests`.

Eventos de PR e de review trazem o número do PR. `check_run`, `check_suite` e `status` trazem só o commit, então o worker atualiza os PRs abertos com aquele `head_sha`.

## Respostas

| Situação | Resposta | Registro |
|---|---|---|
| Entrega válida | `202` | `RECEIVED` e job na fila |
| Evento não suportado, outra instalação ou repositório não cadastrado | `202` | `IGNORED`, sem job |
| Entrega repetida | `202` | Nenhum novo |
| Fila fora do ar | `202` | `RECEIVED`; a reidratação enfileira no próximo boot |
| Assinatura ausente ou inválida | `401` | Nenhum; log `warn` com `deliveryId` e evento |
| Headers ou JSON inválidos, com assinatura correta | `400` | Nenhum |
| Corpo acima de 1 MB | `413` | Nenhum |
| Falha ao gravar no banco | `500` | Nenhum |

O GitHub **não reenvia sozinho** uma entrega que falhou. Ela fica marcada como falha na App, em **Advanced → Recent deliveries**, e pode ser reenviada por lá com **Redeliver**. O que ninguém reenviar é recuperado pela [reconciliação](rotinas-periodicas.md).

## Estados da entrega

| Status | Quando |
|---|---|
| `RECEIVED` | Gravada, aguardando o worker |
| `PROCESSED` | PR atualizado, ou nenhum PR aberto com aquele commit |
| `IGNORED` | Fora do que o sistema acompanha |
| `FAILED` | Esgotou as tentativas. Adiamento por lock ou rate limit não conta como falha |

## O que nunca é gravado nem logado

O payload (decisão D6). Ficam só evento, ação, repositório, número do PR e `head_sha`. Os logs levam só IDs.

## Checklist de webhook

- [ ] Rota fora da autenticação de usuário (`@Public()`), **com** assinatura
- [ ] HMAC sobre o corpo cru; `timingSafeEqual` com tamanho conferido antes
- [ ] Sem segredo, a aplicação não sobe
- [ ] ID de entrega único e handler idempotente
- [ ] `401` e `warn` para assinatura inválida; `2xx` para o que se ignora de propósito
- [ ] Gravar antes de enfileirar
- [ ] Log só com IDs
- [ ] Testes: válida, inválida, outro segredo, duplicada, fora de ordem, banco fora do ar e corpo acima do limite

Os testes ficam em `test/webhooks/github-webhook.int-spec.ts` e rodam com `pnpm test:int`.
