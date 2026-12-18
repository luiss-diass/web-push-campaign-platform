# Pulse API — event ingestion

External systems (store, CRM, backend jobs) send behavioral events to Pulse. Each event is stored on the contact timeline and evaluated against the enabled automations.

## `POST /v1/events`

**Auth:** `X-Api-Key: <EVENTS_API_KEY>` (server-to-server only — never ship this key to a browser). The admin panel uses its session cookie instead.

```bash
curl -X POST http://localhost:3000/v1/events \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $EVENTS_API_KEY" \
  -d '{"type":"cart_abandoned","externalId":"sim-00001","payload":{"items":3,"total":"249,90"}}'
```

| Field | Type | Rules |
|---|---|---|
| `type` | string | Required. `^[a-z0-9_]{2,40}$` — e.g. `signup`, `cart_abandoned`, `purchase`, `price_drop`, `inactive_7d`. |
| `externalId` | string | Contact id in your system. Either `externalId` or `contactId` is required. |
| `contactId` | number | Internal Pulse contact id. |
| `payload` | object | Optional. Values: string (≤ 200 chars), number or boolean. Available in automation templates as `{{payload.key}}`. |

### Responses

| Status | Meaning |
|---|---|
| `202` | Event recorded. Body lists automation effects: `executed`, `scheduled` (with `runAt`), `skipped` (cooldown) and `canceled` (pending runs canceled by this event, e.g. a `purchase` cancels a pending abandoned-cart reminder). |
| `400` | Validation error. `details` lists `{ path, message }` per field. |
| `401` | Missing or invalid `X-Api-Key`. |
| `404` | Contact not found. |
| `429` | Rate limit exceeded. |

### Automation semantics
- **Delay:** runs are scheduled `delay_minutes` after the event and processed by the in-process scheduler.
- **Cancel on event:** a pending run is canceled when the contact emits the configured cancel event first.
- **Cooldown:** the same automation does not reach the same contact twice within `cooldown_hours`.
- **Real vs simulated:** events for simulated contacts only produce simulated deliveries (no network).

## Metric definitions

| Metric | Definition |
|---|---|
| Attempts | Deliveries created (accepted + failed + expired). |
| Accepted by push service | The browser's push service (FCM, Mozilla, Apple) returned 2xx. It does not mean the user saw it. |
| Shown | The service worker displayed the notification and reported it (`/v1/public/track`). |
| Clicked | The user opened the notification (reported by the service worker). |
| Delivery rate | accepted ÷ attempts. **Show rate** shown ÷ accepted. **CTR** clicked ÷ accepted. |

Simulated deliveries follow the same definitions; their interactions are generated deterministically and only count once their timestamp has passed.
