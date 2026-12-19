# Demonstração pública e deploy

## Modo `PUBLIC_DEMO`

Com `PUBLIC_DEMO=true` o servidor deixa de usar o banco em disco e passa a criar um **ambiente isolado por visitante**:

```mermaid
flowchart LR
  V1[Visitante A] -- cookie assinado sbx=A --> G
  V2[Visitante B] -- cookie assinado sbx=B --> G
  G[Gateway público<br/>rate limit por IP · criação limitada<br/>login por senha desativado] --> SA[App + SQLite em memória A]
  G --> SB[App + SQLite em memória B]
  T[Agendador único 5 s] --> SA & SB
```

- **"Explorar demonstração"** cria o ambiente: SQLite em memória com os mesmos dados fictícios do seed e uma instância própria da aplicação (as mesmas rotas e serviços da versão self-hosted).
- O id do ambiente vai no cookie de sessão HMAC (`HttpOnly`, `Secure`, `SameSite=Strict`); sem a assinatura não há acesso a outro ambiente.
- Ambientes expiram após `PUBLIC_DEMO_IDLE_MINUTES` (30) sem uso; com `PUBLIC_DEMO_MAX_SANDBOXES` (40) ocupados, o menos usado é descartado. Cada banco é limitado a 8 MiB (`max_page_count`).
- **Push real** só existe para inscrições criadas no próprio ambiente (o navegador do visitante) e é limitado a `PUBLIC_DEMO_REAL_PUSH_LIMIT` (10) envios por ambiente. Contatos fictícios nunca usam a rede.
- Desativados: login por senha e ingestão por `X-Api-Key`. Nenhuma rota expõe segredos.
- Limites: 300 req/min por IP; 15 ambientes novos por hora por IP; 60 escritas/min por ambiente.
- Um único segredo: `SESSION_SECRET` (Docker secret); as chaves VAPID são derivadas dele (HMAC), estáveis entre reinícios.

A versão self-hosted (`PUBLIC_DEMO=false`, padrão) não muda: login por senha, banco em disco, API de eventos por chave.

## Deploy em servidor próprio (Docker Swarm + Traefik)

```mermaid
flowchart LR
  U[Visitante] -- HTTPS --> T[Traefik v3<br/>Let's Encrypt]
  T -- rede overlay isolada pulse_edge --> P[Pulse<br/>node:24-alpine · usuário node<br/>rootfs somente-leitura · 384 MiB]
  GH[GitHub Actions] -- tag v* --> R[(GHCR<br/>imagem + SBOM + provenance)]
  R -- digest aprovado --> P
```

- **Imagem** ([`Dockerfile`](../Dockerfile)): multi-stage (build do front → deps de produção da API → runtime mínimo), base `node:24-alpine` fixada por digest, roda como `node`, healthcheck em `/health`, padrão `PUBLIC_DEMO=true`.
- **CI/CD** ([`.github/workflows/image.yml`](../.github/workflows/image.yml)): só em tags `v*` (ou manual): testes → build → push no GHCR com SBOM e provenance → smoke test do digest publicado (rootfs somente-leitura, usuário não-root) → attestation.
- **Stack** ([`deploy/swarm/pulse-stack.yml`](../deploy/swarm/pulse-stack.yml)): rede própria `pulse_edge` (o Pulse não alcança outros serviços do servidor), `SESSION_SECRET` via Docker secret, `read_only` + `tmpfs /tmp`, limite de 384 MiB, update/rollback `start-first`, TLS automático pelo Traefik.

```sh
# no servidor (uma vez)
docker network create --driver overlay pulse_edge      # e conectar o Traefik a esta rede
openssl rand -base64 48 | docker secret create pulse_session_secret -
# deploy/atualização sempre pelo digest aprovado
PULSE_TAG='1.1.0@sha256:<digest>' docker stack deploy --resolve-image never -c deploy/swarm/pulse-stack.yml pulse
# rollback
docker service rollback pulse_pulse
```

`TRUST_PROXY=1` (um salto: Traefik). `GET /v1/demo/ip` devolve o IP do próprio visitante visto pelo servidor — serve para conferir o encadeamento do proxy.
