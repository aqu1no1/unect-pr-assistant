# Decisões de produto, segurança e operação

Registro único das decisões que o MVP precisa. Cada decisão tem um **default conservador** que vale enquanto ela não for aprovada, para que o desenvolvimento siga sem liberar comportamento arriscado.

## Como ler

| Coluna | Significado |
|---|---|
| Default | Comportamento adotado enquanto a decisão estiver `proposta` |
| Configuração | Onde o valor é ajustado sem mudar código: variável de ambiente (`ENV`) ou tabela do banco (`DB`) |
| Status | `proposta` (default em vigor, aguardando aprovação) ou `aprovada` |
| Aprova | Papel responsável pela aprovação |

## Regras gerais

1. Toda decisão `proposta` usa o comportamento mais conservador: na dúvida, o sistema **não cobra, não envia e não afirma**.
2. Nenhuma decisão, aprovada ou não, autoriza escrita no GitHub (merge, push, comentário, label ou review).
3. Uma decisão só muda de `proposta` para `aprovada` por PR que altere este arquivo, citando quem aprovou.
4. Valores de produto (prazos, frequências, limites) sempre ficam em configuração, nunca fixos no código. Ajuste técnico igual em todo ambiente (timeout, tentativas, concorrência, pool) é constante no código.

## 1. Piloto GitHub

| # | Decisão | Default | Configuração | Status | Aprova |
|---|---|---|---|---|---|
| G1 | Organização monitorada | Apenas a organização em que a GitHub App estiver instalada | `ENV GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID` | proposta | Diretor |
| G2 | Repositórios do piloto | Nenhum repositório monitorado até ser cadastrado explicitamente | `DB repositories` | proposta | Diretor |
| G3 | Permissões da GitHub App | Somente leitura: Metadata, Pull requests, Checks, Commit statuses | Configuração da App no GitHub | proposta | Diretor |
| G4 | Leitura de regras de proteção da branch | Desligada; sem ela, o sistema nunca declara o merge liberado. Ligada, lê os rulesets; a proteção clássica só é lida se a App tiver Administration (read), e sem isso a branch com proteção clássica fica não verificável | `ENV GITHUB_READ_BRANCH_RULES=false` | proposta | Diretor |
| G5 | Eventos de webhook assinados | `pull_request`, `pull_request_review`, `pull_request_review_thread`, `check_suite`, `check_run`, `status`, `installation`, `installation_repositories` | Configuração da App no GitHub | proposta | Gerente |

## 2. Regras de merge

| # | Decisão | Default | Configuração | Status | Aprova |
|---|---|---|---|---|---|
| M1 | Reviews mínimas para considerar aprovado | 1 aprovação e nenhuma `changes requested` vigente | `DB projects.required_approvals` | proposta | Gerente |
| M2 | Checks obrigatórios | Todos os checks do commit `head` precisam ter concluído com sucesso | `DB repositories.required_checks` (lista vazia = todos) | proposta | Gerente |
| M3 | Regra não verificável (sem permissão, API indisponível, `mergeable = null`) | Estado `desconhecido`: não gera cobrança e não declara merge liberado | Fixo (regra de segurança) | proposta | Diretor |
| M4 | Merge queue | Não suportada no MVP; repositório com merge queue nunca é declarado liberado | Fixo no MVP | proposta | Gerente |
| M5 | Limite de uso da API REST | Reconciliação respeita `X-RateLimit-Remaining`; abaixo de 10% da cota, só webhook | `ENV GITHUB_RATE_LIMIT_RESERVE_RATIO=0.1` | proposta | Gerente |
| M6 | Frequência da reconciliação de PRs | A cada 15 minutos por repositório | `ENV RECONCILE_INTERVAL_MINUTES=15` | proposta | Gerente |

## 3. Responsabilidades

| # | Decisão | Default | Configuração | Status | Aprova |
|---|---|---|---|---|---|
| R1 | Responsável pelo merge | O autor do PR | `DB projects.merge_owner_user_id` (vazio = autor, ou um usuário fixo) | proposta | Gerente |
| R2 | Review pedida a um time do GitHub | Pendência do time, sem aviso individual | `DB projects.notify_team_reviews=false` | proposta | Gerente |
| R3 | PR em draft | Não gera pendência de review | Fixo | proposta | Gerente |
| R4 | Autor ou revisor sem cadastro interno | Pendência registrada, sem aviso | Fixo | proposta | Gerente |

## 4. Prazos

| # | Decisão | Default | Configuração | Status | Aprova |
|---|---|---|---|---|---|
| P1 | Prazo para primeira review | 24 horas úteis | `ENV SLA_REVIEW_HOURS=24` | proposta | Gerente |
| P2 | Prazo para correção após `changes requested` | 48 horas úteis | `ENV SLA_CHANGES_HOURS=48` | proposta | Gerente |
| P3 | Prazo para resolver conflito ou check falhando | 24 horas úteis | `ENV SLA_BLOCKER_HOURS=24` | proposta | Gerente |
| P4 | Prazo para merge após liberado | 24 horas úteis | `ENV SLA_MERGE_HOURS=24` | proposta | Gerente |
| P5 | Repetição do aviso no mesmo ciclo | Aviso imediato e lembrete depois do prazo; depois, no máximo um lembrete a cada 24 horas enquanto a pendência continuar aberta | `ENV NOTIFICATION_REMINDER_HOURS=24` | proposta | Gerente |
| P6 | Dias úteis | Segunda a sexta, sem feriados | `ENV BUSINESS_DAYS=1,2,3,4,5` | proposta | Gerente |
| P7 | Horário comercial | 09:00 às 18:00; avisos só dentro dele | `ENV BUSINESS_HOURS_START=09:00`, `BUSINESS_HOURS_END=18:00` | proposta | Gerente |
| P8 | Fuso horário | `America/Sao_Paulo` | `ENV TZ=America/Sao_Paulo` | proposta | Gerente |
| P9 | Início da contagem | Momento em que a ação foi pedida, nunca a abertura do PR | Fixo (regra de produto) | proposta | Gerente |
| P10 | Escalonamento | Pendência aberta há mais de 72 horas úteis gera aviso à gestão (gerente e diretor) | `ENV ESCALATION_HOURS=72` | proposta | Gerente |

## 5. Acesso

| # | Decisão | Default | Configuração | Status | Aprova |
|---|---|---|---|---|---|
| A1 | Papéis | `MEMBER` (assessor), `DEVELOPMENT_MANAGER` (gerente), `PROJECT_DIRECTOR` (diretor) | `DB users.role` | proposta | Diretor |
| A2 | Visão do assessor | Somente projetos com vínculo ativo | Fixo | proposta | Diretor |
| A3 | Visão de gerente e diretor | Leitura de todos os projetos | Fixo | proposta | Diretor |
| A4 | Administração (usuários, projetos, repositórios, vínculos, grupos e prazos) | Gerente e diretor; ninguém altera o próprio papel | Fixo | proposta | Diretor |
| A5 | Onboarding | Gerente ou diretor cadastra o usuário e o vínculo; o usuário vincula o Telegram pelo fluxo verificado | Processo | proposta | Diretor |
| A6 | Revogação | Inativar o usuário ou encerrar o vínculo corta consultas e avisos imediatamente | Fixo | proposta | Diretor |
| A7 | Rota ou comando sem regra de acesso | Negado | Fixo (regra de segurança) | proposta | Diretor |

## 6. Telegram e n8n

| # | Decisão | Default | Configuração | Status | Aprova |
|---|---|---|---|---|---|
| T1 | Canal dos avisos | Somente mensagem privada | `ENV NOTIFICATIONS_PRIVATE_ONLY=true` | proposta | Diretor |
| T2 | Avisos em grupo | Desligados; quando ligados, só para grupos cadastrados e autorizados | `ENV NOTIFICATIONS_GROUPS_ENABLED=false`, `DB` de grupos autorizados | proposta | Diretor |
| T3 | Conteúdo da mensagem | Projeto, repositório, número do PR, tipo de pendência, tempo em aberto e link. O título só entra quando o projeto permitir | `DB projects.expose_pr_title=false` | proposta | Diretor |
| T4 | Capacidade do n8n | Até 1 mensagem por segundo, com fila e backoff em `429` | `ENV N8N_MAX_RATE_PER_SECOND=1` | proposta | Gerente |
| T5 | Autenticação sistema ↔ n8n | Token de serviço no header `Authorization: Bearer`, um para cada direção e nunca o mesmo valor: sistema → n8n e n8n → sistema. Nenhum reaproveita credencial do GitHub ou do Telegram | `ENV N8N_WEBHOOK_URL`, `N8N_SERVICE_TOKEN`, `BOT_BACKEND_SERVICE_TOKEN` | proposta | Diretor |
| T6 | Canal de consultas e administração | API autenticada consumida pelo n8n (comandos do bot); administração por API restrita a gerente e diretor | Processo | proposta | Diretor |
| T7 | Confirmação da vinculação | Depois do OAuth, a pessoa confere as duas contas e confirma antes de o vínculo ser gravado | Fixo (regra de segurança) | proposta | Diretor |

## 7. Infraestrutura

| # | Decisão | Default | Configuração | Status | Aprova |
|---|---|---|---|---|---|
| I1 | Hospedagem | Um servidor com Docker Compose (app, PostgreSQL, Redis) atrás de Nginx com HTTPS | Infra | proposta | Diretor |
| I2 | Backup do PostgreSQL | Dump diário, retenção de 7 dias, cópia fora do servidor | Infra | proposta | Diretor |
| I3 | RPO / RTO | RPO 24 h / RTO 4 h | Infra | proposta | Diretor |
| I4 | Redis | Sem persistência obrigatória; filas são recriadas a partir do banco | Infra | proposta | Gerente |
| I5 | Orçamento | Sem custo adicional além do servidor existente | — | proposta | Diretor |

## 8. Retenção de dados

| # | Dado | Default | Configuração | Status | Aprova |
|---|---|---|---|---|---|
| D1 | `webhook_events` | 30 dias | `ENV RETENTION_WEBHOOK_EVENTS_DAYS=30` | proposta | Diretor |
| D2 | `notifications` | 90 dias | `ENV RETENTION_NOTIFICATIONS_DAYS=90` | proposta | Diretor |
| D3 | PRs fechados, reviews e pendências encerradas | 180 dias após o fechamento | `ENV RETENTION_CLOSED_PRS_DAYS=180` | proposta | Diretor |
| D4 | `audit_logs` | 1 ano | `ENV RETENTION_AUDIT_LOGS_DAYS=365` | proposta | Diretor |
| D5 | Tokens de vinculação Telegram | Removidos após uso ou expiração (10 minutos), na rotina diária de retenção | `ENV TELEGRAM_LINK_TOKEN_TTL_MINUTES=10` | proposta | Diretor |
| D6 | Conteúdo nunca persistido | Payload completo de webhook, diff, código, comentários, logs de CI, tokens OAuth | Fixo (regra de segurança) | aprovada | — |

## Pendências antes de produção

Todas as decisões acima precisam estar `aprovadas` (ou conscientemente mantidas no default) antes do piloto descrito na issue de homologação. Até lá, o sistema roda apenas em ambiente de desenvolvimento e homologação.
