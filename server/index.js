/**
 * Ecommerce Personalization Rules Engine – WebSocket Server
 *
 * A real-time event stream server that:
 *   - Accepts client connections on ws://localhost:3001
 *   - Broadcasts events to all connected clients
 *   - Simulates preset customer journeys (server-side playback)
 *   - Accepts manual event triggers from any client
 *
 * ## Production Architecture Note
 *
 * In a real deployment, this server would be replaced by a Kafka/Redpanda
 * consumer or a WebSocket gateway (e.g., Socket.IO, AWS API Gateway WS).
 * The protocol messages are designed to be agnostic — swap the transport
 * layer without changing the frontend hook.
 *
 * ## Message Protocol (JSON)
 *
 *   Client → Server:
 *     { type: "manual_event", eventType: string, payload?: object }
 *     { type: "play_preset",  presetId: string }
 *     { type: "clear_session" }
 *
 *   Server → Client:
 *     { type: "event",            event: CustomerEvent }
 *     { type: "session_cleared" }
 *     { type: "preset_started",   presetId: string }
 *     { type: "preset_completed", presetId: string }
 *     { type: "connection_ack",   clientId: string }
 *     { type: "error",            message: string }
 */

import { WebSocketServer } from 'ws';

const PORT = 3001;
const wss = new WebSocketServer({ port: PORT });

// ── Built-in preset journeys (server-side copy) ────────────────────────────
// Kept in sync with src/data/presets.ts

const PRESETS = {
  'price-sensitive-shopper': {
    events: [
      { type: 'page_view', payload: { page: '/category/electronics' } },
      { type: 'page_view', payload: { page: '/product/laptop-123' } },
      { type: 'compare_spec', payload: { productA: 'laptop-123', productB: 'laptop-456' } },
      { type: 'page_view', payload: { page: '/promotions' } },
      { type: 'apply_coupon', payload: { code: 'SAVE10' } },
      { type: 'page_view', payload: { page: '/product/laptop-123' } },
      { type: 'apply_coupon', payload: { code: 'EXTRA5' } },
      { type: 'add_to_cart', payload: { sku: 'laptop-123', qty: '1' } },
      { type: 'idle_timeout', payload: { duration: '300s' } },
    ],
    delays: [0, 2000, 4000, 6000, 8000, 11000, 13000, 16000, 18000],
  },
  'hesitant-buyer': {
    events: [
      { type: 'page_view', payload: { page: '/category/phones' } },
      { type: 'page_view', payload: { page: '/product/phone-a' } },
      { type: 'page_view', payload: { page: '/product/phone-b' } },
      { type: 'compare_spec', payload: { productA: 'phone-a', productB: 'phone-b' } },
      { type: 'page_view', payload: { page: '/product/phone-a' } },
      { type: 'compare_spec', payload: { productA: 'phone-a', productB: 'phone-c' } },
      { type: 'page_view', payload: { page: '/reviews' } },
      { type: 'compare_spec', payload: { productA: 'phone-b', productB: 'phone-c' } },
      { type: 'add_to_cart', payload: { sku: 'phone-a', qty: '1' } },
      { type: 'idle_timeout', payload: { duration: '600s' } },
    ],
    delays: [0, 1500, 3000, 4500, 6000, 7500, 9000, 10500, 12000, 14000],
  },
  'impulse-buyer': {
    events: [
      { type: 'page_view', payload: { page: '/category/accessories' } },
      { type: 'page_view', payload: { page: '/product/headphones-x' } },
      { type: 'add_to_cart', payload: { sku: 'headphones-x', qty: '1' } },
      { type: 'checkout_success', payload: { orderId: 'ORD-9876', total: '79.99' } },
    ],
    delays: [0, 1000, 2000, 3000],
  },
  'loyal-vip': {
    events: [
      { type: 'checkout_success', payload: { orderId: 'ORD-1234', total: '249.99' } },
      { type: 'page_view', payload: { page: '/category/new-arrivals' } },
      { type: 'page_view', payload: { page: '/product/new-shoe-2026' } },
      { type: 'add_to_cart', payload: { sku: 'new-shoe-2026', qty: '1' } },
      { type: 'checkout_success', payload: { orderId: 'ORD-1235', total: '129.99' } },
    ],
    delays: [0, 5000, 6000, 7000, 8000],
  },
  'serial-comparer': {
    events: [
      { type: 'page_view', payload: { page: '/category/cameras' } },
      { type: 'page_view', payload: { page: '/product/cam-a' } },
      { type: 'compare_spec', payload: { productA: 'cam-a', productB: 'cam-b' } },
      { type: 'page_view', payload: { page: '/product/cam-b' } },
      { type: 'compare_spec', payload: { productA: 'cam-a', productB: 'cam-c' } },
      { type: 'compare_spec', payload: { productA: 'cam-b', productB: 'cam-c' } },
      { type: 'page_view', payload: { page: '/product/cam-a' } },
      { type: 'compare_spec', payload: { productA: 'cam-d', productB: 'cam-e' } },
    ],
    delays: [0, 2000, 3500, 5000, 6500, 8000, 9500, 11000],
  },
};

let clientCounter = 0;
let eventCounter = 0;

function generateEventId() {
  return `evt-srv-${Date.now()}-${++eventCounter}`;
}

function broadcast(data) {
  const message = JSON.stringify(data);
  let sent = 0;
  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      // WebSocket.OPEN
      client.send(message);
      sent++;
    }
  });
  return sent;
}

// ── Preset playback helper ──────────────────────────────────────────────────

const activePlaybacks = new Map();

function stopPlayback(clientId) {
  const timer = activePlaybacks.get(clientId);
  if (timer) {
    clearTimeout(timer);
    activePlaybacks.delete(clientId);
  }
}

function startPresetPlayback(clientId, presetId) {
  stopPlayback(clientId); // Clear any existing playback

  const preset = PRESETS[presetId];
  if (!preset) {
    broadcast({ type: 'error', message: `Unknown preset: ${presetId}` });
    return;
  }

  broadcast({ type: 'preset_started', presetId });
  broadcast({ type: 'session_cleared' });

  let stepIndex = 0;

  function scheduleNext() {
    if (stepIndex >= preset.events.length) {
      broadcast({ type: 'preset_completed', presetId });
      activePlaybacks.delete(clientId);
      return;
    }

    const evtDef = preset.events[stepIndex];
    const delay = preset.delays[stepIndex] ?? 500;

    const event = {
      id: generateEventId(),
      type: evtDef.type,
      payload: evtDef.payload,
      timestamp: Date.now(),
    };

    broadcast({ type: 'event', event });

    stepIndex++;
    const timer = setTimeout(scheduleNext, delay);
    activePlaybacks.set(clientId, timer);
  }

  scheduleNext();
}

// ── Connection handler ──────────────────────────────────────────────────────

console.log(`🔌 WebSocket server listening on ws://localhost:${PORT}`);

wss.on('connection', (ws, req) => {
  const clientId = `client-${++clientCounter}`;
  const clientAddr = req.socket.remoteAddress;
  console.log(`  ✅ ${clientId} connected (${clientAddr})`);

  // Send connection acknowledgement
  ws.send(JSON.stringify({ type: 'connection_ack', clientId }));

  // Handle incoming messages
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON' }));
      return;
    }

    switch (msg.type) {
      case 'manual_event': {
        if (!msg.eventType) {
          ws.send(JSON.stringify({ type: 'error', message: 'eventType is required' }));
          return;
        }
        const event = {
          id: generateEventId(),
          type: msg.eventType,
          payload: msg.payload ?? {},
          timestamp: Date.now(),
        };
        broadcast({ type: 'event', event });
        break;
      }

      case 'play_preset': {
        if (!msg.presetId) {
          ws.send(JSON.stringify({ type: 'error', message: 'presetId is required' }));
          return;
        }
        startPresetPlayback(clientId, msg.presetId);
        break;
      }

      case 'clear_session': {
        stopPlayback(clientId);
        broadcast({ type: 'session_cleared' });
        break;
      }

      default:
        ws.send(
          JSON.stringify({
            type: 'error',
            message: `Unknown message type: ${msg.type}`,
          }),
        );
    }
  });

  // Handle disconnection
  ws.on('close', () => {
    stopPlayback(clientId);
    console.log(`  ❌ ${clientId} disconnected`);
  });

  ws.on('error', (err) => {
    console.error(`  ⚠️  ${clientId} error:`, err.message);
  });
});

// Handle server shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down WebSocket server...');
  wss.clients.forEach((client) => client.close());
  wss.close(() => {
    console.log('👋 Goodbye!');
    process.exit(0);
  });
});
