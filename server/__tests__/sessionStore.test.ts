/**
 * Unit tests for the Session Store (dual-mode Redis/in-memory store).
 *
 * These tests run against the in-memory backend (default when REDIS_URL is
 * unset), so no Redis instance is required.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  getOrCreateSession,
  getSession,
  appendEvent,
  clearSession,
  deleteSession,
  getActiveSessionCount,
  resetStore,
  getStoreType,
} from '../src/services/sessionStore.js';
import type { InternalEvent, EventType } from '../src/types/index.js';

function makeEvent(event_type: EventType, offsetMs = 0): InternalEvent {
  return {
    id: `evt-${Math.random().toString(36).slice(2, 8)}`,
    session_id: 'test-session',
    event_type,
    timestamp: Date.now() + offsetMs,
    metadata: {},
  };
}

describe('Session Store', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('should use in-memory store when REDIS_URL is unset', () => {
    expect(getStoreType()).toBe('memory');
  });

  it('creates a new session', async () => {
    const session = await getOrCreateSession('session-1', 'user-1');
    expect(session.session_id).toBe('session-1');
    expect(session.user_id).toBe('user-1');
    expect(session.events).toEqual([]);
    expect(session.classification).toBeNull();
    expect(session.created_at).toBeGreaterThan(0);
  });

  it('returns an existing session', async () => {
    const session1 = await getOrCreateSession('session-1');
    const session2 = await getOrCreateSession('session-1');
    expect(session2).toBe(session1);
    expect(session2.events).toBe(session1.events);
  });

  it('appends an event and classification to a session', async () => {
    await getOrCreateSession('session-1');
    const event = makeEvent('page_view');
    const classification = {
      state: 'Browser' as const,
      confidence: { value: 50, label: 'Medium' as const },
      evidence: [{ text: 'Test evidence', sourceEvents: ['page_view' as EventType], strength: 3 }],
      action: { headline: 'Test', description: 'Test desc', cta: 'test' },
    };

    const updated = await appendEvent('session-1', event, classification);
    expect(updated).not.toBeNull();
    expect(updated!.events).toHaveLength(1);
    expect(updated!.events[0].id).toBe(event.id);
    expect(updated!.classification?.state).toBe('Browser');
  });

  it('returns null for a non-existent session', async () => {
    const session = await getSession('non-existent');
    expect(session).toBeNull();
  });

  it('clears a session', async () => {
    await getOrCreateSession('session-1');
    const event = makeEvent('page_view');
    await appendEvent('session-1', event, null);

    const cleared = await clearSession('session-1');
    expect(cleared).not.toBeNull();
    expect(cleared!.events).toHaveLength(0);
    expect(cleared!.classification).toBeNull();
  });

  it('deletes a session', async () => {
    await getOrCreateSession('session-1');
    expect(await deleteSession('session-1')).toBe(true);
    expect(await getSession('session-1')).toBeNull();
  });

  it('returns false when deleting a non-existent session', async () => {
    expect(await deleteSession('non-existent')).toBe(false);
  });

  it('tracks active session count', async () => {
    expect(await getActiveSessionCount()).toBe(0);
    await getOrCreateSession('session-1');
    expect(await getActiveSessionCount()).toBe(1);
    await getOrCreateSession('session-2');
    expect(await getActiveSessionCount()).toBe(2);
    await deleteSession('session-1');
    expect(await getActiveSessionCount()).toBe(1);
  });
});
