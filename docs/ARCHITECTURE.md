# Arquitetura

## Visão de componentes

```mermaid
flowchart LR
  subgraph Browser["Navegador do usuário final"]
    SP["/subscribe<br/>página de opt-in (React)"]
    SW["sw.js<br/>service worker"]
  end
  subgraph Admin["Painel (React SPA)"]
    UI["Visão geral · Campanhas · Segmentos<br/>Contatos · Automações · Eventos"]
  end
  EXT["Sistema externo<br/>(e-commerce, CRM)"]

  subgraph API["API Node.js / Express 5"]
    PUB["/v1/public/*<br/>rate limit + CORS allowlist"]
    ADM["/v1/* (sessão HMAC)"]
    EVT["POST /v1/events<br/>(sessão ou X-Api-Key)"]
    SEG["Segmentação<br/>regras → SQL parametrizado"]
    CMP["Campanhas"]
    AUT["Automações<br/>atraso · cancelamento · cooldown"]
    SCH["Agendador (5 s)"]
    DSP["Dispatcher"]
    SIM["Simulador determinístico"]
    WP["Transporte Web Push<br/>VAPID + allowlist de hosts"]
  end
  DB[("SQLite<br/>node:sqlite")]
  PS["Serviço de push do navegador<br/>(FCM · Mozilla · Apple · WNS)"]

  SP -- inscrição --> PUB
  SW -- exibida / clique --> PUB
  UI --> ADM
  EXT --> EVT
  EVT --> AUT
  ADM --> CMP & SEG & AUT
  SCH --> CMP & AUT
  CMP --> SEG
  CMP & AUT --> DSP
  DSP -- is_simulated = 1 --> SIM
  DSP -- is_simulated = 0 --> WP --> PS --> SW
  API --- DB
```

## Fluxo de uma automação (carrinho abandonado)

```mermaid
sequenceDiagram
  participant Loja as Sistema externo
  participant API
  participant DB as SQLite
  participant Agendador
  participant Push as Serviço de push
  participant SW as Service worker

  Loja->>API: POST /v1/events {type: cart_abandoned, payload}
  API->>DB: grava evento; cria execução pending (run_at = agora + 30 min)
  alt compra antes do prazo
    Loja->>API: POST /v1/events {type: purchase}
    API->>DB: execução pending → canceled
  else prazo vence
    Agendador->>DB: busca execuções vencidas
    Agendador->>API: renderiza template ({{first_name}}, {{payload.total}})
    API->>Push: Web Push (VAPID, TTL 1h) — só inscrições reais
    Push->>SW: evento push
    SW->>API: POST /v1/public/track {token, shown}
    SW->>API: POST /v1/public/track {token, click}
  end
```

## Modelo de dados

| Tabela | Papel |
|---|---|
| `contacts` | Pessoa (plano, cidade, `is_simulated`) |
| `subscriptions` | Inscrição push por navegador (`endpoint` único, chaves, status `active/expired/unsubscribed`) |
| `tags`, `contact_tags` | Interesses usados na segmentação; `is_public` define o que aparece na página de inscrição (tags criadas no painel são internas) |
| `segments` | Regras JSON validadas (tags qualquer/todas, plano, cidade, origem) |
| `campaigns` | Mensagem + segmento + ciclo de vida `draft → scheduled → sending → sent/failed` |
| `automations` | Gatilho por evento, atraso, evento de cancelamento, cooldown |
| `events`, `automation_runs` | Eventos recebidos e execuções (`pending/sent/canceled/skipped/failed`) |
| `deliveries` | Cada notificação: status, erro, `token` de rastreamento, `sent/shown/clicked_at`, `is_simulated` |

## Decisões

| Decisão | Motivo |
|---|---|
| **SQLite via `node:sqlite`** | Zero dependência nativa e zero serviço externo; roda com `npm install` em qualquer máquina com Node ≥ 22.13. A camada SQL é portável para Postgres. |
| **Dados simulados e reais na mesma base, marcados com `is_simulated`** | O produto é explorável sem navegador nem rede, mas as métricas nunca misturam origens sem o usuário escolher (filtro Todos/Reais/Simulados). |
| **Simulador determinístico por token** | Resultados reprodutíveis (testes estáveis) e distribuição plausível (≈94% entrega, 8–20% CTR). Nunca abre conexão de rede. |
| **Allowlist de hosts de push** | Um endpoint de inscrição é uma URL fornecida pelo cliente; sem allowlist o servidor poderia ser usado para SSRF. |
| **Sessão HMAC stateless em cookie HttpOnly/SameSite=Strict** | Sem dependência de store de sessão; SameSite=Strict + JSON-only mitiga CSRF. |
| **Ingestão de eventos com API key separada** | Integração servidor-a-servidor sem compartilhar credencial do painel. |
| **Injeção de dependências (`db`, `transport`, `clock`)** | Testes cobrem envio real (transporte falso), agendamento e cooldown (relógio controlado) sem esperar tempo real. |
| **Front-end servido pela própria API** | Um único endereço local; em desenvolvimento o Vite faz proxy. |
| **Roteador próprio (~40 linhas)** | Evita dependência para 10 rotas. |
| **web-push 3.6.x** | Linha madura e amplamente usada; a 4.0 foi lançada em nov/2026 e foi preterida por estabilidade. |

## Limitações conhecidas

- Fila em processo (sem worker distribuído); para alto volume, trocar `runPool` por fila (BullMQ/SQS) e SQLite por Postgres.
- Agendador de intervalo único: em múltiplas instâncias, a trava `UPDATE … WHERE status IN ('draft','scheduled')` evita envio duplo de campanha, mas execuções de automação precisariam de trava equivalente.
- Usuário administrador único definido por variável de ambiente (sem RBAC).
- Em entregas simuladas feitas ao vivo, exibição/clique são gravados com horário futuro (latência simulada); as métricas só os contam quando esse horário passa (função SQL `now_iso()` ligada ao relógio da aplicação).
- Migrações são aditivas e feitas na abertura do banco (sem ferramenta de migração); suficiente para o MVP.
- A simulação de eventos no painel lista os 100 contatos mais recentes; integrações usam a API por `externalId`.
