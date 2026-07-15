/**
 * useEventStream — React hook for event stream state management.
 *
 * ## Architecture
 *
 * This hook connects to the backend REST API + WebSocket server for
 * real-time event ingestion and classification.
 *
 *   Manual trigger / Preset play
 *          │
 *          ▼
 *   ┌──────────────┐    POST /api/events   ┌──────────────────┐
 *   │   Browser     │ ────────────────────▶ │  Backend Server  │
 *   │  (React App) │ ◀──────────────────── │  (Express + WS)  │
 *   └──────────────┘    WebSocket broadcast └──────────────────┘
 *          │                                      │
 *          ▼                                      ▼
 *   ┌──────────────┐                     ┌───────────────┐
 *   │  Frontend UI │                     │  Rules Engine  │
 *   │  (renders)   │                     │  (configurable)│
 *   └──────────────┘                     └───────────────┘
 *
 * The backend runs the rules engine and sends classification updates
 * via WebSocket. The frontend also runs its own local rules engine
 * for immediate feedback.
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import type { CustomerEvent, EventType, SessionState, PresetJourney, Classification } from '../types';
import { classifySession } from '../engine/rulesEngine';

// ── Configuration ───────────────────────────────────────────────────────────

/** Backend server URL */
const API_BASE = 'http://localhost:3001';
const WS_URL = 'ws://localhost:3001';

/** Reconnect delay (ms) */
const RECONNECT_DELAY = 3000;

// ── Public interface ────────────────────────────────────────────────────────

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

interface UseEventStreamReturn {
  sessionState: SessionState;
  /** Send a manual event through the REST API */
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

// ── Helpers ─────────────────────────────────────────────────────────────────

let eventCounter = 0;

function generateLocalId(): string {
  return `evt-local-${Date.now()}-${++eventCounter}`;
}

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

  // Current session ID (generated once and reused)
  const sessionIdRef = useRef<string>(
    `session-${Math.random().toString(36).slice(2, 10)}`,
  );

  // ── Classification (debounced, local fallback) ──────────────────────────

  const classify = useCallback((events: CustomerEvent[]) => {
    // Debounce with a microtask to batch rapid event arrivals
    if (classifyTimerRef.current !== null) {
      clearTimeout(classifyTimerRef.current);
    }
    classifyTimerRef.current = window.setTimeout(() => {
      const classification = classifySession(events);
      setSessionState((prev) => {
        if (prev.events !== events) return prev;
        return { ...prev, classification };
      });
    }, 50);
  }, []);

  // ── Handle an incoming event from the server ────────────────────────────

  const handleIncomingEvent = useCallback(
    (event: CustomerEvent) => {
      setSessionState((prev) => {
        if (prev.events.some((e) => e.id === event.id)) return prev;
        const updated = [...prev.events, event];
        classify(updated);
        return {
          ...prev,
          events: updated,
          isRunning: true,
          elapsedTime:
            updated.length > 0
              ? updated[updated.length - 1].timestamp - updated[0].timestamp
              : 0,
        };
      });
    },
    [classify],
  );

  // ── Handle incoming classification from the server ─────────────────────

  const handleIncomingClassification = useCallback(
    (classification: Classification) => {
      setSessionState((prev) => ({
        ...prev,
        classification,
      }));
    },
    [],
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

      // Subscribe to our session for classification updates
      ws.send(
        JSON.stringify({
          type: 'subscribe',
          session_id: sessionIdRef.current,
        }),
      );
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

        case 'classification':
        case 'classification_update':
          handleIncomingClassification(msg.classification);
          break;

        case 'preset_started':
          setSessionState((prev) => ({
            ...prev,
            events: [],
            classification: null,
            isRunning: true,
          }));
          setIsPlaying(true);
          break;

        case 'preset_completed':
          setIsPlaying(false);
          break;

        case 'session_cleared':
          setSessionState({
            events: [],
            classification: null,
            isRunning: false,
            elapsedTime: 0,
          });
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

      if (mountedRef.current) {
        reconnectTimerRef.current = window.setTimeout(connect, RECONNECT_DELAY);
      }
    };
  }, [handleIncomingEvent, handleIncomingClassification]);

  // ── Send a message to the server ────────────────────────────────────────

  const send = useCallback((data: object) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data));
    } else {
      console.warn('[WebSocket] Cannot send — not connected');
    }
  }, []);

  // ── Post event via REST API (and also via WebSocket for legacy support) ─

  const addEvent = useCallback(
    async (type: EventType, payload?: Record<string, string>) => {
      // First send via WebSocket for immediate broadcast (legacy)
      send({ type: 'manual_event', eventType: type, payload: payload ?? {} });

      // Also post to the REST API for persistence and server-side classification
      try {
        const response = await fetch(`${API_BASE}/api/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            session_id: sessionIdRef.current,
            event_type: type,
            timestamp: new Date().toISOString(),
            metadata: payload ?? {},
          }),
        });

        if (response.ok) {
          const data = await response.json();
          if (data.classification) {
            handleIncomingClassification(data.classification);
          }
        }
      } catch (err) {
        console.warn('[REST API] Failed to post event:', err);
      }
    },
    [send, handleIncomingClassification],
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
    setSessionState({
      events: [],
      classification: null,
      isRunning: false,
      elapsedTime: 0,
    });
    setIsPlaying(false);
  }, [send]);

  // ── Pause playback ─────────────────────────────────────────────────────

  const pausePlayback = useCallback(() => {
    send({ type: 'clear_session' });
    setSessionState({
      events: [],
      classification: null,
      isRunning: false,
      elapsedTime: 0,
    });
    setIsPlaying(false);
  }, [send]);

  // ── Connect on mount, disconnect on unmount ────────────────────────────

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
