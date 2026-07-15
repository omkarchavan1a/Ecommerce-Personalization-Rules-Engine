#!/usr/bin/env node

/**
 * Ecommerce Personalization Backend — Main Entry Point
 *
 * A high-performance, asynchronous REST & WebSocket API server.
 *
 * ## Endpoints
 *   - POST   /api/events              Event ingestion pipeline
 *   - GET    /api/sessions/:session_id Session status
 *   - WS     /api/ws/sessions/:session_id Real-time session push
 *   - WS     /                          Legacy frontend WebSocket protocol
 *
 * ## Running
 *   npx tsx server/src/index.ts
 *   # or: npm run dev:server
 */

import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';

import eventsRouter from './routes/events.js';
import sessionsRouter from './routes/sessions.js';
import { createRateLimiter, loadRateLimiterConfig } from './middleware/rateLimiter.js';
import { setupWebSocketServer, registerPresets } from './services/websocketManager.js';
import { getStoreType, getRedisClient, getTtlMinutes, shutdownStore } from './services/sessionStore.js';

// ── Configuration ───────────────────────────────────────────────────────────

const PORT = Number(process.env.PORT) || 3001;
const rateLimitConfig = loadRateLimiterConfig();

// ── Express App Setup ────────────────────────────────────────────────────────

const app = express();

// Middleware
app.use(cors());
app.use(express.json({ limit: '100kb' }));

// Health check
app.get('/api/health', async (_req, res) => {
  const storeType = getStoreType();
  let redis: { status: string; latencyMs?: number } | null = null;

  if (storeType === 'redis') {
    const client = getRedisClient();
    if (client) {
      const start = Date.now();
      try {
        const pong = await client.ping();
        redis = {
          status: pong === 'PONG' ? 'connected' : 'error',
          latencyMs: Date.now() - start,
        };
      } catch (err) {
        redis = {
          status: 'disconnected',
          latencyMs: Date.now() - start,
        };
      }
    }
  }

  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    store: storeType,
    redis,
  });
});

// Apply rate limiting to the events ingestion endpoint
// Configure via RATE_LIMIT_WINDOW_MS and RATE_LIMIT_MAX_REQUESTS env vars
app.use('/api/events', createRateLimiter());

// Routes
app.use('/api/events', eventsRouter);
app.use('/api/sessions', sessionsRouter);

// ── Preset Journeys ──────────────────────────────────────────────────────────

// Load presets from the frontend data (shared configuration)
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load server-side presets (same as the frontend's presets)
const PRESETS: Record<string, { events: any[]; delays: number[] }> = {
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

// Register presets with the WebSocket manager
registerPresets(PRESETS);

// ── HTTP + WebSocket Server ──────────────────────────────────────────────────

const httpServer = http.createServer(app);

// Attach WebSocket server
setupWebSocketServer(httpServer);

// ── Start ────────────────────────────────────────────────────────────────────

httpServer.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════════════════╗
║      Ecommerce Personalization Backend                       ║
║───────────────────────────────────────────────────────────────║
║  REST API    → http://localhost:${PORT}/api              ║
║  Health      → http://localhost:${PORT}/api/health       ║
║  Events      → POST  /api/events                            ║
║  Events      → PUT   /api/sessions/:session_id/events (batch)║
║  Sessions    → GET   /api/sessions/:session_id               ║
║  Sessions    → DELETE /api/sessions/:session_id               ║
║  WebSocket   → ws://localhost:${PORT}                     ║
║  Sub WS      → ws://localhost:${PORT}/api/ws/sessions/:id ║
║───────────────────────────────────────────────────────────────║
║  Rules Config: server/src/config/rules.json                  ║
║  Session TTL:  ${getTtlMinutes()} minutes${getTtlMinutes() !== 30 ? ' (env)' : '         '}                                    ║
║  Session Store: ${getStoreType() === 'redis' ? 'Redis (ioredis)' : 'In-memory (set REDIS_URL for Redis)'}║
║  Rate Limit:   ${rateLimitConfig.maxRequests} req / ${rateLimitConfig.windowMs / 1000}s per IP        ║
╚═══════════════════════════════════════════════════════════════╝
`);
});

// ── Graceful Shutdown ───────────────────────────────────────────────────────

async function shutdown(): Promise<void> {
  console.log('\n🛑 Shutting down server...');
  await shutdownStore();
  httpServer.close(() => {
    console.log('👋 Goodbye!');
    process.exit(0);
  });

  // Force shutdown after 5 seconds
  setTimeout(() => {
    console.error('⚠️  Forced shutdown after timeout');
    process.exit(1);
  }, 5000);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
