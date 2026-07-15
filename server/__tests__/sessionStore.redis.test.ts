/**
 * Redis Integration Tests — Session Store
 *
 * These tests verify that the session store works correctly against a real
 * Redis instance. They are skipped automatically when REDIS_URL is not set.
 *
 * ## Running
 *   docker compose up -d                 # Start Redis
 *   npm run test:integration             # Run these tests
 *   docker compose down                  # Stop Redis
 *
 * ## CI
 *   The CI pipeline should set REDIS_URL before running integration tests.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { InternalEvent, EventType } from '../src/types/index.js';

// ── Conditional execution ───────────────────────────────────────────────────

const REDIS_URL = process.env['REDIS_URL'] || '';
const hasRedis = REDIS_URL.length > 0;

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeEvent(event_type: EventType, offsetMs = 0): InternalEvent {
  return {
    id: `redis-test-${Math.random().toString(36).slice(2, 8)}`,
    session_id: 'redis-test-session',
    event_type,
    timestamp: Date.now() + offsetMs,
    metadata: {},
  };
}

// ── TESTS ───────────────────────────────────────────────────────────────────

// Store module is imported dynamically so we can check REDIS_URL first
const runIfRedis = hasRedis ? describe : describe.skip;

runIfRedis('Redis Session Store Integration', () => {
  let store: typeof import('../src/services/sessionStore.js');

  beforeAll(async () => {
    // Import dynamically so module-level side effects (Redis connection)
    // only happen when REDIS_URL is actually set
    store = await import('../src/services/sessionStore.js');
    expect(store.getStoreType()).toBe('redis');
    await store.resetStore();
  });

  afterAll(async () => {
    if (store) {
      await store.resetStore();
      await store.shutdownStore();
    }
  });

  // ── Basic CRUD ──────────────────────────────────────────────────────────

  it('creates a new session in Redis', async () => {
    const session = await store.getOrCreateSession('redis-test-1', 'user-1');
    expect(session.session_id).toBe('redis-test-1');
    expect(session.user_id).toBe('user-1');
    expect(session.events).toEqual([]);
    expect(session.classification).toBeNull();
  });

  it('returns the same session on subsequent calls', async () => {
    const session1 = await store.getOrCreateSession('redis-test-2');
    const session2 = await store.getOrCreateSession('redis-test-2');
    expect(session2.session_id).toBe(session1.session_id);
    expect(session2.events).toEqual(session1.events);
  });

  it('persists events in Redis across get/create cycles', async () => {
    const event = makeEvent('page_view');
    const classification = {
      state: 'Browser' as const,
      confidence: { value: 75, label: 'High' as const },
      evidence: [{ text: 'Redis test', sourceEvents: ['page_view' as EventType], strength: 4 }],
      action: { headline: 'Test', description: 'Test desc', cta: 'test' },
    };

    await store.getOrCreateSession('redis-test-persist');
    await store.appendEvent('redis-test-persist', event, classification);

    // Retrieve fresh from Redis
    const fetched = await store.getSession('redis-test-persist');
    expect(fetched).not.toBeNull();
    expect(fetched!.events).toHaveLength(1);
    expect(fetched!.events[0].id).toBe(event.id);
    expect(fetched!.classification?.state).toBe('Browser');
    expect(fetched!.classification?.confidence.value).toBe(75);
  });

  // ── Event Operations ────────────────────────────────────────────────────

  it('appends multiple events via loop (replaces batch)', async () => {
    const events = [
      makeEvent('page_view', 0),
      makeEvent('page_view', 1000),
      makeEvent('add_to_cart', 2000),
    ];
    const classification = {
      state: 'Cart Abandoner' as const,
      confidence: { value: 90, label: 'High' as const },
      evidence: [{ text: 'Batch test', sourceEvents: ['add_to_cart' as EventType], strength: 5 }],
      action: { headline: 'Test', description: 'Test desc', cta: 'test' },
    };

    await store.getOrCreateSession('redis-test-batch');
    for (const evt of events) {
      await store.appendEvent('redis-test-batch', evt, classification);
    }
    const fetched = await store.getSession('redis-test-batch');

    expect(fetched).not.toBeNull();
    expect(fetched!.events).toHaveLength(3);
    expect(fetched!.classification?.state).toBe('Cart Abandoner');
  });

  it('clears a session and resets classification', async () => {
    await store.getOrCreateSession('redis-test-clear');
    const event = makeEvent('page_view');
    await store.appendEvent('redis-test-clear', event, null);

    const cleared = await store.clearSession('redis-test-clear');
    expect(cleared).not.toBeNull();
    expect(cleared!.events).toHaveLength(0);
    expect(cleared!.classification).toBeNull();
  });

  it('updates classification without adding events', async () => {
    const classification = {
      state: 'Loyal Customer' as const,
      confidence: { value: 100, label: 'High' as const },
      evidence: [{ text: 'Update test', sourceEvents: ['checkout_success' as EventType], strength: 5 }],
      action: { headline: 'Test', description: 'Test desc', cta: 'test' },
    };

    await store.getOrCreateSession('redis-test-update-cls');
    const updated = await store.updateClassification('redis-test-update-cls', classification);

    expect(updated).not.toBeNull();
    expect(updated!.classification?.state).toBe('Loyal Customer');
    expect(updated!.events).toHaveLength(0); // No events added
  });

  // ── Deletion ────────────────────────────────────────────────────────────

  it('deletes a session and confirms it is gone', async () => {
    await store.getOrCreateSession('redis-test-delete');
    expect(await store.deleteSession('redis-test-delete')).toBe(true);
    expect(await store.getSession('redis-test-delete')).toBeNull();
  });

  it('returns false when deleting a non-existent session', async () => {
    expect(await store.deleteSession('redis-test-non-existent')).toBe(false);
  });

  // ── Session Counting ────────────────────────────────────────────────────

  it('tracks active session count', async () => {
    await store.resetStore();
    expect(await store.getActiveSessionCount()).toBe(0);

    await store.getOrCreateSession('redis-test-count-1');
    await store.getOrCreateSession('redis-test-count-2');
    await store.getOrCreateSession('redis-test-count-3');

    const count = await store.getActiveSessionCount();
    expect(count).toBe(3);

    await store.deleteSession('redis-test-count-1');
    expect(await store.getActiveSessionCount()).toBe(2);
  });

  // ── TTL ─────────────────────────────────────────────────────────────────

  it('returns the configured TTL in milliseconds', () => {
    const ttlMs = store.getTtlMs();
    expect(ttlMs).toBeGreaterThan(0);

    const expected = Math.max(1, Number(process.env['SESSION_TTL_MINUTES']) || 30) * 60 * 1000;
    expect(ttlMs).toBe(expected);
  });

  it('returns the configured TTL in minutes', () => {
    const minutes = store.getTtlMinutes();
    const expected = Math.max(1, Number(process.env['SESSION_TTL_MINUTES']) || 30);
    expect(minutes).toBe(expected);
  });

  // ── Store Type ──────────────────────────────────────────────────────────

  it('reports store type as redis', () => {
    expect(store.getStoreType()).toBe('redis');
  });

  it('getRedisClient returns a non-null client', () => {
    const client = store.getRedisClient();
    expect(client).not.toBeNull();
  });
});
