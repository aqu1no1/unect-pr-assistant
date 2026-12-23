# Segurança

Threat model do MVP, as mitigações que existem no código e como trocar cada segredo. Revisar este documento a cada rota pública, integração ou dado novo.

## Ativos

| Ativo | Onde fica | Impacto se vazar |
|---|---|---|
| Chave privada da GitHub App | `GITHUB_APP_PRIVATE_KEY` | Leitura de todos os repositórios da instalação |
| Segredo do webhook | `GITHUB_WEBHOOK_SECRET` | Eventos falsos de PR |
| Client secret OAuth | `GITHUB_APP_CLIENT_SECRET` | Fluxo OAuth em nome da App |
| Tokens de serviço | `BOT_BACKEND_SERVICE_TOKEN`, `N8N_SERVICE_TOKEN`, `METRICS_TOKEN` | Consultar como qualquer pessoa vinculada / avisos falsos / métricas |
| Vínculo GitHub ↔ Telegram | `users.telegram_user_id` | Avisos e consultas para a pessoa errada |
| Metadados de PR | `pull_requests`, `pending_actions` | Nome de repositório, autor e título (quando exposto) |

O sistema nunca guarda payload completo de webhook, diff, código, comentário, log de CI nem token OAuth (decisão D6).

## Fronteiras

```
GitHub ──webhook──▶ Nginx ──▶ API ──▶ PostgreSQL
  ▲                            │ ▲        Redis (filas, rate limit)
  └──── leitura (App) ─────────┘ │
n8n ◀── avisos (N8N_SERVICE_TOKEN)┘
n8n ──consultas (BOT_BACKEND_SERVICE_TOKEN + x-telegram-user-id)──▶ API
Pessoa ──navegador (OAuth do GitHub)──▶ API /telegram-links
```

## Ameaças e mitigações

### Webhook do GitHub

| Ameaça | Mitigação |
|---|---|
| Evento forjado | HMAC SHA-256 sobre o corpo cru, comparação em tempo constante; inválido é `401` antes de ler o JSON |
| Replay de uma entrega | `delivery_id` único em `webhook_events`; repetida é ignorada. O processamento relê o PR no GitHub, então um evento velho não muda o estado |
| Payload enorme | Limite de corpo próprio da rota (`GITHUB_WEBHOOK_BODY_LIMIT`) |
| Inundação | Rate limit por IP real: 600 por minuto (`GITHUB_WEBHOOK_RATE_LIMIT`), antes da assinatura |
| Payload em log | Só IDs e metadados são registrados; o payload nunca é persistido inteiro |

### OAuth e vinculação do Telegram

| Ameaça | Mitigação |
|---|---|
| Vincular o Telegram de outra pessoa | O link sai do bot para o próprio `telegram_user_id`; a pessoa prova o GitHub no OAuth e confirma numa segunda página |
| CSRF no callback | `state` aleatório, guardado só como hash, uso único e expira em `TELEGRAM_LINK_TOKEN_TTL_MINUTES` |
| `code` e `state` em log | A query string nunca entra no log da request |
| Força bruta no callback | Rate limit por IP real e por `telegram_user_id` (`ACCOUNT_LINK_RATE_LIMIT`) |
| Clickjacking e injeção na página | CSP `default-src 'none'`, `frame-ancestors 'none'`, HTML escapado, `no-store` |
| Conta não cadastrada | Só vincula GitHub já cadastrado e ativo; recusa auditada |

### n8n e Telegram

| Ameaça | Mitigação |
|---|---|
| Chamar a API fingindo ser o n8n | Token de serviço comparado em tempo constante; sem ele, nenhum usuário é montado e toda rota com papel nega |
| n8n comprometido consultando por outra pessoa | O n8n só tem os dados que já poderia mandar; cada consulta respeita papel e vínculo de quem é indicado no `x-telegram-user-id`. Rotação do token encerra o acesso |
| Aviso falso para o Telegram | Tokens diferentes em cada direção (T5); o n8n confere `N8N_SERVICE_TOKEN` |
| Aviso em grupo para gente de fora | Grupos desligados no MVP (T2) |
| Pessoa desligada continua recebendo | Política lê vínculo e status do banco em cada consulta e antes de cada envio (A6) |

### API e endpoints internos

| Ameaça | Mitigação |
|---|---|
| Rota nova sem autorização | Nega por padrão (A7); `test/routes.e2e-spec.ts` falha se uma rota não declara papéis ou se aparece rota pública fora da lista |
| Ver projeto ou PR de outro time | Escopo na query, `404` igual para proibido e inexistente |
| Escalada de privilégio | Só gestão administra; ninguém altera o próprio papel ou status; toda escrita gera `audit_logs` |
| Injeção de SQL | Parâmetros sempre ligados; ordenação só por lista branca |
| Health e métricas vazando detalhes | Health só com status; `/metrics` com token e fora da rede pública |
| Headers e navegador | Helmet (CSP `default-src 'none'`, HSTS, `nosniff`, `no-referrer`), sem `x-powered-by`, CORS desligado |
| IP falso no rate limit | `trust proxy` igual a 1 (só o Nginx); o Nginx precisa acrescentar o IP do cliente em `X-Forwarded-For` (`$proxy_add_x_forwarded_for`) |

### Logs, dados e infraestrutura

| Ameaça | Mitigação |
|---|---|
| Segredo em log | `redact` nos caminhos conhecidos e um formatter que mascara chaves sensíveis em qualquer profundidade (`src/logger/redact.ts`), com teste |
| Segredo no repositório | Gitleaks no CI em todo o histórico; `.env` fora do git; `.env.example` sem valores |
| Dado guardado além do necessário | Retenção diária (abaixo) |
| Dependência vulnerável | Trivy na imagem e Dependabot; idade mínima de release no pnpm |
| Contêiner | Imagem só com `node` e dependências de produção, rodando como usuário `node` |

## Retenção

A rotina `retention-purge` roda todo dia às 03:00 no fuso `TZ`, pela fila `maintenance`, em lotes de 1.000. Ela é idempotente: rodar de novo só apaga o que passou do prazo desde a última vez.

| Dado | Remove quando | Variável |
|---|---|---|
| `webhook_events` | criado há mais de 30 dias | `RETENTION_WEBHOOK_EVENTS_DAYS` |
| `notifications` | criada há mais de 90 dias, exceto `PENDING` | `RETENTION_NOTIFICATIONS_DAYS` |
| PRs fechados, com reviews, pendências e avisos | fechado há mais de 180 dias | `RETENTION_CLOSED_PRS_DAYS` |
| Pendências encerradas | encerrada há mais de 180 dias | `RETENTION_CLOSED_PRS_DAYS` |
| `audit_logs` | criado há mais de 365 dias (mínimo 30) | `RETENTION_AUDIT_LOGS_DAYS` |
| Pedidos de vinculação | expirado ou já usado | — |

## Rotação de segredos

Depois de cada troca, conferir `/health/ready` e um fluxo real do item.

| Segredo | Como trocar | Janela |
|---|---|---|
| `GITHUB_APP_PRIVATE_KEY` | Gerar chave nova na App, trocar a variável, reiniciar, apagar a chave antiga na App | Sem parada: a App aceita duas chaves |
| `GITHUB_WEBHOOK_SECRET` | Trocar na App e na variável, reiniciar | Entregas no meio falham com `401`; a reconciliação cobre, ou use *Redeliver* |
| `GITHUB_APP_CLIENT_SECRET` | Gerar secret novo na App, trocar a variável, reiniciar, revogar o antigo | Vinculações em andamento precisam recomeçar |
| `BOT_BACKEND_SERVICE_TOKEN` | `openssl rand -hex 32`; trocar na API e na credencial do n8n juntos | Consultas falham com `401` até os dois baterem |
| `N8N_SERVICE_TOKEN` | Trocar no Header Auth do n8n e na API juntos | Avisos falham e ficam para retry |
| `METRICS_TOKEN` | Trocar na API e no Prometheus | Coleta falha com `401` |
| Senhas do PostgreSQL e do Redis | Criar a nova, trocar a variável, reiniciar, remover a antiga | Curta, no restart |

Trocar na hora, sem esperar a rotina, quando o segredo apareceu em log, chat, ticket ou commit. Commit com segredo: trocar primeiro, limpar o histórico depois.

## Fora do escopo do MVP

- Pentest externo.
- WAF e proteção de DDoS na borda: ficam com o Nginx e a infraestrutura.
