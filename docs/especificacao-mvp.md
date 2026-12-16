# Unect PR Assistant — Especificação técnica e funcional

Fonte: arquivo de planejamento fornecido pelo usuário (15/12/2026). Status: proposta de MVP, não implementação concluída.

> Consulte a especificação completa anexada no planejamento original; esta versão inicial preserva objetivos, decisões de stack e escopo. Valores de SLA, regras de merge e operação são propostas sujeitas à validação.

## Objetivo
Monitorar PRs autorizados no GitHub, identificar quem precisa agir para o PR avançar e notificar pelo Telegram usando o n8n existente.

## Stack e decisões-base
- NestJS + TypeScript; monólito modular com Ports & Adapters
- PostgreSQL + TypeORM; migrations versionadas (sem synchronize em produção)
- Redis + BullMQ e rotinas agendadas
- GitHub App privada, permissões mínimas read-only, REST API via Octokit, webhooks e reconciliação periódica
- GitHub OAuth para identificar membro e vincular conta Telegram
- RBAC (assessor, gerente, diretor) mais autorização por vínculo ativo ao projeto
- n8n como adaptador de notificação Telegram
- Docker Compose, Nginx e HTTPS
- Sem merge automático, escrita no GitHub, frontend, GraphQL, Keycloak ou IA no MVP

## Entregas MVP
Cadastro de usuários/projetos/repos/vínculos; associação GitHub-Telegram verificada; webhooks idempotentes; sincronização de PRs; estados de revisão/correção/conflito/checks/aprovação/merge; notificações deduplicadas; consultas autorizadas; auditoria, observabilidade, testes e deployment reproduzível.

## Regras de segurança e confiança
Deny-by-default; revalidar autorização ao consultar/enviar; não confiar em IDs de projeto do cliente; nunca declarar merge liberado com dados incompletos; não armazenar diffs/código/comentários/logs CI; segredos fora do Git; avisos privados por padrão e grupos apenas autorizados.

## Pendências de validação antes de produção
Decisões, defaults conservadores e status de aprovação ficam em [decisoes.md](decisoes.md).

Confirmar repositórios piloto e permissões da App; políticas reais de review/check/merge e limites da REST API; responsável pelo merge; SLAs/dias úteis/fuso; matriz administrativa; processo de cadastro e revogação; bot/grupos e privacidade; capacidade n8n; infraestrutura, backups, retenção e orçamento.
