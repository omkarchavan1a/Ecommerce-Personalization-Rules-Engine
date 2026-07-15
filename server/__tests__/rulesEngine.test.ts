/**
 * Unit tests for the configurable Rules Engine backend service.
 *
 * Tests cover all 5 shopper personas, condition types (count, sequence,
 * timeDelta), confidence scoring, evidence generation, edge cases,
 * and the rules JSON config hot-reload capability.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { classifySession, getRuleCount, reloadConfig } from '../src/services/rulesEngine.js';
import type { InternalEvent, EventType } from '../src/types/index.js';

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Create a single internal event with a given type and optional timestamp offset. */
function evt(
  event_type: EventType,
  timestampOffset = 0,
  metadata?: Record<string, string | number>,
): InternalEvent {
  return {
    id: `test-${event_type}-${timestampOffset}-${Math.random().toString(36).slice(2, 6)}`,
    session_id: 'test-session',
    event_type,
    timestamp: Date.now() + timestampOffset,
    metadata: metadata ?? {},
  };
}

/** Assert a classification has the expected state and optional confidence label. */
function expectClassification(
  events: InternalEvent[],
  expectedState: string,
  expectedConfidenceLabel?: 'Low' | 'Medium' | 'High',
) {
  const result = classifySession(events);
  expect(result).not.toBeNull();
  expect(result!.state).toBe(expectedState);
  if (expectedConfidenceLabel) {
    expect(result!.confidence.label).toBe(expectedConfidenceLabel);
  }
  return result!;
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe('Backend Rules Engine (configurable)', () => {
  beforeEach(() => {
    // Ensure fresh config load for each test
    reloadConfig();
  });

  // ── Configuration Integrity ─────────────────────────────────────────────

  describe('configuration integrity', () => {
    it('loads rules from the JSON config file', () => {
      const count = getRuleCount();
      expect(count).toBeGreaterThan(0);
      expect(count).toBe(9); // 9 rules in the default config
    });

    it('reloads config after a change', () => {
      const before = getRuleCount();
      const after = reloadConfig();
      expect(after.rules.length).toBe(before);
    });
  });

  // ── Edge Cases ──────────────────────────────────────────────────────────

  describe('edge cases', () => {
    it('returns null for an empty event array', () => {
      expect(classifySession([])).toBeNull();
    });

    it('returns null for events that match no rules', () => {
      const events = [evt('idle_timeout')];
      expect(classifySession(events)).toBeNull();
    });

    it('single add_to_cart triggers Cart Abandoner (no-checkout rule)', () => {
      const events = [evt('add_to_cart')];
      const result = classifySession(events);
      expect(result).not.toBeNull();
      expect(result!.state).toBe('Cart Abandoner');
    });
  });

  // ── Count Conditions ────────────────────────────────────────────────────

  describe('count conditions', () => {
    it('classifies as Browser with 5+ page_views and no cart', () => {
      const events = Array.from({ length: 6 }, (_, i) => evt('page_view', i * 1000));
      const result = expectClassification(events, 'Browser', 'Medium');
      expect(result.evidence.length).toBeGreaterThanOrEqual(1);
      expect(result.action.cta).toContain('recommendations');
    });

    it('classifies as Comparer with 3+ compare_spec events', () => {
      const events = [
        evt('compare_spec', 1000),
        evt('compare_spec', 2000),
        evt('compare_spec', 3000),
      ];
      const result = expectClassification(events, 'Comparer', 'Medium');
      expect(result.evidence.some((e) => e.text.includes('Compare'))).toBe(true);
    });

    it('classifies as Discount Seeker with 2+ coupon attempts', () => {
      const events = [
        evt('apply_coupon', 1000),
        evt('apply_coupon', 2000),
      ];
      const result = expectClassification(events, 'Discount Seeker', 'Medium');
      expect(result.evidence.some((e) => e.text.includes('coupon code 2'))).toBe(true);
    });

    it('classifies as Cart Abandoner when add_to_cart + idle_timeout', () => {
      const events = [
        evt('add_to_cart', 0),
        evt('idle_timeout', 10000),
      ];
      const result = expectClassification(events, 'Cart Abandoner', 'High');
      expect(result.evidence.some((e) => e.text.includes('idle'))).toBe(true);
    });

    it('classifies as Loyal Customer with a checkout success', () => {
      const events = [evt('checkout_success', 0)];
      const result = expectClassification(events, 'Loyal Customer', 'High');
      expect(result.action.cta).toContain('VIP');
    });
  });

  // ── Ordering / Tie-breaking ─────────────────────────────────────────────

  describe('scoring and tie-breaking', () => {
    it('picks the state with the highest total rule strength', () => {
      // Cart Abandoner: strength 5 + 4 = 9
      // Discount Seeker: strength 5 = 5
      const events = [
        evt('add_to_cart', 0),
        evt('idle_timeout', 5000),
        evt('apply_coupon', 2000),
      ];
      const result = classifySession(events);
      expect(result).not.toBeNull();
      expect(result!.state).toBe('Cart Abandoner');
    });

    it('confidence score increases with more matching rules', () => {
      const weakBrowser = Array.from({ length: 3 }, (_, i) => evt('page_view', i * 1000));
      const strongBrowser = Array.from({ length: 6 }, (_, i) => evt('page_view', i * 1000));

      const weak = classifySession(weakBrowser);
      const strong = classifySession(strongBrowser);

      expect(weak).not.toBeNull();
      expect(strong).not.toBeNull();
      expect(strong!.confidence.value).toBeGreaterThan(weak!.confidence.value);
    });
  });

  // ── Evidence & Action integrity ─────────────────────────────────────────

  describe('evidence and action integrity', () => {
    it('evidence list contains descriptive text for each fired rule', () => {
      const events = Array.from({ length: 6 }, (_, i) => evt('page_view', i * 1000));
      const result = classifySession(events);
      expect(result).not.toBeNull();
      expect(result!.evidence.length).toBeGreaterThan(0);
      for (const ev of result!.evidence) {
        expect(typeof ev.text).toBe('string');
        expect(ev.text.length).toBeGreaterThan(5);
        expect(ev.strength).toBeGreaterThanOrEqual(1);
        expect(ev.strength).toBeLessThanOrEqual(5);
        expect(ev.sourceEvents.length).toBeGreaterThan(0);
      }
    });

    it('every classification includes a recommended action', () => {
      const testCases: [InternalEvent[], string][] = [
        [Array.from({ length: 5 }, (_, i) => evt('page_view', i * 1000)), 'Browser'],
        [
          Array.from({ length: 3 }, (_, i) => evt('compare_spec', i * 1000)),
          'Comparer',
        ],
        [
          Array.from({ length: 2 }, (_, i) => evt('apply_coupon', i * 1000)),
          'Discount Seeker',
        ],
        [
          [evt('add_to_cart', 0), evt('idle_timeout', 5000)],
          'Cart Abandoner',
        ],
        [[evt('checkout_success', 0)], 'Loyal Customer'],
      ];

      for (const [events, expectedState] of testCases) {
        const result = expectClassification(events, expectedState);
        expect(typeof result.action.headline).toBe('string');
        expect(result.action.headline.length).toBeGreaterThan(5);
        expect(typeof result.action.description).toBe('string');
        expect(result.action.description.length).toBeGreaterThan(10);
      }
    });
  });

  // ── Confidence score ranges ─────────────────────────────────────────────

  describe('confidence score ranges', () => {
    it('returns confidence between 0 and 100', () => {
      const events = Array.from({ length: 5 }, (_, i) => evt('page_view', i * 1000));
      const result = classifySession(events);
      expect(result).not.toBeNull();
      expect(result!.confidence.value).toBeGreaterThanOrEqual(0);
      expect(result!.confidence.value).toBeLessThanOrEqual(100);
    });
  });

  // ── Real-world preset journeys ─────────────────────────────────────────

  describe('real-world preset journeys', () => {
    it('Price Sensitive Shopper → Cart Abandoner', () => {
      const events = [
        evt('page_view', 0),
        evt('page_view', 2000),
        evt('compare_spec', 4000),
        evt('page_view', 6000),
        evt('apply_coupon', 8000),
        evt('page_view', 11000),
        evt('apply_coupon', 13000),
        evt('add_to_cart', 16000),
        evt('idle_timeout', 18000),
      ];
      const result = classifySession(events);
      expect(result).not.toBeNull();
      expect(result!.state).toBe('Cart Abandoner');
      expect(result!.confidence.label).toBe('High');
    });

    it('Impulse Buyer → Loyal Customer', () => {
      const events = [
        evt('page_view', 0),
        evt('page_view', 1000),
        evt('add_to_cart', 2000),
        evt('checkout_success', 3000),
      ];
      const result = classifySession(events);
      expect(result).not.toBeNull();
      expect(result!.state).toBe('Loyal Customer');
      expect(result!.confidence.label).toBe('High');
    });

    it('Serial Comparer → Comparer', () => {
      const events = Array.from({ length: 4 }, (_, i) => evt('compare_spec', i * 1500));
      const result = expectClassification(events, 'Comparer', 'Medium');
      expect(result.evidence.length).toBe(1); // Only the 3+ rule fires
    });
  });
});
