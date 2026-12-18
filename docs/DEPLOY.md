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
- Sem configuração manual: `SESSION_SECRET` é gerado pelo provedor e as chaves VAPID são derivadas dele (HMAC), estáveis entre reinícios.

A versão self-hosted (`PUBLIC_DEMO=false`, padrão) não muda: login por senha, banco em disco, API de eventos por chave.

## Render (plano gratuito)

O arquivo [`render.yaml`](../render.yaml) descreve o serviço (Blueprint): build `npm ci --include=dev && npm run build`, start `npm start`, health check `/health`, Node 24, `PUBLIC_DEMO=true`, `HOST=0.0.0.0`, `TRUST_PROXY=1`, `SESSION_SECRET` gerado.

1. Render → **New → Blueprint** → selecionar este repositório → **Apply**.
2. Ao terminar o build, a URL `https://<nome>.onrender.com` já serve o painel.

Limitações do plano gratuito: o serviço hiberna após 15 min sem tráfego (a primeira visita seguinte leva ~1 min), ambientes de visitantes são perdidos ao hibernar/reiniciar (são temporários por desenho), 512 MB de RAM e 750 h de instância por mês por workspace.

`GET /v1/demo/ip` devolve o IP do próprio visitante visto pelo servidor — serve para conferir `TRUST_PROXY` atrás do proxy do provedor.
