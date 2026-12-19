# Deploy (servidor próprio: Docker Swarm + Traefik)

Demo pública isolada do Pulse. Documentação completa em [docs/DEPLOY.md](../docs/DEPLOY.md).

- **Imagem**: `Dockerfile` multi-stage, base `node:24-alpine` fixada por digest. Roda como `node` (não-root), funciona com rootfs somente leitura e tem healthcheck em `/health`. O padrão é `PUBLIC_DEMO=true`: SQLite em memória por visitante, nada gravado em disco.
- **CI/CD**: `.github/workflows/image.yml` publica `ghcr.io/<owner>/web-push-campaign-platform` somente em tags `v*` ou execução manual, na sequência testes → build → push (SBOM + provenance) → smoke test do digest → attestation.
- **Stack**: `deploy/swarm/pulse-stack.yml` usa a rede própria `pulse_edge`, sem acesso aos bancos dos demais serviços. O `SESSION_SECRET` vem por Docker secret, e as chaves VAPID derivam dele, permanecendo estáveis entre restarts. Limite de 384 MiB; update e rollback em `start-first`.

```sh
# no servidor, uma vez
docker network create --driver overlay pulse_edge          # e conectar o Traefik a esta rede
openssl rand -base64 48 | docker secret create pulse_session_secret -
# deploy fixado por digest
PULSE_TAG='1.1.0@sha256:<digest>' docker stack deploy --resolve-image never -c deploy/swarm/pulse-stack.yml pulse
```
