# Pull Request

## 📌 Descrição

<!-- Descreva claramente o que esta PR implementa ou corrige. -->

---

## 🏷 Tipo de PR

Marque uma opção:

- [ ] 🐛 Bugfix
- [ ] ✨ Feature
- [ ] ♻️ Refactor
- [ ] ⚡ Performance
- [ ] 🧪 Testes
- [ ] 📚 Documentação
- [ ] 🔧 Chore
- [ ] 🚨 Hotfix
- [ ] 🛡️ Segurança
- [ ] 🗃️ Banco de dados / Migration

---

## 🔗 Issues relacionadas

- Closes #
- Relacionada a #

---

## 🧠 Contexto

<!-- Qual problema ou necessidade esta mudança atende? -->

---

## 🛠️ Mudanças técnicas

<!-- Resuma módulos, contratos, integrações e decisões relevantes. -->

- 

---

## 📋 Checklist

### Código e arquitetura

- [ ] Código segue as convenções do projeto e mantém responsabilidades modulares
- [ ] Imports corretos: `@/` entre módulos de `src/`, `@test/` para `test/`, `./` só na mesma pasta ou subpastas, nunca `../`, e final `.js`
- [ ] Integrações externas ficam atrás de ports/providers/adapters quando aplicável
- [ ] Entradas e configurações são validadas; erros têm tratamento adequado
- [ ] Não há console.log, código morto ou comentários desnecessários
- [ ] Não registrei tokens, segredos, payloads sensíveis ou dados pessoais nos logs
- [ ] Não introduzi permissões de escrita no GitHub nem ações automáticas de merge
- [ ] Consultas e jobs respeitam RBAC e vínculo ativo ao projeto
- [ ] Jobs e webhooks são idempotentes quando aplicável

### Banco de dados

- [ ] Criei/atualizei migration versionada e reversível, se necessário
- [ ] Constraints e índices foram considerados
- [ ] Não habilitei synchronize: true para produção
- [ ] Dados persistidos respeitam minimização e retenção

### Qualidade

- [ ] Rodei pnpm lint
- [ ] Rodei pnpm format / verificação de formatação
- [ ] Rodei pnpm typecheck
- [ ] Rodei pnpm test e os testes passaram
- [ ] Adicionei/atualizei testes unitários, integração ou contrato para a mudança
- [ ] Build passou localmente
- [ ] CI passou

### Segurança e operação

- [ ] Webhooks validam assinatura sobre o raw body, se aplicável
- [ ] Segredos não foram incluídos no código, fixtures, logs ou .env.example
- [ ] Autorização é revalidada antes de consultas/envios assíncronos, se aplicável
- [ ] Health checks, logs sanitizados e métricas foram atualizados, se aplicável
- [ ] Documentação (README.md, docs/, configuração) foi atualizada, se necessário

### Configuração

- [ ] Novas variáveis foram documentadas no .env.example sem valores secretos
- [ ] Configuração falha de forma clara quando obrigatória está ausente ou inválida

---

## 🧪 Como validar

<!-- Passos para reproduzir/testar. Não incluir credenciais reais. -->

1. 

---

## 📸 Evidências (se aplicável)

<!-- Logs sanitizados, exemplos de request/response fictícios ou métricas; nunca incluir segredos/dados reais. -->

---

## 🚀 Observações adicionais / riscos / rollout

<!-- Migrações, compatibilidade, feature flags, rollback ou pontos que precisam de atenção. -->
