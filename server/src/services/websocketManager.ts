/**
 * WebSocket Manager — Session subscription and real-time broadcast.
 *
 * Manages WebSocket connections for:
 *   1. The frontend simulator (legacy protocol for backward compatibility)
 *   2. Session subscriptions (/api/ws/sessions/{session_id})
 *
 * When a new event is ingested via POST /api/events, the updated
 * classification is broadcast to all clients subscribed to that session.
 */

import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import type { Classification } from '../types/index.js';

// ── Types ───────────────────────────────────────────────────────────────────

interface SubscribedClient {
  ws: WebSocket;
  /** Session IDs this client is subscribed to */
  sessions: Set<string>;
  clientId: string;
}

// ── State ───────────────────────────────────────────────────────────────────

let wss: WebSocketServer | null = null;
const clients = new Map<WebSocket, SubscribedClient>();
let clientCounter = 0;

// ── Legacy Preset Support ────────────────────────────────────────────────────

// Forward declaration for preset playback
const PRESETS: Record<string, { events: any[]; delays: number[] }> = {};

/**
 * Register preset journeys so the WebSocket can play them back.
 */
export function registerPresets(
  presets: Record<string, { events: any[]; delays: number[] }>,
): void {
  Object.assign(PRESETS, presets);
}

const activePlaybacks = new Map<string, ReturnType<typeof setTimeout>>();

// ── Session Subscription ─────────────────────────────────────────────────────

/**
 * Broadcast a classification update to all clients subscribed to a session.
 * This is called after POST /api/events processes a new event.
 */
export function broadcastSessionUpdate(
  session_id: string,
  classification: Classification,
): void {
  const message = JSON.stringify({
    type: 'classification_update',
    session_id,
    classification,
  });

  let sent = 0;
  for (const [, client] of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    
    // Send typed update to subscribed clients
    if (client.sessions.has(session_id)) {
      client.ws.send(message);
      sent++;
    }
  }
  
  // Legacy: broadcast a generic 'classification' event to all clients
  // (for backward compatibility with the frontend simulator)
  const legacyMessage = JSON.stringify({
    type: 'classification',
    session_id,
    classification,
  });

  for (const [, client] of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(legacyMessage);
    }
  }
}

/**
 * Broadcast a raw event to all connected clients (legacy frontend support).
 */
export function broadcastEvent(event: any): void {
  const message = JSON.stringify({ type: 'event', event });
  for (const [, client] of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(message);
    }
  }
}

/**
 * Broadcast a session-cleared message to all connected clients.
 */
export function broadcastSessionCleared(session_id?: string): void {
  const message = JSON.stringify({
    type: 'session_cleared',
    ...(session_id ? { session_id } : {}),
  });
  for (const [, client] of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(message);
    }
  }
}

// ── WebSocket Server Setup ───────────────────────────────────────────────────

/**
 * Initialize the WebSocket server on top of an HTTP server.
 */
export function setupWebSocketServer(httpServer: Server): WebSocketServer {
  wss = new WebSocketServer({ server: httpServer });

  wss.on('connection', (ws, req) => {
    const clientId = `client-${++clientCounter}`;
    const clientData: SubscribedClient = {
      ws,
      sessions: new Set(),
      clientId,
    };
    clients.set(ws, clientData);

    // ── Path-based session subscription ─────────────────────────
    // If the client connects to /api/ws/sessions/{session_id},
    // auto-subscribe them to that session.
    const url = req.url || '/';
    const sessionMatch = url.match(/^\/api\/ws\/sessions\/([a-zA-Z0-9_-]+)/);
    if (sessionMatch) {
      const pathSessionId = sessionMatch[1];
      clientData.sessions.add(pathSessionId);
      ws.send(
        JSON.stringify({
          type: 'subscribed',
          session_id: pathSessionId,
          via: 'path',
        }),
      );
    }

    // Send connection acknowledgement
    ws.send(JSON.stringify({ type: 'connection_ack', clientId }));

    // Handle incoming messages
    ws.on('message', (raw) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON' }));
        return;
      }

      switch (msg.type) {
        // ── Session Subscription ─────────────────────────────────
        case 'subscribe':
          if (msg.session_id) {
            clientData.sessions.add(msg.session_id);
            ws.send(
              JSON.stringify({
                type: 'subscribed',
                session_id: msg.session_id,
              }),
            );
          } else {
            ws.send(
              JSON.stringify({ type: 'error', message: 'session_id is required for subscribe' }),
            );
          }
          break;

        case 'unsubscribe':
          if (msg.session_id) {
            clientData.sessions.delete(msg.session_id);
            ws.send(
              JSON.stringify({
                type: 'unsubscribed',
                session_id: msg.session_id,
              }),
            );
          }
          break;

        // ── Legacy Frontend Support ──────────────────────────────
        case 'manual_event':
          handleManualEvent(ws, msg);
          break;

        case 'play_preset':
          handlePlayPreset(clientId, msg, ws);
          break;

        case 'clear_session':
          handleClearSession(clientId);
          break;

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
      clients.delete(ws);
    });

    ws.on('error', (err) => {
      console.error(`  ⚠️  ${clientId} error:`, err.message);
      clients.delete(ws);
    });
  });

  return wss;
}

/**
 * Get the WebSocket server instance (for closing, etc.).
 */
export function getWss(): WebSocketServer | null {
  return wss;
}

// ── Legacy Handler Implementations ──────────────────────────────────────────

let eventCounter = 0;

function generateEventId(): string {
  return `evt-srv-${Date.now()}-${++eventCounter}`;
}

function handleManualEvent(ws: WebSocket, msg: any): void {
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

  broadcastEvent(event);
}

function handlePlayPreset(clientId: string, msg: any, ws: WebSocket): void {
  if (!msg.presetId) {
    ws.send(JSON.stringify({ type: 'error', message: 'presetId is required' }));
    return;
  }

  const preset = PRESETS[msg.presetId];
  if (!preset) {
    ws.send(JSON.stringify({ type: 'error', message: `Unknown preset: ${msg.presetId}` }));
    return;
  }

  stopPlayback(clientId);

  // Broadcast preset started and session cleared
  broadcast({ type: 'preset_started', presetId: msg.presetId });
  broadcast({ type: 'session_cleared' });

  let stepIndex = 0;

  function scheduleNext(): void {
    if (stepIndex >= preset.events.length) {
      broadcast({ type: 'preset_completed', presetId: msg.presetId });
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

    broadcastEvent(event);

    stepIndex++;
    const timer = setTimeout(scheduleNext, delay);
    activePlaybacks.set(clientId, timer);
  }

  scheduleNext();
}

function handleClearSession(clientId: string): void {
  stopPlayback(clientId);
  broadcastSessionCleared();
}

function stopPlayback(clientId: string): void {
  const timer = activePlaybacks.get(clientId);
  if (timer) {
    clearTimeout(timer);
    activePlaybacks.delete(clientId);
  }
}

function broadcast(data: any): void {
  const message = JSON.stringify(data);
  for (const [, client] of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(message);
    }
  }
}
