# Ecommerce Personalization Rules Engine

A full-stack, real-time shopper persona classifier with a configurable rules engine. Built with a **React + TypeScript** frontend and a **Node.js/Express + WebSocket** backend.

![Tech Stack](https://img.shields.io/badge/React-19-61DAFB?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?logo=tailwindcss)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite)
![Vitest](https://img.shields.io/badge/Vitest-4-6E9F18?logo=vitest)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express)

---

## Features

### Backend (REST + WebSocket API)

- **Event Ingestion Pipeline** (`POST /api/events`) — Accepts telemetry events with Zod validation, stores them in an in-memory session store (Redis-like), runs the configurable rules engine on-the-fly, and returns the updated classification.
- **Dynamic Rules Engine** — Reads rules from a JSON configuration file (`server/src/config/rules.json`). Modify rules without redeploying. Supports three condition types: `count` (event thresholds), `sequence` (event ordering), and `timeDelta` (time differentials).
- **Active Session Status** (`GET /api/sessions/:session_id`) — Fetch raw event history, active state classification, and metadata for any session.
- **Real-time Push** (WebSocket) — Subscribe to session classification updates in real time. When events are ingested, the updated classification is broadcast to all subscribed clients.
- **Rate Limiting** — Sliding window counter (100 req/min per IP) on the ingestion endpoint.
- **Session TTL** — Sessions automatically expire after 30 minutes of inactivity.
- **Health Check** — `GET /api/health` endpoint.

### Frontend (React Application)

- **Event Stream Simulator** — Manually trigger events or play preset customer journeys in real time.
- **Explanation Panel** — Persona badge, circular confidence gauge, evidence list, and recommended site action.
- **Event Timeline** — Colour-coded vertical timeline with elapsed time and payload details.
- **Dark Mode** — Toggle with `localStorage` persistence and system preference detection.
- **Glassmorphism UI** — Frosted-glass panels, smooth transitions, responsive design.

---

## Shopper Personas

| Persona | Icon | Description | Triggers |
|---|---|---|---|
| **Browser** | 🔍 | Window-shopping without clear intent | High `page_view` count, no cart activity |
| **Comparer** | ⚖️ | Actively comparing products | Multiple `compare_spec` clicks |
| **Discount Seeker** | 🏷️ | Price-sensitive, looking for deals | Multiple `apply_coupon` attempts |
| **Cart Abandoner** | 🛒 | Added items but didn't complete purchase | `add_to_cart` followed by idle or no checkout |
| **Loyal Customer** | ⭐ | Repeat purchaser with high LTV | Successful `checkout_success` events |

---

## Project Structure

```
├── server/
│   ├── src/
│   │   ├── index.ts              # Express + WebSocket server entry point
│   │   ├── types/
│   │   │   └── index.ts          # Backend type definitions
│   │   ├── config/
│   │   │   └── rules.json        # Configurable rules engine JSON
│   │   ├── services/
│   │   │   ├── rulesEngine.ts    # Configurable rules engine
│   │   │   ├── sessionStore.ts   # Redis-like in-memory store with TTL
│   │   │   └── websocketManager.ts # WebSocket session management
│   │   ├── middleware/
│   │   │   └── rateLimiter.ts    # Sliding window rate limiter
│   │   └── routes/
│   │       ├── events.ts         # POST /api/events
│   │       └── sessions.ts       # GET  /api/sessions/:session_id
│   ├── __tests__/
│   │   ├── rulesEngine.test.ts   # Rules engine unit tests (26+ tests)
│   │   └── sessionStore.test.ts  # Session store unit tests
│   └── tsconfig.json             # Server TypeScript config
├── src/
│   ├── components/
│   │   ├── EventSimulator.tsx    # Sidebar: manual triggers + preset selector
│   │   ├── ExplanationPanel.tsx  # Persona badge, confidence, evidence
│   │   └── EventTimeline.tsx     # Colour-coded event timeline
│   ├── data/
│   │   └── presets.ts            # Preset customer journey definitions
│   ├── engine/
│   │   ├── rulesEngine.ts        # Frontend-side heuristic classifier
│   │   └── rulesEngine.test.ts   # 26 unit tests
│   ├── hooks/
│   │   └── useEventStream.ts     # WebSocket hook + REST API client
│   ├── types/
│   │   └── index.ts              # TypeScript type definitions
│   ├── App.tsx                   # Main layout with dark mode toggle
│   ├── index.css                 # Tailwind v4, dark mode, glassmorphism
│   └── main.tsx                  # Entry point
├── vitest.config.ts              # Frontend vitest config
├── vitest.server.config.ts       # Server vitest config
├── vite.config.ts                # Vite configuration
└── package.json
```

---

## Quick Start

### Prerequisites

- Node.js 18+
- npm 9+

### Install

```bash
npm install
```

### Run (Development)

Starts both the backend server (`:3001`) and the Vite dev server (`:5173`) concurrently:

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

### Run servers individually

```bash
npm run dev:server    # Backend server (port 3001)
npm run dev:client    # Vite client only (port 5173)
```

### Build for production

```bash
npm run build
```

Output is in `dist/`.

---

## API Documentation

### `POST /api/events`

Ingest a single telemetry event and get the updated classification.

**Request Body:**
```json
{
  "session_id": "string",
  "user_id": "string (optional)",
  "event_type": "page_view | compare_spec | add_to_cart | apply_coupon | checkout_success | idle_timeout",
  "timestamp": "ISO-8601 string",
  "metadata": {
    "product_id": "123",
    "coupon_code": "SAVE20",
    "value": 49.99
  }
}
```

**Response (201):**
```json
{
  "event_id": "evt-a1b2c3d4",
  "classification": {
    "state": "Cart Abandoner",
    "confidence": { "value": 90, "label": "High" },
    "evidence": [
      { "text": "Added items to cart but then went idle", "sourceEvents": ["add_to_cart", "idle_timeout"], "strength": 5 }
    ],
    "action": {
      "headline": "Reduce friction and re-engage",
      "description": "Show a reminder notification...",
      "cta": "Display abandoned-cart reminder"
    }
  },
  "session": {
    "session_id": "session-abc123",
    "event_count": 3,
    "user_id": null,
    "created_at": "2026-07-16T...",
    "updated_at": "2026-07-16T..."
  }
}
```

**Validation errors (400):**
```json
{
  "error": "Validation failed",
  "details": [
    { "path": "event_type", "message": "event_type must be one of: page_view, compare_spec, ..." }
  ]
}
```

**Rate limited (429):**
```json
{
  "error": "Too many requests",
  "message": "Rate limit exceeded. Try again in 45 seconds.",
  "retryAfterSeconds": 45
}
```

---

### `GET /api/sessions/:session_id`

Fetch session details, event history, and classification.

**Response (200):**
```json
{
  "session_id": "session-abc123",
  "user_id": null,
  "created_at": "2026-07-16T...",
  "updated_at": "2026-07-16T...",
  "event_count": 5,
  "elapsed_time_ms": 18000,
  "events": [
    {
      "id": "evt-...",
      "event_type": "page_view",
      "timestamp": "2026-07-16T...",
      "timestamp_ms": 1760000000000,
      "metadata": {}
    }
  ],
  "classification": { ... }
}
```

**Not found (404):**
```json
{
  "error": "Session not found",
  "message": "No active session found with ID: session-abc123. Sessions expire after 30 minutes of inactivity."
}
```

---

### `GET /api/health`

Health check endpoint.

**Response (200):**
```json
{
  "status": "ok",
  "timestamp": "2026-07-16T...",
  "uptime": 1234.56
}
```

---

### WebSocket (`ws://localhost:3001`)

The WebSocket server supports two protocols:

#### Frontend Simulator Protocol (Legacy)

**Client → Server:**
```json
{ "type": "manual_event", "eventType": "page_view", "payload": { "page": "/home" } }
{ "type": "play_preset",  "presetId": "price-sensitive-shopper" }
{ "type": "clear_session" }
```

**Server → Client:**
```json
{ "type": "connection_ack",   "clientId": "client-1" }
{ "type": "event",            "event": { "id": "evt-...", "type": "page_view", ... } }
{ "type": "classification_update", "session_id": "session-abc", "classification": { ... } }
{ "type": "preset_started",   "presetId": "price-sensitive-shopper" }
{ "type": "preset_completed", "presetId": "price-sensitive-shopper" }
{ "type": "session_cleared" }
{ "type": "error",            "message": "..." }
```

#### Session Subscription Protocol

**Client → Server:**
```json
{ "type": "subscribe",   "session_id": "session-abc123" }
{ "type": "unsubscribe", "session_id": "session-abc123" }
```

**Server → Client:**
```json
{ "type": "subscribed",        "session_id": "session-abc123" }
{ "type": "unsubscribed",      "session_id": "session-abc123" }
{ "type": "classification_update", "session_id": "session-abc123", "classification": { ... } }
```

---

## Rules Engine Configuration

Rules are defined in `server/src/config/rules.json`. Modify this file and the engine picks up changes automatically — no redeploy needed.

### Rule Schema

```json
{
  "rules": [
    {
      "state": "ShopperState",
      "description": "Human-readable evidence text",
      "conditions": [
        { "type": "count",    "eventType": "page_view", "operator": ">=", "value": 5 },
        { "type": "sequence", "eventTypeA": "add_to_cart", "eventTypeB": "checkout_success", "negation": true, "windowMs": 60000 },
        { "type": "timeDelta", "eventTypeA": "page_view", "eventTypeB": "add_to_cart", "operator": "<=", "value": 300000 }
      ],
      "strength": 3,
      "actionNudge": {
        "headline": "Marketing headline",
        "description": "Detailed action description",
        "cta": "Call to action text"
      }
    }
  ]
}
```

### Condition Types

| Type | Fields | Description |
|---|---|---|
| `count` | `eventType`, `operator`, `value` | Count occurrences of an event type, compare with operator |
| `sequence` | `eventTypeA`, `eventTypeB`, `negation?`, `windowMs?` | Check if A occurs before B (or not, if negation is true) |
| `timeDelta` | `eventTypeA`, `eventTypeB`, `operator`, `value` | Check time difference between A and B events |

### Operators

`>=`, `<=`, `==`, `>`, `<`

All conditions within a rule are joined with AND logic. The winning state is the one with the highest total strength of all fired rules.

---

## Testing

### Frontend Tests (Rules Engine)

```bash
npm test
```

### Server Tests

```bash
npm run test:server
```

### All Tests

```bash
npm test && npm run test:server
```

### Watch Mode

```bash
npm run test:watch
```

---

## Architecture: Event Flow

```
Manual trigger / Play preset
         │
         ▼
  ┌──────────────┐   POST /api/events    ┌──────────────────┐
  │   Browser     │ ────────────────────▶ │  Backend Server  │
  │  (React App) │ ◀──────────────────── │  (Express + WS)  │
  └──────────────┘   WebSocket broadcast  └──────────────────┘
         │                                      │
         ▼                                      ▼
  ┌──────────────┐                     ┌───────────────┐
  │  Rules Engine│                     │  Rules Engine │
  │  (local)     │                     │  (configurable)│
  └──────────────┘                     └───────────────┘
                                              │
                                              ▼
                                       ┌──────────────┐
                                       │ Session Store │
                                       │ (in-memory)   │
                                       └──────────────┘
```

---

## Security & Performance

- **Rate Limiting**: 100 requests per minute per IP on the ingestion endpoint. Returns `429 Too Many Requests` with `Retry-After` header.
- **Session TTL**: Sessions expire after 30 minutes of inactivity. Background cleanup runs every 60 seconds.
- **Payload Validation**: Strict Zod schema validation on all input.
- **CORS**: Enabled for local development. Configure for production.
- **In-Memory Store**: Session store uses an in-memory Map (Redis-like). Swap for `ioredis` in production.

---

## Production Considerations

### Redis
Replace the in-memory session store with `ioredis`:
```typescript
import Redis from 'ioredis';
const redis = new Redis(process.env.REDIS_URL);
```

### Rate Limiter
Replace the in-memory rate limiter with a Redis-backed solution:
```typescript
import rateLimit from 'express-rate-limit';
const limiter = rateLimit({ store: new RedisStore({ client: redis }), ... });
```

### WebSocket Scaling
For multi-instance deployments, use a pub/sub layer (Redis Pub/Sub, Kafka) to broadcast classification updates across instances.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend Framework | Express 5 + TypeScript |
| API Validation | Zod 4 |
| Real-time | WebSocket (ws) + SSE |
| Frontend Framework | React 19 + TypeScript 6 |
| Build | Vite 8 |
| Styling | Tailwind CSS 4 + Lucide React icons |
| Testing | Vitest 4 |
| State Store | In-memory Map (Redis-compatible interface) |

---

## License

MIT
