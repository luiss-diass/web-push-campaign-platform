# Pulse — Web Push Campaign Platform

<sub><a href="README.md">English</a> · Português</sub>

[![CI](https://github.com/luiss-diass/web-push-campaign-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/luiss-diass/web-push-campaign-platform/actions/workflows/ci.yml) ![Licença: MIT](https://img.shields.io/badge/license-MIT-informational) ![Node](https://img.shields.io/badge/node-%E2%89%A522.13-informational)

**🔗 Demo ao vivo: [pulse.mizartecnologia.com.br](https://pulse.mizartecnologia.com.br)** — clique em **Explorar demonstração** (sem cadastro; cada visitante recebe um ambiente isolado com dados fictícios).

Plataforma de engajamento por **Web Push**: captura de inscrições, segmentação dinâmica, campanhas com agendamento, **automações disparadas por eventos** (ex.: carrinho abandonado) e métricas de entrega e clique — separando **dados reais** de **dados simulados**.

> Projeto demonstrativo de portfólio. Todo o código é original e todos os dados são sintéticos (nomes combinados aleatoriamente, e-mails `@example.com`, loja fictícia “Lumen Store”).

![Visão geral](docs/screenshots/01-overview.png)

<sub>Todas as métricas das capturas são **simuladas** (modo demonstrativo com dados sintéticos). Nenhum número representa resultado de negócio real.</sub>

## Por que este projeto

Notificações push são um canal de retenção de baixo custo, mas exigem várias peças funcionando juntas: o protocolo Web Push com VAPID, um service worker, gestão do ciclo de vida das inscrições (expiração 404/410), segmentação, controle de frequência e medição honesta. Este repositório implementa essas peças de ponta a ponta, num pacote que roda localmente com um comando e **sem serviços pagos**.

## Funcionalidades

| Área | O que faz |
|---|---|
| **Visão geral** | KPIs (inscrições ativas, aceitas pelo serviço de push, taxa de entrega, CTR), envios por dia, CTR por dia, funil, desempenho por origem; filtro **Todos / Reais / Simulados** e período 7/30/90 dias |
| **Campanhas** | Editor com pré-visualização da notificação, personalização (`{{first_name}}`), envio imediato, agendamento, cancelamento, duplicação, histórico com métricas e lista de entregas |
| **Segmentos** | Regras combináveis (tags *qualquer*/*todas*, plano, cidade, origem) com contagem de audiência em tempo real |
| **Contatos** | Busca, filtros por tag/plano/origem, paginação; criação de contatos fictícios (com dispositivo simulado opcional), edição de dados e tags, criação de tags, exclusão com histórico; ficha com inscrições, eventos e notificações recebidas |
| **Automações** | Gatilho por evento, atraso, **cancelamento por outro evento** (compra cancela carrinho abandonado), **cooldown por contato**, pausa/ativação, histórico de execuções filtrável por automação |
| **Eventos** | Simulador no painel + API servidor-a-servidor (`X-Api-Key`) com referência no próprio painel e em [`docs/API.md`](docs/API.md) |
| **Dispositivos reais** | Página pública de opt-in e opt-out (`/subscribe`), lista de navegadores inscritos, envio de teste e revogação pelo painel |
| **Modo demonstrativo** | ~420 contatos, ~480 inscrições, 12 campanhas, 5 automações e 30 dias de histórico sintético; botão “Recriar dados” preserva inscrições reais |

### Real × simulado

- **Inscrições simuladas** (`is_simulated = 1`) recebem um resultado sintético determinístico — **nenhuma chamada de rede**.
- **Inscrições reais** (criadas por um navegador em `/subscribe`) recebem notificações de verdade via Web Push/VAPID. O service worker reporta **exibição** e **clique**, que viram métricas reais.
- Todas as telas indicam a origem com selos *Real*/*Simulado* e o dashboard permite filtrar.
- Contatos criados no painel são sempre **simulados**: nunca recebem push real.

### Definição das métricas

| Métrica | Significado |
|---|---|
| **Aceita pelo serviço de push** | O serviço do navegador (FCM, Mozilla, Apple) respondeu 2xx. Não garante que a pessoa viu. |
| **Exibida** | O service worker mostrou a notificação e reportou a exibição. |
| **Clicada** | A pessoa abriu a notificação (reportado pelo service worker). |

Taxa de entrega = aceitas ÷ tentativas · taxa de exibição = exibidas ÷ aceitas · CTR = clicadas ÷ aceitas. Interações simuladas só contam depois que o horário gerado para elas passa (um envio recém-feito começa com 0 cliques).

## Demonstração pública

`PUBLIC_DEMO=true` transforma o servidor em uma demo pública segura: o botão **Explorar demonstração** (sem cadastro) dá a cada visitante um ambiente SQLite em memória isolado, com os mesmos dados fictícios e todos os módulos. Um visitante nunca vê as alterações de outro; push real só chega ao navegador do próprio visitante (com limite); login por senha e ingestão por chave ficam desativados; requisições e criação de ambientes têm rate limit; ambientes ociosos expiram em 30 min. No ar em <https://pulse.mizartecnologia.com.br>, hospedada em servidor próprio (Hetzner) com Docker Swarm + Traefik (HTTPS), a partir de uma imagem não-root e somente-leitura publicada no GHCR e implantada por digest — detalhes em [docs/DEPLOY.md](docs/DEPLOY.md).

## Como rodar

Pré-requisito: **Node.js ≥ 22.13** (usa `node:sqlite` nativo — sem Docker, sem banco externo).

```bash
npm install
npm run setup     # cria .env com chaves VAPID e segredos aleatórios (nada é impresso)
npm run build     # compila o front-end
npm start         # http://localhost:3000
```

Entre com `admin@demo.local` e a senha gerada em `ADMIN_PASSWORD` no arquivo `.env`. Na primeira execução o banco é populado com dados sintéticos.

**Teste de push real (2 minutos):** em *Dispositivos reais* → *Abrir página de inscrição* → permita notificações → volte e clique em *Enviar teste*, ou envie a campanha rascunho “Teste no meu navegador”. Funciona em `localhost` (contexto seguro) no Chrome, Edge, Firefox e Safari.

### Desenvolvimento

```bash
npm run dev       # API com --watch (3000) + Vite com HMR (5173, proxy para a API)
npm test          # 45 testes (node:test + supertest)
npm run seed      # recria os dados sintéticos
npm run screenshots   # validação visual no Chrome instalado (gera docs/screenshots)
npm run secrets:scan  # Gitleaks sobre os arquivos publicáveis
```

## Arquitetura

Monorepo npm workspaces: `apps/api` (Node 22+, Express 5, zod, helmet, web-push, SQLite) e `apps/web` (React 19, Vite, Tailwind CSS 4, Recharts). Detalhes, diagramas e decisões em [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
apps/api/src
├── app.js              composição (injeção de db, transporte de push e relógio)
├── routes/             public.js (opt-in, tracking) · admin.js (painel + eventos)
├── services/           campaigns · automations · segments · dispatcher · push · stats · scheduler
├── db/                 schema.sql · seed.js (dados sintéticos)
└── lib/                auth (sessão HMAC) · validate (zod) · template · random
apps/web
├── public/sw.js        service worker (exibe e rastreia)
├── subscribe.html      página pública de inscrição
└── src/pages/          Overview · Campaigns · Segments · Contacts · Automations · Events · Devices
```

## API (resumo)

| Método | Rota | Autenticação |
|---|---|---|
| `GET` | `/v1/public/config` | pública |
| `POST` | `/v1/public/subscriptions` · `/unsubscribe` · `/track` | pública (rate limit) |
| `POST` | `/v1/events` | sessão **ou** `X-Api-Key` |
| `GET/POST/PUT/DELETE` | `/v1/campaigns` · `/v1/segments` · `/v1/automations` · `/v1/contacts` | sessão |
| `POST` | `/v1/tags` · `/v1/subscriptions/:id/test` · `/v1/subscriptions/:id/revoke` | sessão |
| `POST` | `/v1/campaigns/:id/send` · `/schedule` · `/cancel` · `/duplicate` | sessão |
| `GET` | `/v1/stats/overview?source=all\|real\|simulated&days=30` | sessão |

Referência completa da ingestão de eventos (campos, respostas e semântica das automações): [`docs/API.md`](docs/API.md).

Exemplo de integração:

```bash
curl -X POST http://localhost:3000/v1/events \
  -H "Content-Type: application/json" -H "X-Api-Key: $EVENTS_API_KEY" \
  -d '{"type":"cart_abandoned","externalId":"sim-00001","payload":{"items":2,"total":"199,90"}}'
```

## Segurança

- Segredos só no `.env` (ignorado pelo git, permissão 600); `.env.example` sem valores.
- **Allowlist de serviços de push** (FCM, Mozilla, Apple, WNS) contra SSRF via endpoint de inscrição.
- Sessão HMAC-SHA256 em cookie `HttpOnly` + `SameSite=Strict`; comparação em tempo constante; rate limit no login e nas rotas públicas.
- Validação de entrada com zod em todas as rotas; SQL sempre parametrizado; URLs de clique restritas a caminhos relativos ou `https://`.
- Helmet com CSP restritiva (`script-src 'self'`), sem `x-powered-by`; limite de 32 KB no corpo JSON.
- Tags internas (ex.: VIP, tags criadas no painel) não aparecem nem podem ser autoatribuídas pela página pública (`is_public`).
- `npm audit`: 0 vulnerabilidades · Gitleaks: 0 achados (também roda no CI).

## Testes

45 testes automatizados (unidade + integração HTTP) cobrem autenticação, isolamento da demonstração pública (ambiente por visitante, sessão forjada, expiração, capacidade, rate limit, push real limitado), inscrição pública (idempotência, SSRF, tracking, interesses públicos × tags internas), segmentação, gestão de contatos (CRUD, filtros, validação), revogação de dispositivos, envio de campanha com separação real/simulado, expiração 410, agendamento, automações com atraso/cancelamento/cooldown, API de eventos (chave, validação, contato inexistente) e consistência das métricas (origens somam o total, funil monotônico, interações futuras não contam). Rodam em Node 22 e 24 (LTS). O envio real é testado com um transporte falso injetado — nenhum teste acessa a rede.

## Capturas

| | |
|---|---|
| ![Campanha](docs/screenshots/04-campaign-detail.png) | ![Automações](docs/screenshots/07-automations.png) |
| ![Segmentos](docs/screenshots/05-segments.png) | ![Inscrição](docs/screenshots/10-subscribe.png) |
| ![Contato](docs/screenshots/13-contact-edit.png) | ![Eventos](docs/screenshots/08-events.png) |

## Limitações do MVP

- Fila de envio em processo e SQLite: adequado para demonstração e volumes pequenos; produção em escala pediria fila dedicada e Postgres.
- Um único administrador (sem perfis de acesso) e sem multi-tenant.
- Automações de um passo (gatilho → notificação); sem editor visual de jornadas, A/B test ou recomendações automáticas.
- A demo pública roda em plano gratuito: hiberna após 15 min sem uso (a primeira visita leva ~1 min) e os ambientes de visitantes são temporários.

Detalhes em [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#limitações-conhecidas).

## Desenvolvimento assistido por IA

Este projeto foi desenvolvido com apoio de IA (Claude Code) sob minha direção: arquitetura, escopo e decisões são meus, e cada alteração foi revisada e validada pelos testes automatizados, varredura de segredos e verificações ponta a ponta descritos acima.

## Licença

MIT
