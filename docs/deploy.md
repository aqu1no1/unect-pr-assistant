# Deploy

Um servidor com Docker Compose: app, PostgreSQL, Redis e Nginx com HTTPS (decisão I1). O arquivo é o `docker-compose.prod.yml`; a imagem vem do release (`ghcr.io/aqu1no1/unect-pr-assistant:X.Y.Z`).

## Serviços

| Serviço | Imagem | Exposto | Observação |
|---|---|---|---|
| `nginx` | `nginx:1.29-alpine` | 80 e 443 | TLS, redireciona HTTP para HTTPS, bloqueia `/metrics` |
| `app` | release | só na rede interna | sobe depois do `migrate`; healthcheck em `/health/live` |
| `migrate` | release | — | roda `migration:run` uma vez a cada `up` e sai |
| `postgres` | `postgres:17-alpine` | — | volume `postgres-data` |
| `redis` | `redis:8-alpine` | — | senha obrigatória, sem persistência (decisão I4) |

- `app` e `migrate` rodam como `node`, com sistema de arquivos só leitura, sem capabilities e com `no-new-privileges`.
- Nenhuma porta de banco ou Redis é publicada no host.
- O CI sobe essa mesma stack a cada PR, com certificado autoassinado, e testa backup e restore num ambiente limpo (job *Container build and scan*).

## Preparar o servidor

1. Docker Engine e o plugin Compose.
2. DNS do domínio apontando para o servidor; portas 80 e 443 abertas.
3. Uma pasta com `docker-compose.prod.yml` e `deploy/` desta versão, e o `.env` (permissão `600`).
4. Certificado em `TLS_DIR` com `fullchain.pem` e `privkey.pem`. Com Let's Encrypt, `TLS_DIR=/etc/letsencrypt/live/<domínio>`. A renovação pelo webroot usa `ACME_WEBROOT` (padrão `./deploy/acme`), já servido em `/.well-known/acme-challenge/`:

```bash
certbot certonly --webroot -w ./deploy/acme -d pr.example.com
docker compose -f docker-compose.prod.yml exec nginx nginx -s reload
```

## `.env` de produção

O mesmo arquivo serve ao Compose e à aplicação. Além das variáveis do [README](../README.md#variáveis-de-ambiente):

| Variável | Uso |
|---|---|
| `APP_IMAGE` | Imagem do release, sempre com a versão: `ghcr.io/aqu1no1/unect-pr-assistant:0.1.0` |
| `SERVER_NAME` | Domínio público, o mesmo de `APP_PUBLIC_URL` |
| `TLS_DIR` | Pasta com `fullchain.pem` e `privkey.pem` |
| `ACME_WEBROOT` | Pasta do desafio do Let's Encrypt (opcional) |
| `HTTP_PORT`, `HTTPS_PORT` | Portas do host para o Nginx (padrão `80` e `443`) |
| `REDIS_PASSWORD` | Obrigatória aqui |

Variáveis exportadas no shell têm prioridade sobre o `.env` na interpolação do Compose: rode o deploy num shell sem `POSTGRES_*` ou `REDIS_*` exportados.

`POSTGRES_HOST`, `POSTGRES_PORT`, `REDIS_HOST` e `REDIS_PORT` são fixados pelo Compose e podem ficar fora do `.env`. `NODE_ENV` é sempre `production`.

## Subir e atualizar

```bash
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d --wait
curl -fsS https://pr.example.com/health/ready
```

- O `up` roda o `migrate` antes do `app`. Se uma migration falha, o `up` para com erro e o `app` não é recriado com a imagem nova; veja [rollback](release.md#rollback).
- Para conferir antes: `docker compose -f docker-compose.prod.yml run --rm migrate node node_modules/typeorm/cli.js migration:show -d dist/database/data-source.js`.
- Logs: `docker compose -f docker-compose.prod.yml logs -f app`.

## Backup

Dump diário com retenção de 7 dias e cópia fora do servidor (decisão I2; RPO 24 h, RTO 4 h, decisão I3). Exemplo de cron no host:

```bash
0 2 * * * cd /srv/unect-pr-assistant && docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner' > backups/unect-$(date +\%F).dump && find backups -name 'unect-*.dump' -mtime +7 -delete
```

- O dump não tem segredos da aplicação, mas tem nomes, logins do GitHub e IDs do Telegram: guardar a cópia externa criptografada.
- O Redis não entra no backup: as filas são recriadas a partir do banco no boot.

## Restore

Num ambiente limpo (ou depois de `down -v`):

```bash
docker compose -f docker-compose.prod.yml up -d --wait postgres
docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error' < backups/unect-AAAA-MM-DD.dump
docker compose -f docker-compose.prod.yml up -d --wait
```

- Depois do restore, o `migrate` aplica só as migrations mais novas que o dump.
- Entregas `RECEIVED` e avisos `PENDING` voltam para as filas na reidratação do boot; a reconciliação corrige o que mudou no GitHub desde o dump.
- Testar o restore a cada mudança de versão do PostgreSQL e, no mínimo, uma vez por trimestre.
