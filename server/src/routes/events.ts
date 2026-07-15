/**
 * Event Ingestion Route — POST /api/events
 *
 * Accepts a single telemetry event, validates it with Zod,
 * appends it to the session in the store, runs the rules engine,
 * and returns the updated classification.
 */

import { Router } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import type { InternalEvent, Classification, EventType } from '../types/index.js';
import { getOrCreateSession, appendEvent } from '../services/sessionStore.js';
import { classifySession } from '../services/rulesEngine.js';
import { broadcastSessionUpdate } from '../services/websocketManager.js';

// ── Zod Schema ───────────────────────────────────────────────────────────────

const validEventTypes = [
  'page_view',
  'compare_spec',
  'add_to_cart',
  'apply_coupon',
  'checkout_success',
  'idle_timeout',
] as const;

const eventPayloadSchema = z.object({
  session_id: z.string().min(1, 'session_id is required').max(256),
  user_id: z.string().max(256).optional(),
  event_type: z.enum(validEventTypes, {
    errorMap: () => ({ message: `event_type must be one of: ${validEventTypes.join(', ')}` }),
  }),
  timestamp: z.string().refine(
    (val) => !Number.isNaN(Date.parse(val)),
    { message: 'timestamp must be a valid ISO-8601 string' },
  ),
  metadata: z.record(z.union([z.string(), z.number()])).optional().default({}),
});

// ── Router ───────────────────────────────────────────────────────────────────

const router = Router();

router.post('/', async (req, res) => {
  // 1. Validate the request body
  const parseResult = eventPayloadSchema.safeParse(req.body);

  if (!parseResult.success) {
    const errors = parseResult.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));

    res.status(400).json({
      error: 'Validation failed',
      details: errors,
    });
    return;
  }

  const data = parseResult.data;

  // 2. Convert to internal event format
  const internalEvent: InternalEvent = {
    id: `evt-${uuidv4().slice(0, 8)}`,
    session_id: data.session_id,
    user_id: data.user_id,
    event_type: data.event_type as EventType,
    timestamp: new Date(data.timestamp).getTime(),
    metadata: data.metadata as Record<string, string | number>,
  };

  // 3. Get or create the session
  const session = await getOrCreateSession(internalEvent.session_id, internalEvent.user_id);

  // 4. Run the rules engine on the full event list
  const allEvents = [...session.events, internalEvent];
  const classification = classifySession(allEvents);

  // 5. Append event and update classification in the store
  const updatedSession = await appendEvent(
    internalEvent.session_id,
    internalEvent,
    classification,
  );

  if (!updatedSession) {
    res.status(500).json({ error: 'Failed to update session' });
    return;
  }

  // 6. Broadcast classification update to WebSocket subscribers
  if (classification) {
    broadcastSessionUpdate(internalEvent.session_id, classification);
  }

  // 7. Return the classification
  res.status(201).json({
    event_id: internalEvent.id,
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

export default router;
