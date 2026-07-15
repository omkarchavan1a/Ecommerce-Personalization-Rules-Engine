/**
 * Session Store — Dual-mode store with Redis (ioredis) and in-memory fallback.
 *
 * ## Mode Selection
 *   - `REDIS_URL` env var is set         → Redis mode (ioredis)
 *   - `REDIS_URL` is empty / unavailable → In-memory mode (proven Map-based store)
 *
 * ## Redis Key Schema
 *   session:{session_id}  → JSON-serialized Session object
 *   TTL: 30 minutes via EXPIRE
 *
 * ## Switching in production
 *   export REDIS_URL="redis://user:password@host:6379/0"
 */

import Redis from 'ioredis';
import type { InternalEvent, Session, Classification } from '../types/index.js';

// ── Configuration ───────────────────────────────────────────────────────────

/** Read session TTL from env, default 30 minutes. Clamped to min 1. */
function loadTtlConfig(): { ttlMs: number; ttlS: number; ttlMinutes: number } {
  const minutes = Math.max(1, Number(process.env['SESSION_TTL_MINUTES']) || 30);
  const ttlMs = minutes * 60 * 1000;
  const ttlS = Math.floor(ttlMs / 1000);
  return { ttlMs, ttlS, ttlMinutes: minutes };
}

const ttlConfig = loadTtlConfig();
const DEFAULT_TTL_MS = ttlConfig.ttlMs;
const DEFAULT_TTL_S = ttlConfig.ttlS;


/** Redis key prefix */
const KEY_PREFIX = 'session:';

// ── Store Interface ─────────────────────────────────────────────────────────

interface StoreBackend {
  getOrCreateSession(session_id: string, user_id?: string): Promise<Session>;
  getSession(session_id: string): Promise<Session | null>;
  appendEvent(session_id: string, event: InternalEvent, classification: Classification | null): Promise<Session | null>;
  batchAppendEvents(session_id: string, events: InternalEvent[], classification: Classification | null): Promise<Session | null>;
  updateClassification(session_id: string, classification: Classification | null): Promise<Session | null>;
  clearSession(session_id: string): Promise<Session | null>;
  deleteSession(session_id: string): Promise<boolean>;
  getActiveSessionCount(): Promise<number>;
  getTtlMs(): number;
  resetStore(): Promise<void>;
}

// ═══════════════════════════════════════════════════════════════════════════
//  REDIS BACKEND
// ═══════════════════════════════════════════════════════════════════════════

class RedisStore implements StoreBackend {
  private redis: Redis;
  private connected = false;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      retryStrategy(times) {
        // Retry up to 10 times with exponential backoff (max 30s)
        const delay = Math.min(times * 200, 30000);
        return delay;
      },
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    });

    this.redis.on('connect', () => {
      this.connected = true;
      console.log('  ✅ Redis connected');
    });

    this.redis.on('error', (err) => {
      this.connected = false;
      console.error('  ⚠️  Redis error:', err.message);
    });

    this.redis.on('close', () => {
      this.connected = false;
    });
  }

  /** Connect lazily — first call triggers the connection. */
  private async ensureConnected(): Promise<void> {
    if (!this.connected) {
      try {
        await this.redis.connect();
      } catch {
        // Will retry via retryStrategy
      }
    }
  }

  private key(session_id: string): string {
    return `${KEY_PREFIX}${session_id}`;
  }

  async getOrCreateSession(session_id: string, user_id?: string): Promise<Session> {
    await this.ensureConnected();

    const existing = await this.redis.get(this.key(session_id));
    if (existing) {
      const session: Session = JSON.parse(existing);
      // Touch: extend TTL
      await this.redis.expire(this.key(session_id), DEFAULT_TTL_S);
      return session;
    }

    const now = Date.now();
    const session: Session = {
      session_id,
      user_id,
      events: [],
      created_at: now,
      updated_at: now,
      classification: null,
    };

    await this.redis.setex(this.key(session_id), DEFAULT_TTL_S, JSON.stringify(session));
    return session;
  }

  async getSession(session_id: string): Promise<Session | null> {
    await this.ensureConnected();

    const raw = await this.redis.get(this.key(session_id));
    if (!raw) return null;

    // Touch: extend TTL
    await this.redis.expire(this.key(session_id), DEFAULT_TTL_S);
    return JSON.parse(raw) as Session;
  }

  async appendEvent(
    session_id: string,
    event: InternalEvent,
    classification: Classification | null,
  ): Promise<Session | null> {
    await this.ensureConnected();

    const raw = await this.redis.get(this.key(session_id));
    if (!raw) return null;

    const session: Session = JSON.parse(raw);
    session.events.push(event);
    session.classification = classification;
    session.updated_at = Date.now();

    await this.redis.setex(this.key(session_id), DEFAULT_TTL_S, JSON.stringify(session));
    return session;
  }

  async batchAppendEvents(
    session_id: string,
    events: InternalEvent[],
    classification: Classification | null,
  ): Promise<Session | null> {
    await this.ensureConnected();

    const raw = await this.redis.get(this.key(session_id));
    if (!raw) return null;

    const session: Session = JSON.parse(raw);
    for (const evt of events) {
      session.events.push(evt);
    }
    session.classification = classification;
    session.updated_at = Date.now();

    await this.redis.setex(this.key(session_id), DEFAULT_TTL_S, JSON.stringify(session));
    return session;
  }

  async updateClassification(
    session_id: string,
    classification: Classification | null,
  ): Promise<Session | null> {
    await this.ensureConnected();

    const raw = await this.redis.get(this.key(session_id));
    if (!raw) return null;

    const session: Session = JSON.parse(raw);
    session.classification = classification;
    session.updated_at = Date.now();

    await this.redis.setex(this.key(session_id), DEFAULT_TTL_S, JSON.stringify(session));
    return session;
  }

  async clearSession(session_id: string): Promise<Session | null> {
    await this.ensureConnected();

    const raw = await this.redis.get(this.key(session_id));
    if (!raw) return null;

    const session: Session = JSON.parse(raw);
    session.events = [];
    session.classification = null;
    session.updated_at = Date.now();

    await this.redis.setex(this.key(session_id), DEFAULT_TTL_S, JSON.stringify(session));
    return session;
  }

  async deleteSession(session_id: string): Promise<boolean> {
    await this.ensureConnected();

    const result = await this.redis.del(this.key(session_id));
    return result > 0;
  }

  async getActiveSessionCount(): Promise<number> {
    await this.ensureConnected();

    let count = 0;
    const stream = this.redis.scanStream({ match: `${KEY_PREFIX}*`, count: 100 });
    for await (const keys of stream) {
      count += (keys as string[]).length;
    }
    return count;
  }

  getTtlMs(): number {
    return DEFAULT_TTL_MS;
  }

  async resetStore(): Promise<void> {
    await this.ensureConnected();

    // Use SCAN to find all session keys and delete them
    let cursor = '0';
    do {
      const [nextCursor, keys] = await this.redis.scan(cursor, 'MATCH', `${KEY_PREFIX}*`, 'COUNT', 100);
      if (keys.length > 0) {
        await this.redis.del(...keys);
      }
      cursor = nextCursor;
    } while (cursor !== '0');
  }

  /** Get the underlying ioredis client (for pub/sub or diagnostics). */
  getClient(): Redis {
    return this.redis;
  }

  /** Gracefully quit the Redis connection. */
  async quit(): Promise<void> {
    try {
      await this.redis.quit();
    } catch {
      // Ignore quit errors
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
//  IN-MEMORY BACKEND (fallback)
// ═══════════════════════════════════════════════════════════════════════════

interface StoreEntry {
  session: Session;
  expiresAt: number;
  lastActivity: number;
}

class MemoryStore implements StoreBackend {
  private store = new Map<string, StoreEntry>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;
  private cleanupStarted = false;

  private startCleanup(): void {
    if (this.cleanupTimer) return;
    this.cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [id, entry] of this.store) {
        if (now >= entry.expiresAt) {
          this.store.delete(id);
        }
      }
    }, 60_000);
    if (this.cleanupTimer && typeof this.cleanupTimer === 'object' && 'unref' in this.cleanupTimer) {
      this.cleanupTimer.unref();
    }
  }

  private stopCleanup(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  private touch(entry: StoreEntry): void {
    const now = Date.now();
    entry.lastActivity = now;
    entry.expiresAt = now + DEFAULT_TTL_MS;
  }

  async getOrCreateSession(session_id: string, user_id?: string): Promise<Session> {
    // Lazy-start cleanup on first use (not in constructor)
    if (!this.cleanupStarted) {
      this.cleanupStarted = true;
      this.startCleanup();
    }

    const existing = this.store.get(session_id);
    const now = Date.now();

    if (existing && now < existing.expiresAt) {
      this.touch(existing);
      return existing.session;
    }

    const session: Session = {
      session_id,
      user_id,
      events: [],
      created_at: now,
      updated_at: now,
      classification: null,
    };

    this.store.set(session_id, {
      session,
      expiresAt: now + DEFAULT_TTL_MS,
      lastActivity: now,
    });

    return session;
  }

  async getSession(session_id: string): Promise<Session | null> {
    const entry = this.store.get(session_id);
    if (!entry) return null;

    const now = Date.now();
    if (now >= entry.expiresAt) {
      this.store.delete(session_id);
      return null;
    }

    this.touch(entry);
    return entry.session;
  }

  async appendEvent(
    session_id: string,
    event: InternalEvent,
    classification: Classification | null,
  ): Promise<Session | null> {
    const entry = this.store.get(session_id);
    if (!entry) return null;

    const now = Date.now();
    entry.session.events.push(event);
    entry.session.classification = classification;
    entry.session.updated_at = now;
    this.touch(entry);

    return entry.session;
  }

  async batchAppendEvents(
    session_id: string,
    events: InternalEvent[],
    classification: Classification | null,
  ): Promise<Session | null> {
    const entry = this.store.get(session_id);
    if (!entry) return null;

    const now = Date.now();
    for (const evt of events) {
      entry.session.events.push(evt);
    }
    entry.session.classification = classification;
    entry.session.updated_at = now;
    this.touch(entry);

    return entry.session;
  }

  async updateClassification(
    session_id: string,
    classification: Classification | null,
  ): Promise<Session | null> {
    const entry = this.store.get(session_id);
    if (!entry) return null;

    entry.session.classification = classification;
    entry.session.updated_at = Date.now();
    return entry.session;
  }

  async clearSession(session_id: string): Promise<Session | null> {
    const entry = this.store.get(session_id);
    if (!entry) return null;

    entry.session.events = [];
    entry.session.classification = null;
    entry.session.updated_at = Date.now();
    return entry.session;
  }

  async deleteSession(session_id: string): Promise<boolean> {
    return this.store.delete(session_id);
  }

  async getActiveSessionCount(): Promise<number> {
    const now = Date.now();
    let count = 0;
    for (const [, entry] of this.store) {
      if (now < entry.expiresAt) count++;
    }
    return count;
  }

  getTtlMs(): number {
    return DEFAULT_TTL_MS;
  }

  async resetStore(): Promise<void> {
    this.store.clear();
    this.stopCleanup();
  }
}

// ═══════════════════════════════════════════════════════════════════════════
//  FACADE — picks backend at module load time
// ═══════════════════════════════════════════════════════════════════════════

const REDIS_URL = process.env['REDIS_URL'] || '';

let backend: StoreBackend;
let backendType: 'redis' | 'memory';

if (REDIS_URL) {
  backend = new RedisStore(REDIS_URL);
  backendType = 'redis';
  console.log(`  📦 Session store: Redis (${REDIS_URL.replace(/\/\/.*@/, '//***@')})`);
} else {
  backend = new MemoryStore();
  backendType = 'memory';
  console.log('  📦 Session store: In-memory (set REDIS_URL for Redis)');
}

// ── Exported API (all async) ────────────────────────────────────────────────

export async function getOrCreateSession(session_id: string, user_id?: string): Promise<Session> {
  return backend.getOrCreateSession(session_id, user_id);
}

export async function getSession(session_id: string): Promise<Session | null> {
  return backend.getSession(session_id);
}

export async function appendEvent(
  session_id: string,
  event: InternalEvent,
  classification: Classification | null,
): Promise<Session | null> {
  return backend.appendEvent(session_id, event, classification);
}

export async function batchAppendEvents(
  session_id: string,
  events: InternalEvent[],
  classification: Classification | null,
): Promise<Session | null> {
  return backend.batchAppendEvents(session_id, events, classification);
}

export async function updateClassification(
  session_id: string,
  classification: Classification | null,
): Promise<Session | null> {
  return backend.updateClassification(session_id, classification);
}

export async function clearSession(session_id: string): Promise<Session | null> {
  return backend.clearSession(session_id);
}

export async function deleteSession(session_id: string): Promise<boolean> {
  return backend.deleteSession(session_id);
}

export async function getActiveSessionCount(): Promise<number> {
  return backend.getActiveSessionCount();
}

export function getTtlMs(): number {
  return backend.getTtlMs();
}

export async function resetStore(): Promise<void> {
  return backend.resetStore();
}

/**
 * Get the configured session TTL in minutes.
 */
export function getTtlMinutes(): number {
  return ttlConfig.ttlMinutes;
}

/**
 * Get the active store backend type.
 */
export function getStoreType(): 'redis' | 'memory' {
  return backendType;
}

/**
 * Get the Redis client instance (only available in Redis mode).
 * Returns null when using the in-memory store.
 */
export function getRedisClient(): Redis | null {
  if (backend instanceof RedisStore) {
    return backend.getClient();
  }
  return null;
}

/**
 * Gracefully shut down the store backend (closes Redis connections).
 */
export async function shutdownStore(): Promise<void> {
  if (backend instanceof RedisStore) {
    await backend.quit();
  }
}
