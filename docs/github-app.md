# GitHub App

O sistema lê o GitHub só como GitHub App, com tokens de instalação de curta duração. Nunca usa token pessoal. A integração **não tem nenhum endpoint de escrita**: nada de merge, comentário, label ou review. O que o sistema não pode chamar, ele não consegue alterar.

## Permissões mínimas

Configure a App com estas permissões de repositório (decisão G3) e nenhuma outra:

| Permissão | Acesso | Para quê |
|---|---|---|
| Metadata | Read-only | Obrigatória para toda App; também libera a leitura das regras de branch (rulesets) |
| Pull requests | Read-only | PRs, reviews e revisores pedidos |
| Checks | Read-only | Check runs do commit `head` |
| Commit statuses | Read-only | Status do commit `head` (CI que não usa Checks) |

**Administration** fica de fora por padrão. Ela só é necessária para ler a proteção clássica de branch (`GET /repos/{owner}/{repo}/branches/{branch}/protection`), e isso depende de aprovação (decisão G4). Sem ela, uma branch com proteção clássica fica com a regra `classic_branch_protection` em `unverifiableRules`, e o sistema não declara o merge liberado nesse repositório. Repositórios que usam só rulesets não precisam dela.

As regras só são lidas quando `GITHUB_READ_BRANCH_RULES=true`. Sem essa leitura, o sistema nunca declara o merge liberado.

Permissões de organização e de conta: nenhuma.

## Eventos de webhook

Assine só estes eventos (decisão G5). Como cada entrega é validada e processada: [guias/webhooks.md](guias/webhooks.md).

- `pull_request`
- `pull_request_review`
- `pull_request_review_thread`
- `check_suite`
- `check_run`
- `status`
- `installation_repositories` (registrado como ignorado: repositório só entra por cadastro, decisão G2)

## Criar a App e configurar o sistema

1. Em **Settings → Developer settings → GitHub Apps → New GitHub App** da organização, marque as permissões e os eventos acima.
2. Em **Where can this GitHub App be installed?**, escolha **Only on this account**.
3. Em **Webhook**, marque **Active** e preencha a **Webhook URL** com `https://<domínio>/webhooks/github`. Gere o **Webhook secret** com `openssl rand -hex 32`. Se a App pedir o **Content type**, use `application/json`.
4. Gere uma **private key** (arquivo `.pem`) e um **client secret**, e anote o **App ID** e o **Client ID**. Em **Callback URL**, preencha `https://<domínio>/api/telegram-links/callback`, usada na [vinculação do Telegram](guias/vinculacao-telegram.md). Deixe **Request user authorization (OAuth) during installation** desmarcado.
5. Instale a App só nos repositórios do piloto (decisão G2) e anote o **installation ID**, que é o número no fim da URL da instalação.
6. Preencha as variáveis:

| Variável | Obrigatória | Descrição |
|---|---|---|
| `GITHUB_APP_ID` | sim | App ID |
| `GITHUB_APP_INSTALLATION_ID` | sim | ID da instalação na organização (decisão G1) |
| `GITHUB_APP_PRIVATE_KEY` | sim | Conteúdo do `.pem`. Aceita quebras de linha reais ou escritas como `\n` |
| `GITHUB_APP_CLIENT_ID` | sim | Client ID da App |
| `GITHUB_APP_CLIENT_SECRET` | sim | Client secret gerado na App |
| `GITHUB_WEBHOOK_SECRET` | sim | O mesmo segredo configurado na App, com pelo menos 16 caracteres |
| `GITHUB_READ_BRANCH_RULES` | não | `false` (padrão) ou `true` (decisão G4) |

No `.env`, a chave cabe numa linha só, com `\n` no lugar das quebras. Este comando imprime a linha pronta para colar:

```bash
printf 'GITHUB_APP_PRIVATE_KEY=%s\n' "$(awk 'NF {printf "%s\\n", $0}' minha-app.private-key.pem)"
```

A aplicação valida a chave no boot, abrindo a chave de fato. Chave ausente ou inválida impede a aplicação de subir, e a mensagem de erro diz só o nome da variável, sem o valor. O `.pem` não vai para o repositório nem para a imagem: ele entra por variável de ambiente ou pelo gerenciador de segredos do servidor.

## Como o cliente funciona

O resto do código usa a porta `GITHUB_READ_PORT` (`src/github/github-read.port.ts`) e não conhece o Octokit. O adapter `OctokitGithubReadAdapter` é a única peça que fala com a API.

| Leitura | Endpoint |
|---|---|
| `listOpenPullRequests` | `GET /repos/{owner}/{repo}/pulls?state=open` |
| `getPullRequest` | `GET /repos/{owner}/{repo}/pulls/{number}` (inclui `mergeable`) |
| `listReviews` | `GET /repos/{owner}/{repo}/pulls/{number}/reviews` |
| `listRequestedReviewers` | `GET /repos/{owner}/{repo}/pulls/{number}/requested_reviewers` |
| `getCommitChecks` | `GET /repos/{owner}/{repo}/commits/{sha}/check-runs` e `.../status` |
| `getBranchRules` | `GET /repos/{owner}/{repo}/rules/branches/{branch}`, `GET .../branches/{branch}` e, se a branch for protegida, `GET .../branches/{branch}/protection` |
| `lastRateLimit` | Último `X-RateLimit-*` recebido, sem chamar a API |

- **Token de instalação**: gerado a partir da chave privada e guardado em memória por 59 minutos (ele vale 60). Um token novo só é pedido quando o anterior está para expirar.
- **Paginação**: toda listagem pede 100 itens por página e segue o header `Link` até o fim.
- **Timeout**: cada tentativa é cortada em `GITHUB_REQUEST_TIMEOUT_MS` (constante, 10 s) e conta como indisponibilidade.
- **Secondary rate limit**: `403` ou `429` com a mensagem de secondary rate limit e sem header de espera não é repetido dentro do processo. O cliente falha com `RATE_LIMITED` e `retryAfterSeconds: 60`, porque o GitHub pede pelo menos um minuto de espera.
- **Rate limit**: em `429`, ou em `403` com `Retry-After` ou `X-RateLimit-Remaining: 0`, o cliente espera o tempo pedido (`Retry-After` ou o `X-RateLimit-Reset`) e tenta de novo. Se o GitHub pedir mais de 60 segundos, o cliente não espera dentro do processo: ele falha com `RATE_LIMITED` e `retryAfterSeconds`, para a fila reagendar.
- **Indisponibilidade**: `500`, `502`, `503`, `504` e falha de rede têm backoff exponencial com jitter (500 ms, 1 s, 2 s, cada um mais até o mesmo valor aleatório).
- **Limite**: no máximo 4 tentativas por requisição.
- **ETag**: todo `GET` guarda o `ETag` da resposta (até 500 respostas, as menos usadas saem primeiro) e reenvia em `If-None-Match`. Um `304` reaproveita a resposta guardada e não consome a cota.
- **Erros**: toda falha vira `GithubError` com `kind` (`NOT_FOUND`, `FORBIDDEN`, `RATE_LIMITED`, `UNAVAILABLE` ou `UNEXPECTED`), a rota sem valores (`GET /repos/{owner}/{repo}/pulls/{pull_number}`) e o status. O erro não carrega a requisição original, então não carrega headers nem token.
- **O que o adapter devolve**: só os campos de que o sistema precisa. Corpo de PR, texto de review, saída de check e diff nunca saem dele (decisão D6).
- **Logs**: cada nova tentativa gera um aviso com rota, status, tentativa e espera. Nunca com token, chave privada ou headers. Um teste verifica isso.

## Regras de branch

`getBranchRules` devolve `null` quando a leitura está desligada ou quando o GitHub não deixa ler as regras. Fora isso, junta os rulesets e a proteção clássica num resumo só:

| Campo | De onde vem |
|---|---|
| `requiredApprovingReviewCount` | Maior número de aprovações exigido entre rulesets e proteção clássica |
| `requiredStatusChecks` | Checks obrigatórios, sem repetição |
| `requireUpToDateBranch` | Branch precisa estar atualizada com a base antes do merge |
| `requireCodeOwnerReview`, `requireLastPushApproval`, `requireConversationResolution`, `dismissStaleReviewsOnPush` | As exigências de review correspondentes |
| `mergeQueue` | O repositório usa merge queue (decisão M4: nunca declarado liberado) |
| `unverifiableRules` | Regras que o sistema não sabe avaliar ou não consegue ler |

Regras sem efeito no merge (`creation`, `deletion`, `non_fast_forward`, `required_linear_history`) são ignoradas. Qualquer outro tipo, como `required_deployments`, `update` ou `workflows`, entra em `unverifiableRules`, assim como restrição de push, branch travada e assinatura obrigatória da proteção clássica. Com `unverifiableRules` preenchido, o motor de pendências trata o merge como desconhecido (decisão M3).

