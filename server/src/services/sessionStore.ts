/**
 * Session Store — Dual-mode store with Redis (ioredis) and in-memory fallback.
 *
 * ## Mode Selection
 *   - `REDIS_URL` env var is set         → Redis mode (ioredis)
 *   - `REDIS_URL` is empty / unavailable → In-memory mode (simple Map)
 *
 * ## Redis Key Schema
 *   session:{session_id}  → JSON-serialized Session object
 *   TTL: 30 minutes via EXPIRE (configurable via SESSION_TTL_MINUTES)
 */

import Redis from 'ioredis';
import type { InternalEvent, Session, Classification } from '../types/index.js';

// ── Configuration ───────────────────────────────────────────────────────────

const SESSION_TTL_MINUTES = Math.max(1, Number(process.env['SESSION_TTL_MINUTES']) || 30);
const DEFAULT_TTL_MS = SESSION_TTL_MINUTES * 60 * 1000;
const DEFAULT_TTL_S = Math.floor(DEFAULT_TTL_MS / 1000);
const KEY_PREFIX = 'session:';

// ── Redis Backend ────────────────────────────────────────────────────────────

class RedisStore {
  private redis: Redis;
  private connected = false;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      retryStrategy(times) {
        return Math.min(times * 200, 30000);
      },
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    });

    this.redis.on('connect', () => { this.connected = true; });
    this.redis.on('error', (err) => { this.connected = false; console.error('  ⚠️  Redis:', err.message); });
    this.redis.on('close', () => { this.connected = false; });
  }

  private async ensureConnected(): Promise<void> {
    if (!this.connected) {
      try { await this.redis.connect(); } catch { /* retry */ }
    }
  }
  private key(id: string): string { return `${KEY_PREFIX}${id}`; }

  async getOrCreateSession(session_id: string, user_id?: string): Promise<Session> {
    await this.ensureConnected();
    const existing = await this.redis.get(this.key(session_id));
    if (existing) {
      const session: Session = JSON.parse(existing);
      await this.redis.expire(this.key(session_id), DEFAULT_TTL_S);
      return session;
    }
    const now = Date.now();
    const session: Session = { session_id, user_id, events: [], created_at: now, updated_at: now, classification: null };
    await this.redis.setex(this.key(session_id), DEFAULT_TTL_S, JSON.stringify(session));
    return session;
  }

  async getSession(session_id: string): Promise<Session | null> {
    await this.ensureConnected();
    const raw = await this.redis.get(this.key(session_id));
    if (!raw) return null;
    await this.redis.expire(this.key(session_id), DEFAULT_TTL_S);
    return JSON.parse(raw) as Session;
  }

  async appendEvent(session_id: string, event: InternalEvent, classification: Classification | null): Promise<Session | null> {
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

  async updateClassification(session_id: string, classification: Classification | null): Promise<Session | null> {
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
    return (await this.redis.del(this.key(session_id))) > 0;
  }

  async getActiveSessionCount(): Promise<number> {
    await this.ensureConnected();
    let count = 0;
    const stream = this.redis.scanStream({ match: `${KEY_PREFIX}*`, count: 100 });
    for await (const keys of stream) { count += (keys as string[]).length; }
    return count;
  }

  getTtlMs(): number { return DEFAULT_TTL_MS; }

  async resetStore(): Promise<void> {
    await this.ensureConnected();
    let cursor = '0';
    do {
      const [next, keys] = await this.redis.scan(cursor, 'MATCH', `${KEY_PREFIX}*`, 'COUNT', 100);
      if (keys.length > 0) await this.redis.del(...keys);
      cursor = next;
    } while (cursor !== '0');
  }

  getClient(): Redis { return this.redis; }

  async quit(): Promise<void> {
    try { await this.redis.quit(); } catch { /* ok */ }
  }
}

// ── In-memory Backend ────────────────────────────────────────────────────────

interface StoreEntry { session: Session; expiresAt: number; lastActivity: number; }

class MemoryStore {
  private store = new Map<string, StoreEntry>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;
  private started = false;

  private startCleanup(): void {
    if (this.cleanupTimer) return;
    this.cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [id, e] of this.store) { if (now >= e.expiresAt) this.store.delete(id); }
    }, 60_000);
    if (this.cleanupTimer && 'unref' in this.cleanupTimer) this.cleanupTimer.unref();
  }
  private stopCleanup(): void { if (this.cleanupTimer) { clearInterval(this.cleanupTimer); this.cleanupTimer = null; } }
  private touch(e: StoreEntry): void { const n = Date.now(); e.lastActivity = n; e.expiresAt = n + DEFAULT_TTL_MS; }

  async getOrCreateSession(session_id: string, user_id?: string): Promise<Session> {
    if (!this.started) { this.started = true; this.startCleanup(); }
    const existing = this.store.get(session_id);
    const now = Date.now();
    if (existing && now < existing.expiresAt) { this.touch(existing); return existing.session; }
    const session: Session = { session_id, user_id, events: [], created_at: now, updated_at: now, classification: null };
    this.store.set(session_id, { session, expiresAt: now + DEFAULT_TTL_MS, lastActivity: now });
    return session;
  }

  async getSession(session_id: string): Promise<Session | null> {
    const e = this.store.get(session_id);
    if (!e) return null;
    if (Date.now() >= e.expiresAt) { this.store.delete(session_id); return null; }
    this.touch(e);
    return e.session;
  }

  async appendEvent(session_id: string, event: InternalEvent, classification: Classification | null): Promise<Session | null> {
    const e = this.store.get(session_id);
    if (!e) return null;
    const now = Date.now();
    e.session.events.push(event);
    e.session.classification = classification;
    e.session.updated_at = now;
    this.touch(e);
    return e.session;
  }

  async updateClassification(session_id: string, classification: Classification | null): Promise<Session | null> {
    const e = this.store.get(session_id);
    if (!e) return null;
    e.session.classification = classification;
    e.session.updated_at = Date.now();
    return e.session;
  }

  async clearSession(session_id: string): Promise<Session | null> {
    const e = this.store.get(session_id);
    if (!e) return null;
    e.session.events = [];
    e.session.classification = null;
    e.session.updated_at = Date.now();
    return e.session;
  }

  async deleteSession(session_id: string): Promise<boolean> { return this.store.delete(session_id); }

  async getActiveSessionCount(): Promise<number> {
    const now = Date.now();
    let count = 0;
    for (const [, e] of this.store) { if (now < e.expiresAt) count++; }
    return count;
  }

  getTtlMs(): number { return DEFAULT_TTL_MS; }

  async resetStore(): Promise<void> { this.store.clear(); this.stopCleanup(); }
}

// ── Facade — pick backend at module load time ───────────────────────────────

const REDIS_URL = process.env['REDIS_URL'] || '';
const backend: RedisStore | MemoryStore = REDIS_URL ? new RedisStore(REDIS_URL) : new MemoryStore();
const backendType = REDIS_URL ? 'redis' : 'memory';

if (REDIS_URL) {
  console.log(`  📦 Session store: Redis (${REDIS_URL.replace(/\/\/.*@/, '//***@')})`);
  // Connect eagerly to log success/failure
  (backend as RedisStore).getClient().on('connect', () => console.log('  ✅ Redis connected'));
} else {
  console.log('  📦 Session store: In-memory (set REDIS_URL for Redis)');
}

// ── Exported API ─────────────────────────────────────────────────────────────

export async function getOrCreateSession(session_id: string, user_id?: string): Promise<Session> { return backend.getOrCreateSession(session_id, user_id); }
export async function getSession(session_id: string): Promise<Session | null> { return backend.getSession(session_id); }
export async function appendEvent(session_id: string, event: InternalEvent, classification: Classification | null): Promise<Session | null> { return backend.appendEvent(session_id, event, classification); }
export async function updateClassification(session_id: string, classification: Classification | null): Promise<Session | null> { return backend.updateClassification(session_id, classification); }
export async function clearSession(session_id: string): Promise<Session | null> { return backend.clearSession(session_id); }
export async function deleteSession(session_id: string): Promise<boolean> { return backend.deleteSession(session_id); }
export async function getActiveSessionCount(): Promise<number> { return backend.getActiveSessionCount(); }
export function getTtlMs(): number { return backend.getTtlMs(); }
export async function resetStore(): Promise<void> { return backend.resetStore(); }
export function getTtlMinutes(): number { return SESSION_TTL_MINUTES; }
export function getStoreType(): 'redis' | 'memory' { return backendType; }
export function getRedisClient(): Redis | null { return backend instanceof RedisStore ? backend.getClient() : null; }
export async function shutdownStore(): Promise<void> { if (backend instanceof RedisStore) await backend.quit(); }
