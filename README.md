# Ecommerce Personalization Rules Engine

A real-time, in-memory shopper persona classifier built with React, TypeScript, and Tailwind CSS. Simulates ecommerce event streams via WebSocket and classifies customer sessions into actionable shopper personas using a heuristic rules engine.

![Tech Stack](https://img.shields.io/badge/React-19-61DAFB?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?logo=tailwindcss)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite)
![Vitest](https://img.shields.io/badge/Vitest-4-6E9F18?logo=vitest)

---

## Features

- **Event Stream Simulator** — Manually trigger events (`page_view`, `compare_spec`, `add_to_cart`, `apply_coupon`, `checkout_success`, `idle_timeout`) or play preset customer journeys in real time.
- **Rules Engine** — A heuristic state-machine that classifies sessions into one of five shopper personas with confidence scoring, evidence generation, and tailored business recommendations.
- **Explanation Panel** — Displays the classified persona badge, a circular confidence gauge (0–100%), a bullet-point evidence list explaining why the classification was made, and a recommended site action.
- **Event Timeline** — Colour-coded vertical timeline showing events as they arrive with elapsed time and payload details.
- **Dark Mode** — Toggle between light and dark themes. Preference is persisted to `localStorage` and respects the system `prefers-color-scheme`.
- **Glassmorphism UI** — Frosted-glass panel effects with `backdrop-blur`, subtle shadows, and smooth theme transitions.
- **Responsive Design** — Custom breakpoints (`2xs: 360px`, `xs: 420px`) for fine-grained mobile control alongside Tailwind's default `sm`/`md`/`lg`/`xl`/`2xl`.
- **Real WebSocket Stream** — Events flow through a local WebSocket server (`ws://localhost:3001`) that broadcasts to all connected clients. Architecture is designed for easy swap to Kafka, Kinesis, or AWS API Gateway WS.

---

## Shopper Personas

| Persona | Icon | Description | Triggers |
|---|---|---|---|
| **Browser** | 🔍 | Window-shopping without clear intent | High page_view count, no cart activity |
| **Comparer** | ⚖️ | Actively comparing products | Multiple `compare_spec` clicks |
| **Discount Seeker** | 🏷️ | Price-sensitive, looking for deals | Multiple `apply_coupon` attempts |
| **Cart Abandoner** | 🛒 | Added items but didn't complete purchase | `add_to_cart` followed by idle or no checkout |
| **Loyal Customer** | ⭐ | Repeat purchaser with high LTV | Successful `checkout_success` events |

---

## Project Structure

```
├── server/
│   └── index.js              # WebSocket server (Node.js, ws package)
├── src/
│   ├── components/
│   │   ├── EventSimulator.tsx    # Sidebar: manual triggers + preset selector
│   │   ├── ExplanationPanel.tsx   # Persona badge, confidence, evidence, actions
│   │   └── EventTimeline.tsx      # Colour-coded event timeline
│   ├── data/
│   │   └── presets.ts            # Preset customer journey definitions
│   ├── engine/
│   │   ├── rulesEngine.ts        # Pure-function heuristic classifier
│   │   └── rulesEngine.test.ts   # 26 unit tests covering all states
│   ├── hooks/
│   │   └── useEventStream.ts     # WebSocket connection + event state management
│   ├── types/
│   │   └── index.ts              # TypeScript type definitions
│   ├── App.tsx                   # Main layout with dark mode toggle
│   ├── index.css                 # Tailwind v4, dark mode, glassmorphism, animations
│   └── main.tsx                  # Entry point
├── vitest.config.ts              # Vitest configuration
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

Starts both the WebSocket server (`:3001`) and the Vite dev server (`:5173`) concurrently:

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

### Run servers individually

```bash
npm run dev:server    # WebSocket server only (port 3001)
npm run dev:client    # Vite client only (port 5173)
```

### Build for production

```bash
npm run build
```

Output is in `dist/`.

### Preview production build

```bash
npm run preview
```

---

## Testing

The rules engine has 26 unit tests covering all shopper states, edge cases, evidence integrity, and real-world preset journeys.

```bash
# Run once
npm test

# Watch mode
npm run test:watch
```

---

## Architecture: Event Flow

```
Manual trigger / Play preset
         │
         ▼
  ┌──────────────┐   WebSocket    ┌──────────────┐
  │   Browser     │ ────────────▶ │   Server     │
  │  (React App) │ ◀──────────── │  (ws://3001)  │
  └──────────────┘   broadcast    └──────────────┘
         │                                  │
         ▼                                  ▼
  ┌──────────────┐                  ┌──────────────┐
  │  Rules Engine│                  │  Preset      │
  │  (classify)  │                  │  Simulator   │
  └──────────────┘                  └──────────────┘
```

### WebSocket Protocol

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
{ "type": "preset_started",   "presetId": "price-sensitive-shopper" }
{ "type": "preset_completed", "presetId": "price-sensitive-shopper" }
{ "type": "session_cleared" }
{ "type": "error",            "message": "..." }
```

---

## Swapping to a Production Stream

Replace the local WebSocket server with Kafka, Kinesis, or AWS API Gateway WebSocket:

1. Update `WS_URL` in `src/hooks/useEventStream.ts` to point to your production endpoint.
2. Ensure your server speaks the same JSON protocol described above.
3. Add authentication headers/tokens as needed.
4. The rest of the UI (`sessionState`, classification, timeline) is fully decoupled.

---

## Customisation

### Adding a new rule

Open `src/engine/rulesEngine.ts` and add a new entry to the `RULES` array:

```typescript
{
  state: 'Browser',
  description: 'Your new rule description',
  sourceEvents: ['page_view'],
  strength: 3,
  evaluate: (events) => {
    // Your predicate logic here
    return events.filter(e => e.type === 'page_view').length >= 10;
  },
},
```

### Adding a preset journey

1. Add the journey data to `src/data/presets.ts` — it will appear automatically in the UI.
2. Add a matching entry to `server/index.js` so the WebSocket server can simulate it.

### Adding event types

1. Add the new type to the `EventType` union in `src/types/index.ts`.
2. Add colour mappings (`EVENT_COLORS`, `EVENT_BG_COLORS`) and a label (`EVENT_LABELS`).
3. Add rules that use the new type in `rulesEngine.ts`.
4. Add the trigger button in `EventSimulator.tsx`.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | React 19 + TypeScript 6 |
| Build | Vite 8 |
| Styling | Tailwind CSS 4 + Lucide React icons |
| State | React hooks (`useState`, `useCallback`, `useRef`, `useEffect`) |
| WebSocket | `ws` package (server) + native WebSocket API (client) |
| Testing | Vitest 4 |
| Linting | Oxlint |

---

## License

MIT
