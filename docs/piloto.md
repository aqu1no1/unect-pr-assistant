# Piloto

Duas sprints com repositórios e pessoas de homologação antes de expandir. Objetivo: medir ruído (avisos que não precisavam sair), atraso dos avisos e ajuste de prazos.

## Escopo

- Um ou dois projetos com repositórios de homologação cadastrados em `/api/admin`.
- Só pessoas que toparam o piloto, cada uma com o Telegram vinculado pelo fluxo verificado.
- Avisos só em conversa privada: o `chatId` enviado ao n8n é sempre o Telegram da pessoa vinculada. Grupos ficam desligados (decisão T2), então nada sai para grupo.
- O CI nunca dispara nada real: os testes usam o provider `mock` e dublês do GitHub.

## Antes de começar

- [ ] Decisões da seção "Pendências antes de produção" em `docs/decisoes.md` aprovadas ou mantidas no default de propósito.
- [ ] Release publicado e deploy feito pelos checklists de [release](release.md).
- [ ] Backup diário rodando e um restore testado ([deploy](deploy.md#restore)).
- [ ] `METRICS_TOKEN` definido e alertas de [operação](operacao.md#alertas-sugeridos) ligados.
- [ ] Workflow do n8n apontado para a API, com os dois tokens de serviço.
- [ ] Combinado com as pessoas do piloto como reportar um aviso errado ou que faltou.

## Durante

Semanal, olhando as métricas e uma amostra de avisos:

| Pergunta | Onde ver |
|---|---|
| Quantos avisos por pessoa por dia? | `notifications` por `recipient_user_id` e `created_at` |
| Quantos foram cancelados antes de sair (a pendência resolveu sozinha)? | `unect_notifications_recent{status="CANCELLED"}` |
| Quantos lembretes e escalonamentos? | `notifications.kind` |
| Algum aviso falhou ou ficou `UNKNOWN`? | `unect_notifications_recent`, `unect_notification_delivery_failures_total` |
| Os repositórios ficaram em dia? | `unect_repository_last_sync_age_seconds`, `unect_repository_stale` |
| Quanto tempo do evento no GitHub até o aviso? | `webhook_events.created_at` contra `notifications.sent_at` |
| As pessoas acharam o aviso útil? | Conversa com o time no fim de cada sprint |

## Relatório

Ao fim das duas sprints, um relatório em issue ou doc com:

1. **Volume:** avisos, lembretes e escalonamentos por pessoa e por dia; pico.
2. **Ruído:** avisos apontados como desnecessários, com a causa (prazo curto, pendência que resolve sozinha, regra errada).
3. **Falhas:** avisos que faltaram ou atrasaram, entregas `FAILED`/`UNKNOWN`, repositórios `stale`.
4. **Ajustes propostos:** SLAs, horário comercial, intervalo de lembrete e escalonamento, com o motivo.
5. **Decisão:** expandir, repetir o piloto com os ajustes ou parar.
