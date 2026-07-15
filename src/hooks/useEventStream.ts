/**
 * useEventStream — React hook for event stream state management.
 *
 * ## Architecture
 *
 * This hook connects to a WebSocket server (ws://localhost:3001) for
 * real-time event ingestion.  All events flow through the server:
 *
 *   Manual trigger / Preset play
 *          │
 *          ▼
 *   ┌──────────────┐    WebSocket     ┌──────────────┐
 *   │   Browser     │ ──────────────▶ │   Server     │
 *   │  (React App) │ ◀────────────── │  (ws://3001)  │
 *   └──────────────┘    broadcast     └──────────────┘
 *          │                                  │
 *          ▼                                  ▼
 *   ┌──────────────┐                  ┌──────────────┐
 *   │  Rules Engine│                  │  Preset      │
 *   │  (classify)  │                  │  Simulator   │
 *   └──────────────┘                  └──────────────┘
 *
 *
 * ## Swapping to a production stream
 *
 * To replace the local WebSocket server with a real stream (Kafka,
 * Kinesis, AWS API Gateway WS, etc.):
 *
 *   1. Change the `WS_URL` constant to your production endpoint.
 *   2. Ensure the server speaks the same JSON protocol:
 *        Server → Client:  { type: "event", event: CustomerEvent }
 *        Client → Server:  { type: "manual_event", eventType: "...", ... }
 *   3. Update authentication/headers as needed.
 *
 * The rest of the UI reads from `sessionState` and is fully decoupled.
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import type { CustomerEvent, EventType, SessionState, PresetJourney } from '../types';
import { classifySession } from '../engine/rulesEngine';

// ── Configuration ───────────────────────────────────────────────────────────

/** WebSocket server URL — change this for production */
const WS_URL = 'ws://localhost:3001';

/** Reconnect delay (ms) */
const RECONNECT_DELAY = 3000;

// ── Public interface ────────────────────────────────────────────────────────

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

interface UseEventStreamReturn {
  sessionState: SessionState;
  /** Send a manual event through the WebSocket stream */
  addEvent: (type: EventType, payload?: Record<string, string>) => void;
  /** Play a preset journey (events are simulated server-side) */
  playPreset: (preset: PresetJourney) => void;
  /** Clear all events in the session */
  clearSession: () => void;
  /** Whether a preset is currently playing back (client-side tracking) */
  isPlaying: boolean;
  /** Pause preset playback */
  pausePlayback: () => void;
  /** WebSocket connection status */
  connectionStatus: ConnectionStatus;
  /** Unique client ID assigned by the server */
  clientId: string | null;
}

// ── IDs ─────────────────────────────────────────────────────────────────────

// ── Hook ────────────────────────────────────────────────────────────────────

export function useEventStream(): UseEventStreamReturn {
  const [sessionState, setSessionState] = useState<SessionState>({
    events: [],
    classification: null,
    isRunning: false,
    elapsedTime: 0,
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [clientId, setClientId] = useState<string | null>(null);

  // Refs to hold mutable values without causing re-renders
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const classifyTimerRef = useRef<number | null>(null);

  // ── Classification (debounced) ──────────────────────────────────────────

  const classify = useCallback((events: CustomerEvent[]) => {
    // Debounce with a microtask to batch rapid event arrivals
    if (classifyTimerRef.current !== null) {
      clearTimeout(classifyTimerRef.current);
    }
    classifyTimerRef.current = window.setTimeout(() => {
      const classification = classifySession(events);
      setSessionState((prev) => {
        // Only update if events haven't changed since we queued this
        if (prev.events !== events) return prev;
        return { ...prev, classification };
      });
    }, 50);
  }, []);

  // ── Handle an incoming event from the server ────────────────────────────

  const handleIncomingEvent = useCallback(
    (event: CustomerEvent) => {
      setSessionState((prev) => {
        // Guard against duplicates by checking IDs
        if (prev.events.some((e) => e.id === event.id)) return prev;
        const updated = [...prev.events, event];
        classify(updated);
        return {
          ...prev,
          events: updated,
          isRunning: true,
          elapsedTime: updated.length > 0
            ? updated[updated.length - 1].timestamp - updated[0].timestamp
            : 0,
        };
      });
    },
    [classify],
  );

  // ── WebSocket connection lifecycle ──────────────────────────────────────

  const connect = useCallback(() => {
    if (!mountedRef.current) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    setConnectionStatus('connecting');

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      if (!mountedRef.current) {
        ws.close();
        return;
      }
      setConnectionStatus('connected');
    };

    ws.onmessage = (event) => {
      if (!mountedRef.current) return;

      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (msg.type) {
        case 'connection_ack':
          setClientId(msg.clientId);
          break;

        case 'event':
          handleIncomingEvent(msg.event);
          break;

        case 'preset_started':
          setSessionState((prev) => ({ ...prev, events: [], classification: null, isRunning: true }));
          setIsPlaying(true);
          break;

        case 'preset_completed':
          setIsPlaying(false);
          break;

        case 'session_cleared':
          setSessionState({ events: [], classification: null, isRunning: false, elapsedTime: 0 });
          setIsPlaying(false);
          break;

        case 'error':
          console.warn('[WebSocket] Server error:', msg.message);
          break;
      }
    };

    ws.onerror = () => {
      if (!mountedRef.current) return;
      setConnectionStatus('error');
    };

    ws.onclose = () => {
      if (!mountedRef.current) return;
      setConnectionStatus('disconnected');
      wsRef.current = null;

      // Auto-reconnect
      if (mountedRef.current) {
        reconnectTimerRef.current = window.setTimeout(connect, RECONNECT_DELAY);
      }
    };
  }, [handleIncomingEvent]);

  // ── Send a message to the server ────────────────────────────────────────

  const send = useCallback((data: object) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data));
    } else {
      console.warn('[WebSocket] Cannot send — not connected');
    }
  }, []);

  // ─── Connect on mount, disconnect on unmount ────────────────────────────

  useEffect(() => {
    mountedRef.current = true;
    connect();

    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
      }
      if (classifyTimerRef.current !== null) {
        clearTimeout(classifyTimerRef.current);
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [connect]);

  // ── Manual event (sends through WebSocket) ──────────────────────────────

  const addEvent = useCallback(
    (type: EventType, payload?: Record<string, string>) => {
      send({ type: 'manual_event', eventType: type, payload: payload ?? {} });
    },
    [send],
  );

  // ── Play preset (requests server-side playback) ─────────────────────────

  const playPreset = useCallback(
    (preset: PresetJourney) => {
      send({ type: 'play_preset', presetId: preset.id });
    },
    [send],
  );

  // ── Clear session ──────────────────────────────────────────────────────

  const clearSession = useCallback(() => {
    send({ type: 'clear_session' });
    // Also reset locally immediately for responsiveness
    setSessionState({ events: [], classification: null, isRunning: false, elapsedTime: 0 });
    setIsPlaying(false);
  }, [send]);

  // ── Pause playback ─────────────────────────────────────────────────────

  const pausePlayback = useCallback(() => {
    // Tell server to stop playback by clearing the session
    send({ type: 'clear_session' });
    setSessionState({ events: [], classification: null, isRunning: false, elapsedTime: 0 });
    setIsPlaying(false);
  }, [send]);

  return {
    sessionState,
    addEvent,
    playPreset,
    clearSession,
    isPlaying,
    pausePlayback,
    connectionStatus,
    clientId,
  };
}
