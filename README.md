# Pulse — Web Push Campaign Platform

<sub>English · <a href="README.pt-BR.md">Português</a></sub>

[![CI](https://github.com/luiss-diass/web-push-campaign-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/luiss-diass/web-push-campaign-platform/actions/workflows/ci.yml) ![License: MIT](https://img.shields.io/badge/license-MIT-informational) ![Node](https://img.shields.io/badge/node-%E2%89%A522.13-informational)

**🔗 Live demo: [pulse.mizartecnologia.com.br](https://pulse.mizartecnologia.com.br)** — click **Explore demo** (no sign-up; each visitor gets an isolated sandbox with synthetic data).

Self-hosted engagement platform built on **Web Push**: subscription capture, contact segmentation, scheduled campaigns, **event-triggered automations** (e.g. abandoned cart) and delivery/engagement analytics — with **real** and **simulated** data kept strictly apart.

> Portfolio project. All code is original and all data is synthetic (randomly combined names, `@example.com` e-mails, fictional store “Lumen Store”). The UI is in Brazilian Portuguese.

![Overview](docs/screenshots/01-overview.png)

<sub>Every metric in the screenshots is **simulated** (demo mode with synthetic data). No number represents a real business result.</sub>

## Why

Push notifications are a low-cost retention channel, but they only work when several pieces work together: the Web Push protocol with VAPID, a service worker, subscription lifecycle management (404/410 expiry), segmentation, frequency control and honest measurement. Pulse implements those pieces end to end, in a package that runs locally with one command and **no paid services**.

The product journey it covers:

1. **Capture** browser subscriptions (public opt-in / opt-out page).
2. **Identify and segment** contacts by interests (tags), plan, city and data origin.
3. **Receive events** from external systems through an authenticated API.
4. **Create personalized campaigns** (`{{first_name}}`), send now or schedule.
5. **Automate** messages from behavior: delays, cancel-on-event, per-contact cooldown.
6. **Track** acceptance by the push service, display and clicks.
7. **Compare** campaigns vs. automations, funnel and time-to-click to guide decisions.

## Features

| Area | What it does |
|---|---|
| **Overview** | KPIs (active subscriptions, accepted by push service, delivery rate, CTR), daily sends and CTR, funnel, performance by origin; filters **All / Real / Simulated** and 7/30/90 days |
| **Campaigns** | Editor with notification preview and personalization, draft editing, send now, scheduling, cancel, duplicate, history with metrics, click-latency chart and delivery list |
| **Segments** | Composable rules (tags *any*/*all*, plan, city, origin) with a live audience count |
| **Contacts** | Search, filters by tag/plan/origin, pagination; create fictitious contacts (optional simulated device), edit data and tags, create tags, delete with history; profile with subscriptions, events and received notifications |
| **Automations** | Event trigger, delay, **cancel on another event** (purchase cancels the abandoned-cart reminder), **per-contact cooldown**, pause/resume, run history filterable by automation |
| **Events** | In-panel simulator + server-to-server API (`X-Api-Key`), documented in the panel and in [`docs/API.md`](docs/API.md) |
| **Real devices** | Public opt-in/opt-out page (`/subscribe`), list of subscribed browsers, test send and revocation from the panel |
| **Demo mode** | ~420 contacts, ~480 subscriptions, 12 campaigns, 5 automations and 30 days of synthetic history; “Recreate data” keeps real subscriptions |

### Real vs. simulated

- **Simulated subscriptions** (`is_simulated = 1`) get a deterministic synthetic outcome — **no network call**.
- **Real subscriptions** (created by a browser on `/subscribe`) receive actual notifications via Web Push/VAPID. The service worker reports **display** and **click**, which become real metrics.
- Every screen labels origin with *Real*/*Simulado* badges, and the dashboard can filter by origin.
- Contacts created in the panel are always **simulated**: they never receive real pushes.

### Metric definitions

| Metric | Meaning |
|---|---|
| **Accepted by push service** | The browser's push service (FCM, Mozilla, Apple) returned 2xx. It does not mean the person saw it. |
| **Shown** | The service worker displayed the notification and reported it. |
| **Clicked** | The person opened the notification (reported by the service worker). |

Delivery rate = accepted ÷ attempts · show rate = shown ÷ accepted · CTR = clicked ÷ accepted. Simulated interactions only count once their generated timestamp has passed (a fresh send starts with 0 clicks).

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>/subscribe + service worker] -- subscription / tracking --> API
  X[External systems] -- POST /v1/events + X-Api-Key --> API
  A[Admin panel<br/>React SPA] -- session cookie --> API
  API[Express API] --> S[(SQLite<br/>node:sqlite)]
  API --> Q[Dispatcher + scheduler]
  Q -- real subscriptions --> P[Push services<br/>FCM · Mozilla · Apple]
  Q -- simulated subscriptions --> SIM[Deterministic simulator<br/>no network]
  P --> B
```

npm workspaces monorepo: `apps/api` (Node 22+, Express 5, zod, helmet, web-push, SQLite) and `apps/web` (React 19, Vite, Tailwind CSS 4, Recharts). The API serves the built panel and the public page on a single local address. Diagrams, data model and decisions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
apps/api/src
├── app.js              composition (injected db, push transport and clock)
├── public-demo.js      PUBLIC_DEMO gateway: one isolated in-memory workspace per visitor
├── routes/             public.js (opt-in, tracking) · admin.js (panel + events)
├── services/           campaigns · automations · segments · dispatcher · push · stats · scheduler
├── db/                 schema.sql · seed.js (synthetic data)
└── lib/                auth (HMAC session) · validate (zod) · template · random
apps/web
├── public/sw.js        service worker (display + tracking)
├── subscribe.html      public opt-in page
└── src/pages/          Overview · Campaigns · Segments · Contacts · Automations · Events · Devices
```

## Public demo mode

`PUBLIC_DEMO=true` turns the server into a safe public demo: an **Explore demo** button (no sign-up) gives each visitor an isolated in-memory SQLite workspace with the same synthetic data, all modules enabled. Visitors never see each other's changes; real push only reaches the visitor's own browser (capped); password login and API-key ingestion are disabled; requests and workspace creation are rate limited; idle workspaces expire after 30 min. Live at <https://pulse.mizartecnologia.com.br>, self-hosted on a Hetzner server with Docker Swarm + Traefik (HTTPS), from a non-root, read-only container image published to GHCR and deployed by digest — details in [docs/DEPLOY.md](docs/DEPLOY.md).

## Quick start

Requires **Node.js ≥ 22.13** (uses the built-in `node:sqlite` — no Docker, no external database).

```bash
npm install
npm run setup     # creates .env with VAPID keys and random secrets (nothing is printed)
npm run build     # builds the front end
npm start         # http://localhost:3000
```

Sign in with `admin@demo.local` and the password generated in `ADMIN_PASSWORD` inside `.env`. On first run the database is filled with synthetic data.

**Real push test (2 minutes):** *Dispositivos reais* → *Abrir página de inscrição* → allow notifications → go back and click *Enviar teste*, or send the draft campaign “Teste no meu navegador”. Works on `localhost` (secure context) in Chrome, Edge, Firefox and Safari.

### Development

```bash
npm run dev           # API with --watch (3000) + Vite HMR (5173, proxied to the API)
npm test              # 45 tests (node:test + supertest)
npm run seed          # recreates synthetic data
npm run screenshots   # visual check in the installed Chrome (writes docs/screenshots)
npm run secrets:scan  # Gitleaks over the publishable files
```

## API (summary)

| Method | Route | Auth |
|---|---|---|
| `GET` | `/v1/public/config` | public |
| `POST` | `/v1/public/subscriptions` · `/unsubscribe` · `/track` | public (rate limited) |
| `POST` | `/v1/events` | session **or** `X-Api-Key` |
| `GET/POST/PUT/DELETE` | `/v1/campaigns` · `/v1/segments` · `/v1/automations` · `/v1/contacts` | session |
| `POST` | `/v1/campaigns/:id/send` · `/schedule` · `/cancel` · `/duplicate` | session |
| `POST` | `/v1/tags` · `/v1/subscriptions/:id/test` · `/v1/subscriptions/:id/revoke` | session |
| `GET` | `/v1/stats/overview?source=all\|real\|simulated&days=30` | session |

Event ingestion reference (fields, responses, automation semantics): [`docs/API.md`](docs/API.md).

```bash
curl -X POST http://localhost:3000/v1/events \
  -H "Content-Type: application/json" -H "X-Api-Key: $EVENTS_API_KEY" \
  -d '{"type":"cart_abandoned","externalId":"sim-00001","payload":{"items":2,"total":"199,90"}}'
```

## Security

- Secrets only in `.env` (git-ignored, mode 600); `.env.example` has no values.
- **Push service allowlist** (FCM, Mozilla, Apple, WNS) against SSRF through the subscription endpoint.
- HMAC-SHA256 session in an `HttpOnly` + `SameSite=Strict` cookie; constant-time comparison; rate limiting on login and public routes.
- zod validation on every route; parameterized SQL; click URLs restricted to relative paths or `https://`.
- Helmet with a strict CSP (`script-src 'self'`), no `x-powered-by`; 32 KB JSON body limit.
- Internal tags (e.g. VIP, tags created in the panel) are hidden from and cannot be self-assigned through the public page (`is_public`).
- `npm audit`: 0 vulnerabilities · Gitleaks: 0 findings (also runs in CI).

## Tests

45 automated tests (unit + HTTP integration) cover authentication, public demo isolation (per-visitor workspaces, forged sessions, idle expiry, capacity, rate limits, capped real push), public subscription (idempotency, SSRF, tracking, public interests vs. internal tags), segmentation, contact management (CRUD, filters, validation), device revocation, campaign sending with real/simulated separation, 410 expiry, scheduling, automations with delay/cancel/cooldown, the events API (key, validation, unknown contact) and metric consistency (origins add up to the total, monotonic funnel, future interactions not counted). Real sending is tested through an injected fake transport — no test touches the network. CI runs on Node 22 and 24 (LTS).

## MVP limitations

- In-process send queue and SQLite: fine for a demo and small volumes; production scale would need a dedicated queue and Postgres.
- Single administrator (no roles) and no multi-tenancy.
- Single-step automations (trigger → notification); no visual journey editor, A/B tests or automatic recommendations.
- Public demo runs on a free tier: it sleeps after 15 min idle (first visit takes ~1 min) and visitor workspaces are temporary.

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Screenshots

| | |
|---|---|
| ![Campaign](docs/screenshots/04-campaign-detail.png) | ![Automations](docs/screenshots/07-automations.png) |
| ![Segments](docs/screenshots/05-segments.png) | ![Opt-in page](docs/screenshots/10-subscribe.png) |
| ![Contact](docs/screenshots/13-contact-edit.png) | ![Events](docs/screenshots/08-events.png) |

## AI-assisted development

This project was built with AI assistance (Claude Code) under my direction: architecture, scope and decisions are mine, and every change was reviewed and validated with the automated tests, secret scanning and end-to-end checks described above.

## License

MIT © Luis Henrique Dias
