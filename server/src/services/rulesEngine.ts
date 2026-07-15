/**
 * Configurable Rules Engine — Ecommerce Personalization Backend
 *
 * Reads rules from a JSON configuration file so they can be modified
 * without redeploying. Supports three condition types:
 *   - count: event occurrence thresholds
 *   - sequence: event ordering checks
 *   - timeDelta: time differential between events
 *
 * Config is cached with a time-based expiry (5 seconds) to avoid
 * synchronous disk I/O on the hot path while still allowing hot-reload.
 * Use `reloadConfig()` to force an immediate reload.
 */

import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import type {
  InternalEvent,
  EventType,
  ShopperState,
  Classification,
  ConfidenceScore,
  Evidence,
  RuleConfig,
  RulesConfig,
  RuleCondition,
} from '../types/index.js';

// ── Config Loading ──────────────────────────────────────────────────────────

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const RULES_CONFIG_PATH = resolve(__dirname, '..', 'config', 'rules.json');

/** Config cache TTL: reload from disk at most every 5 seconds */
const CACHE_TTL_MS = 5000;

interface ConfigCache {
  config: RulesConfig;
  /** Timestamp when this cache entry was loaded */
  loadedAt: number;
}

let configCache: ConfigCache | null = null;

/**
 * Load the rules configuration from disk with time-based caching.
 * Automatically re-reads the file if the cache has expired.
 */
function loadConfig(): RulesConfig {
  const now = Date.now();

  // Return cached config if still fresh
  if (configCache && now - configCache.loadedAt < CACHE_TTL_MS) {
    return configCache.config;
  }

  try {
    const raw = readFileSync(RULES_CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as RulesConfig;

    configCache = {
      config: parsed,
      loadedAt: now,
    };

    return parsed;
  } catch (err) {
    // Fall back to cached config on error
    if (configCache) return configCache.config;
    throw new Error(`Failed to load rules config: ${(err as Error).message}`);
  }
}

/**
 * Force-reload the rules configuration from disk immediately.
 */
export function reloadConfig(): RulesConfig {
  configCache = null;
  return loadConfig();
}

// ── Condition Evaluators ────────────────────────────────────────────────────

/** Evaluate a single condition against the session events */
function evaluateCondition(condition: RuleCondition, events: InternalEvent[]): boolean {
  switch (condition.type) {
    case 'count':
      return evaluateCount(condition, events);
    case 'sequence':
      return evaluateSequence(condition, events);
    case 'timeDelta':
      return evaluateTimeDelta(condition, events);
    default:
      return false;
  }
}

/** Count condition: check event occurrence threshold */
function evaluateCount(
  condition: Extract<RuleCondition, { type: 'count' }>,
  events: InternalEvent[],
): boolean {
  const count = events.filter((e) => e.event_type === condition.eventType).length;
  return compare(count, condition.operator, condition.value);
}

/** Sequence condition: check if event A occurs before/after event B */
function evaluateSequence(
  condition: Extract<RuleCondition, { type: 'sequence' }>,
  events: InternalEvent[],
): boolean {
  const { eventTypeA, eventTypeB, negation = false, windowMs } = condition;

  const indicesA = events
    .map((e, i) => (e.event_type === eventTypeA ? i : -1))
    .filter((i) => i !== -1);
  const indicesB = events
    .map((e, i) => (e.event_type === eventTypeB ? i : -1))
    .filter((i) => i !== -1);

  if (indicesA.length === 0) return negation;
  if (indicesB.length === 0) return !negation;

  const firstA = indicesA[0];
  const firstB = indicesB[0];

  if (negation) {
    return !(firstA < firstB);
  }

  if (!(firstA < firstB)) return false;

  if (windowMs !== undefined) {
    const eventA = events[firstA];
    const eventB = events[firstB];
    const timeDiff = eventB.timestamp - eventA.timestamp;
    if (timeDiff > windowMs) return false;
  }

  return true;
}

/** Time delta condition: check time difference between two event types */
function evaluateTimeDelta(
  condition: Extract<RuleCondition, { type: 'timeDelta' }>,
  events: InternalEvent[],
): boolean {
  const { eventTypeA, eventTypeB, operator, value } = condition;

  const eventsA = events.filter((e) => e.event_type === eventTypeA);
  const eventsB = events.filter((e) => e.event_type === eventTypeB);

  if (eventsA.length === 0 || eventsB.length === 0) return false;

  const lastA = eventsA[eventsA.length - 1];
  const afterA = eventsB.filter((e) => e.timestamp >= lastA.timestamp);

  if (afterA.length === 0) return false;

  const firstB = afterA[0];
  const delta = firstB.timestamp - lastA.timestamp;

  return compare(delta, operator, value);
}

/** Numeric comparison helper */
function compare(a: number, operator: string, b: number): boolean {
  switch (operator) {
    case '>=': return a >= b;
    case '<=': return a <= b;
    case '==': return a === b;
    case '>':  return a > b;
    case '<':  return a < b;
    default:   return false;
  }
}

// ── Confidence Scoring ───────────────────────────────────────────────────────

function calculateConfidence(
  firedRules: RuleConfig[],
  allRulesForState: RuleConfig[],
): ConfidenceScore {
  if (firedRules.length === 0) {
    return { value: 0, label: 'Low' };
  }

  const totalWeight = firedRules.reduce((sum, r) => sum + r.strength, 0);
  const maxPossibleWeight = allRulesForState.reduce((sum, r) => sum + r.strength, 0);

  const normalised = Math.min(totalWeight / Math.max(maxPossibleWeight, 1), 1);
  const rawScore = Math.round(normalised * 100);

  const diversityBonus = Math.min(firedRules.length * 5, 15);
  const value = Math.min(rawScore + diversityBonus, 100);

  const label: 'Low' | 'Medium' | 'High' =
    value >= 70 ? 'High' : value >= 40 ? 'Medium' : 'Low';

  return { value, label };
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Classify a session based on accumulated events.
 *
 * @param events - Ordered array of customer events for this session.
 * @returns A `Classification` object, or `null` if no rules matched.
 */
export function classifySession(events: InternalEvent[]): Classification | null {
  if (events.length === 0) return null;

  const config = loadConfig();

  const stateScores = new Map<ShopperState, { rules: RuleConfig[]; score: number }>();

  for (const rule of config.rules) {
    const allConditionsMet = rule.conditions.every((cond) =>
      evaluateCondition(cond, events),
    );

    if (allConditionsMet) {
      const entry = stateScores.get(rule.state) ?? { rules: [], score: 0 };
      entry.rules.push(rule);
      entry.score += rule.strength;
      stateScores.set(rule.state, entry);
    }
  }

  if (stateScores.size === 0) return null;

  let bestState: ShopperState = 'Browser';
  let bestScore = 0;
  let bestRules: RuleConfig[] = [];

  for (const [state, { rules, score }] of stateScores) {
    if (score > bestScore) {
      bestState = state;
      bestScore = score;
      bestRules = rules;
    }
  }

  const allRulesForState = config.rules.filter((r) => r.state === bestState);
  const confidence = calculateConfidence(bestRules, allRulesForState);

  const evidence: Evidence[] = bestRules.map((rule) => ({
    text: rule.description,
    sourceEvents: getSourceEvents(rule),
    strength: rule.strength,
  }));

  const bestRule = bestRules.reduce((a, b) => (a.strength >= b.strength ? a : b));
  const action = {
    headline: bestRule.actionNudge.headline,
    description: bestRule.actionNudge.description,
    cta: bestRule.actionNudge.cta,
  };

  return {
    state: bestState,
    confidence,
    evidence,
    action,
  };
}

/** Extract unique event types from a rule's conditions for evidence tracking */
function getSourceEvents(rule: RuleConfig): EventType[] {
  const types = new Set<EventType>();
  for (const cond of rule.conditions) {
    if (cond.type === 'count' && cond.eventType) {
      types.add(cond.eventType as EventType);
    } else if (cond.type === 'sequence') {
      types.add(cond.eventTypeA as EventType);
      types.add(cond.eventTypeB as EventType);
    } else if (cond.type === 'timeDelta') {
      types.add(cond.eventTypeA as EventType);
      types.add(cond.eventTypeB as EventType);
    }
  }
  return Array.from(types);
}

/**
 * Get the number of loaded rules (for diagnostics).
 */
export function getRuleCount(): number {
  return loadConfig().rules.length;
}
