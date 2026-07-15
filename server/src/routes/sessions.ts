/**
 * Session Routes — GET, PUT, DELETE /api/sessions/:session_id
 *
 *   GET    /api/sessions/:session_id       — Fetch session data
 *   PUT    /api/sessions/:session_id/events — Batch event ingestion
 *   DELETE /api/sessions/:session_id       — Delete session
 */

import { Router } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import type { InternalEvent, EventType, Classification } from '../types/index.js';
import {
  getSession,
  getOrCreateSession,
  deleteSession,
  appendEvent,
} from '../services/sessionStore.js';
import { classifySession } from '../services/rulesEngine.js';
import { broadcastSessionUpdate, broadcastSessionCleared } from '../services/websocketManager.js';

const router = Router();

// ── Shared schemas ───────────────────────────────────────────────────────────

const validEventTypes = [
  'page_view',
  'compare_spec',
  'add_to_cart',
  'apply_coupon',
  'checkout_success',
  'idle_timeout',
] as const;

const paramsSchema = z.object({
  session_id: z.string().min(1).max(256),
});

const singleEventSchema = z.object({
  event_type: z.enum(validEventTypes, {
    errorMap: () => ({ message: `event_type must be one of: ${validEventTypes.join(', ')}` }),
  }),
  timestamp: z.string().refine(
    (val) => !Number.isNaN(Date.parse(val)),
    { message: 'timestamp must be a valid ISO-8601 string' },
  ),
  metadata: z.record(z.union([z.string(), z.number()])).optional().default({}),
});

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Convert a validated single-event schema to an InternalEvent with a given session_id. */
function toInternalEvent(
  data: z.infer<typeof singleEventSchema>,
  session_id: string,
  user_id?: string,
): InternalEvent {
  return {
    id: `evt-${uuidv4().slice(0, 8)}`,
    session_id,
    user_id,
    event_type: data.event_type as EventType,
    timestamp: new Date(data.timestamp).getTime(),
    metadata: data.metadata as Record<string, string | number>,
  };
}

/** Build a standardised session response object from a Session. */
function formatSessionResponse(session: { events: InternalEvent[]; session_id: string; user_id?: string; created_at: number; updated_at: number; classification: Classification | null }) {
  const events = session.events.map((evt) => ({
    id: evt.id,
    event_type: evt.event_type,
    timestamp: new Date(evt.timestamp).toISOString(),
    timestamp_ms: evt.timestamp,
    metadata: evt.metadata,
  }));

  return {
    session_id: session.session_id,
    user_id: session.user_id,
    created_at: new Date(session.created_at).toISOString(),
    updated_at: new Date(session.updated_at).toISOString(),
    event_count: events.length,
    elapsed_time_ms:
      events.length > 1
        ? events[events.length - 1].timestamp_ms - events[0].timestamp_ms
        : 0,
    events,
    classification: session.classification,
  };
}

// ── GET /api/sessions/:session_id ───────────────────────────────────────────

router.get('/:session_id', async (req, res) => {
  const paramsResult = paramsSchema.safeParse(req.params);
  if (!paramsResult.success) {
    res.status(400).json({
      error: 'Invalid session_id',
      details: paramsResult.error.issues.map((i) => ({ message: i.message })),
    });
    return;
  }

  const { session_id } = paramsResult.data;
  const session = await getSession(session_id);

  if (!session) {
    res.status(404).json({
      error: 'Session not found',
      message: `No active session found with ID: ${session_id}. Sessions expire after 30 minutes of inactivity.`,
    });
    return;
  }

  res.json(formatSessionResponse(session));
});

// ── PUT /api/sessions/:session_id/events ────────────────────────────────────

const batchEventsBodySchema = z.object({
  events: z.array(singleEventSchema).min(1, 'At least one event is required').max(100, 'Maximum 100 events per batch'),
  user_id: z.string().max(256).optional(),
});

router.put('/:session_id/events', async (req, res) => {
  // 1. Validate path params
  const paramsResult = paramsSchema.safeParse(req.params);
  if (!paramsResult.success) {
    res.status(400).json({
      error: 'Invalid session_id',
      details: paramsResult.error.issues.map((i) => ({ message: i.message })),
    });
    return;
  }

  // 2. Validate request body
  const bodyResult = batchEventsBodySchema.safeParse(req.body);
  if (!bodyResult.success) {
    const errors = bodyResult.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    res.status(400).json({
      error: 'Validation failed',
      details: errors,
    });
    return;
  }

  const { session_id } = paramsResult.data;
  const { events: eventData, user_id } = bodyResult.data;

  // 3. Get or create the session
  const session = await getOrCreateSession(session_id, user_id);

  // 4. Convert all events to internal format
  const internalEvents: InternalEvent[] = eventData.map((evt) =>
    toInternalEvent(evt, session_id, user_id),
  );

  // 5. Build the full event list (existing + new) and run the rules engine once
  const allEvents = [...session.events, ...internalEvents];
  const classification = classifySession(allEvents);

  // 6. Append all events with the single classification result
  for (const evt of internalEvents) {
    await appendEvent(session_id, evt, classification);
  }
  const updatedSession = await getSession(session_id);

  if (!updatedSession) {
    res.status(500).json({ error: 'Failed to update session' });
    return;
  }

  // 7. Broadcast classification update to WebSocket subscribers
  if (classification) {
    broadcastSessionUpdate(session_id, classification);
  }

  // 8. Return the result
  res.status(200).json({
    ingested_count: internalEvents.length,
    classification,
    session: {
      session_id: updatedSession.session_id,
      event_count: updatedSession.events.length,
      user_id: updatedSession.user_id,
      created_at: new Date(updatedSession.created_at).toISOString(),
      updated_at: new Date(updatedSession.updated_at).toISOString(),
    },
  });
});

// ── DELETE /api/sessions/:session_id ────────────────────────────────────────

router.delete('/:session_id', async (req, res) => {
  const paramsResult = paramsSchema.safeParse(req.params);
  if (!paramsResult.success) {
    res.status(400).json({
      error: 'Invalid session_id',
      details: paramsResult.error.issues.map((i) => ({ message: i.message })),
    });
    return;
  }

  const { session_id } = paramsResult.data;

  // deleteSession returns true if the session existed
  if (!(await deleteSession(session_id))) {
    res.status(404).json({
      error: 'Session not found',
      message: `No active session found with ID: ${session_id}.`,
    });
    return;
  }

  // Broadcast session cleared to WebSocket subscribers
  broadcastSessionCleared(session_id);

  res.status(200).json({
    message: `Session ${session_id} deleted successfully.`,
    session_id,
  });
});

export default router;
