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

**Administration** fica de fora. Ela só seria necessária para ler a proteção clássica de branch, e isso depende de aprovação (decisão G4). As regras de branch são lidas pela API de rulesets (`GET /repos/{owner}/{repo}/rules/branches/{branch}`), e só quando `GITHUB_READ_BRANCH_RULES=true`. Sem essa leitura, o sistema nunca declara o merge liberado.

Permissões de organização e de conta: nenhuma.

## Eventos de webhook

Assine só estes eventos (decisão G5). O processamento entra na issue do webhook.

- `pull_request`
- `pull_request_review`
- `pull_request_review_thread`
- `check_suite`
- `check_run`
- `status`
- `installation_repositories`

## Criar a App e configurar o sistema

1. Em **Settings → Developer settings → GitHub Apps → New GitHub App** da organização, marque as permissões e os eventos acima.
2. Em **Where can this GitHub App be installed?**, escolha **Only on this account**.
3. Gere uma **private key** (arquivo `.pem`) e anote o **App ID**.
4. Instale a App só nos repositórios do piloto (decisão G2) e anote o **installation ID**, que é o número no fim da URL da instalação.
5. Preencha as variáveis:

| Variável | Obrigatória | Descrição |
|---|---|---|
| `GITHUB_APP_ID` | sim | App ID |
| `GITHUB_APP_INSTALLATION_ID` | sim | ID da instalação na organização (decisão G1) |
| `GITHUB_APP_PRIVATE_KEY` | sim | Conteúdo do `.pem`. Aceita quebras de linha reais ou escritas como `\n` |
| `GITHUB_API_URL` | não | Padrão `https://api.github.com`; só HTTPS |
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
| `getBranchRules` | `GET /repos/{owner}/{repo}/rules/branches/{branch}` |
| `lastRateLimit` | Último `X-RateLimit-*` recebido, sem chamar a API |

- **Token de instalação**: gerado a partir da chave privada e guardado em memória por 59 minutos (ele vale 60). Um token novo só é pedido quando o anterior está para expirar.
- **Paginação**: toda listagem pede 100 itens por página e segue o header `Link` até o fim.
- **Rate limit**: em `429`, ou em `403` com `Retry-After` ou `X-RateLimit-Remaining: 0`, o cliente espera o tempo pedido (`Retry-After` ou o `X-RateLimit-Reset`) e tenta de novo. Se o GitHub pedir mais de 60 segundos, o cliente não espera dentro do processo: ele falha com `RATE_LIMITED` e `retryAfterSeconds`, para a fila reagendar.
- **Indisponibilidade**: `500`, `502`, `503`, `504` e falha de rede têm backoff exponencial com jitter (500 ms, 1 s, 2 s, cada um mais até o mesmo valor aleatório).
- **Limite**: no máximo 4 tentativas por requisição.
- **ETag**: todo `GET` guarda o `ETag` da resposta (até 500 respostas, as menos usadas saem primeiro) e reenvia em `If-None-Match`. Um `304` reaproveita a resposta guardada e não consome a cota.
- **Erros**: toda falha vira `GithubError` com `kind` (`NOT_FOUND`, `FORBIDDEN`, `RATE_LIMITED`, `UNAVAILABLE` ou `UNEXPECTED`), a rota sem valores (`GET /repos/{owner}/{repo}/pulls/{pull_number}`) e o status. O erro não carrega a requisição original, então não carrega headers nem token.
- **O que o adapter devolve**: só os campos de que o sistema precisa. Corpo de PR, texto de review, saída de check e diff nunca saem dele (decisão D6).
- **Logs**: cada nova tentativa gera um aviso com rota, status, tentativa e espera. Nunca com token, chave privada ou headers. Um teste verifica isso.
