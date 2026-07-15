/**
 * Unit tests for the Ecommerce Personalization Rules Engine.
 *
 * Covers all 5 shopper states (Browser, Comparer, Discount Seeker,
 * Cart Abandoner, Loyal Customer), confidence scoring, evidence
 * generation, recommended actions, and edge cases.
 *
 * Confidence scoring formula (per state):
 *   normalised = firedRuleStrengthSum / totalPossibleStrengthForState
 *   rawScore = normalised × 100
 *   diversityBonus = min(firedRuleCount × 5, 15)
 *   value = min(rawScore + diversityBonus, 100)
 *   label: Low (<40), Medium (40–69), High (70+)
 */

import { describe, it, expect } from 'vitest';
import { classifySession } from './rulesEngine';
import type { CustomerEvent } from '../types';

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Create a single event with a given type and optional timestamp offset. */
function evt(
  type: CustomerEvent['type'],
  tsOffset = 0,
  payload?: Record<string, string>,
): CustomerEvent {
  return {
    id: `test-${type}-${tsOffset}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    payload,
    timestamp: Date.now() + tsOffset,
  };
}

/** Assert a classification has the expected state and optional confidence label. */
function expectClassification(
  events: CustomerEvent[],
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

describe('classifySession', () => {
  // ── Edge Cases ──────────────────────────────────────────────────────────

  describe('edge cases', () => {
    it('returns null for an empty event array', () => {
      expect(classifySession([])).toBeNull();
    });

    it('returns null for events that match no rules', () => {
      // A single idle_timeout with no add_to_cart or other events matches nothing
      const events = [evt('idle_timeout')];
      expect(classifySession(events)).toBeNull();
    });

    it('single add_to_cart triggers Cart Abandoner (no-checkout rule)', () => {
      // Cart Abandoner rule: add_to_cart AND no checkout_success
      const events = [evt('add_to_cart')];
      const result = classifySession(events);
      expect(result).not.toBeNull();
      expect(result!.state).toBe('Cart Abandoner');
    });
  });

  // ── Browser ─────────────────────────────────────────────────────────────

  describe('Browser state', () => {
    it('classifies as Browser with Medium confidence when 5+ page_views with no cart', () => {
      // Only rule 1 fires (strength 3 / total 5 = 60 → Medium)
      const events = Array.from({ length: 6 }, (_, i) => evt('page_view', i * 1000));
      const result = expectClassification(events, 'Browser', 'Medium');
      expect(result.evidence.length).toBeGreaterThanOrEqual(1);
      expect(result.action.headline).toContain('curated recommendation');
    });

    it('classifies as Browser with Medium confidence when 3–4 page_views with no cart', () => {
      // Only rule 2 fires (strength 2 / total 5 = 40 → Medium)
      const events = Array.from({ length: 4 }, (_, i) => evt('page_view', i * 1000));
      const result = expectClassification(events, 'Browser', 'Medium');
    });

    it('does NOT classify as Browser when there is cart activity', () => {
      const events = [
        ...Array.from({ length: 5 }, (_, i) => evt('page_view', i * 1000)),
        evt('add_to_cart', 6000, { sku: 'item-1' }),
      ];
      const result = classifySession(events);
      expect(result).not.toBeNull();
      expect(result!.state).not.toBe('Browser');
    });
  });

  // ── Comparer ────────────────────────────────────────────────────────────

  describe('Comparer state', () => {
    it('classifies as Comparer with Medium confidence for 3+ compare_spec clicks', () => {
      // Only rule 3 fires (strength 5 / total 8 = 63 → Medium)
      const events = [
        evt('compare_spec', 1000, { productA: 'a', productB: 'b' }),
        evt('compare_spec', 2000, { productA: 'a', productB: 'c' }),
        evt('compare_spec', 3000, { productA: 'b', productB: 'c' }),
      ];
      const result = expectClassification(events, 'Comparer', 'Medium');
      expect(result.evidence.some((e) => e.text.includes('Compare'))).toBe(true);
      expect(result.action.headline).toContain('Help them decide');
    });

    it('classifies as Comparer with Medium confidence for 1–2 compare_spec', () => {
      // Rule 4 fires (strength 3 / total 8 = 38) + diversity bonus 5 = 43 → Medium
      const events = [
        evt('compare_spec', 1000, { productA: 'a', productB: 'b' }),
        evt('compare_spec', 2000, { productA: 'a', productB: 'c' }),
      ];
      const result = expectClassification(events, 'Comparer', 'Medium');
    });

    it('does NOT classify as Comparer with zero compare_spec events', () => {
      const events = [evt('page_view'), evt('add_to_cart')];
      const result = classifySession(events);
      expect(result).not.toBeNull();
      expect(result!.state).not.toBe('Comparer');
    });
  });

  // ── Discount Seeker ─────────────────────────────────────────────────────

  describe('Discount Seeker state', () => {
    it('classifies as Discount Seeker with Medium confidence for 2+ coupon attempts', () => {
      // Only rule 5 fires (strength 5 / total 8 = 63 → Medium)
      const events = [
        evt('apply_coupon', 1000, { code: 'SAVE10' }),
        evt('apply_coupon', 2000, { code: 'EXTRA5' }),
      ];
      const result = expectClassification(events, 'Discount Seeker', 'Medium');
      expect(result.evidence.some((e) => e.text.includes('coupon code 2'))).toBe(true);
      expect(result.action.cta).toContain('coupon');
    });

    it('classifies as Discount Seeker with Medium confidence for 1 coupon', () => {
      // Rule 6 fires (strength 3 / total 8 = 38) + diversity bonus 5 = 43 → Medium
      const events = [
        evt('page_view', 0, { page: '/promotions' }),
        evt('apply_coupon', 1000, { code: 'SAVE10' }),
      ];
      const result = expectClassification(events, 'Discount Seeker', 'Medium');
    });
  });

  // ── Cart Abandoner ──────────────────────────────────────────────────────

  describe('Cart Abandoner state', () => {
    it('classifies as Cart Abandoner with High confidence when add_to_cart + idle_timeout', () => {
      // Both rules 7 (5) and 8 (4) fire. Total possible = 9.
      // Raw = 9/9 = 100. Bonus = min(2×5,15) = 10. Value = min(110,100) = 100 → High
      const events = [
        evt('add_to_cart', 0, { sku: 'item-1' }),
        evt('idle_timeout', 10000, { duration: '300s' }),
      ];
      const result = expectClassification(events, 'Cart Abandoner', 'High');
      expect(result.evidence.some((e) => e.text.includes('idle'))).toBe(true);
      expect(result.action.headline).toContain('Reduce friction');
    });

    it('classifies as Cart Abandoner with High confidence when add_to_cart without checkout', () => {
      // Both rules 7 (5) and 8 (4) fire. Total possible = 9.
      // Raw = 9/9 = 100. Bonus = min(2×5,15) = 10. Value = min(110,100) = 100 → High
      const events = [
        evt('add_to_cart', 0, { sku: 'item-1' }),
        evt('page_view', 2000, { page: '/checkout' }),
      ];
      const result = expectClassification(events, 'Cart Abandoner', 'High');
    });

    it('does NOT classify as Cart Abandoner when checkout succeeds', () => {
      // Loyal customer (strength 5) beats Cart Abandoner (both need noCheckout)
      const events = [
        evt('add_to_cart', 0, { sku: 'item-1' }),
        evt('checkout_success', 2000, { orderId: 'ORD-1' }),
      ];
      const result = classifySession(events);
      expect(result).not.toBeNull();
      expect(result!.state).not.toBe('Cart Abandoner');
      expect(result!.state).toBe('Loyal Customer');
    });
  });

  // ── Loyal Customer ──────────────────────────────────────────────────────

  describe('Loyal Customer state', () => {
    it('classifies as Loyal Customer with High confidence for a checkout success', () => {
      // Only rule 9 fires (strength 5 / total 5 = 100 → High)
      const events = [evt('checkout_success', 0, { orderId: 'ORD-1' })];
      const result = expectClassification(events, 'Loyal Customer', 'High');
      expect(result.evidence.some((e) => e.text.includes('checkout successfully'))).toBe(true);
      expect(result.action.headline).toContain('Reward loyalty');
    });

    it('classifies as Loyal Customer even with other events present', () => {
      const events = [
        evt('page_view', 0, { page: '/category/new-arrivals' }),
        evt('page_view', 1000, { page: '/product/shoe' }),
        evt('add_to_cart', 2000, { sku: 'shoe' }),
        evt('checkout_success', 3000, { orderId: 'ORD-2' }),
      ];
      const result = expectClassification(events, 'Loyal Customer', 'High');
      expect(result.action.cta).toContain('VIP');
    });
  });

  // ── Scoring / Tie-breaking ──────────────────────────────────────────────

  describe('scoring and tie-breaking', () => {
    it('picks the state with the highest total rule strength', () => {
      // Cart Abandoner: rules 7 (5) + 8 (4) = 9 total strength
      // Discount Seeker: rule 5 (5) = 5 total strength
      const events = [
        evt('add_to_cart', 0, { sku: 'item-1' }),
        evt('idle_timeout', 5000),
        evt('apply_coupon', 2000, { code: 'SAVE10' }),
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
      // 3 page_views: rule 2 (strength 2/5 = 40)
      // 6 page_views: rule 1 (strength 3/5 = 60)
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
      const testCases: [CustomerEvent[], string][] = [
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

  // ── Real-world preset journeys ─────────────────────────────────────────

  describe('real-world preset journeys', () => {
    it('Price Sensitive Shopper → Cart Abandoner (highest scoring)', () => {
      // The journey has 2 coupons (Discount Seeker = 5) AND add_to_cart + idle
      // (Cart Abandoner both rules = 9). Cart Abandoner wins.
      const events = [
        evt('page_view', 0, { page: '/category/electronics' }),
        evt('page_view', 2000, { page: '/product/laptop-123' }),
        evt('compare_spec', 4000, { productA: 'laptop-123', productB: 'laptop-456' }),
        evt('page_view', 6000, { page: '/promotions' }),
        evt('apply_coupon', 8000, { code: 'SAVE10' }),
        evt('page_view', 11000, { page: '/product/laptop-123' }),
        evt('apply_coupon', 13000, { code: 'EXTRA5' }),
        evt('add_to_cart', 16000, { sku: 'laptop-123', qty: '1' }),
        evt('idle_timeout', 18000, { duration: '300s' }),
      ];
      const result = classifySession(events);
      expect(result).not.toBeNull();
      // Cart Abandoner (strength 9) beats Discount Seeker (strength 5)
      expect(result!.state).toBe('Cart Abandoner');
      expect(result!.confidence.label).toBe('High');
    });

    it('Hesitant Buyer → Cart Abandoner (highest scoring)', () => {
      // 3 compares (Comparer = 8) vs add_to_cart + idle (Cart Abandoner = 9)
      const events = [
        evt('page_view', 0, { page: '/category/phones' }),
        evt('page_view', 1500, { page: '/product/phone-a' }),
        evt('page_view', 3000, { page: '/product/phone-b' }),
        evt('compare_spec', 4500, { productA: 'phone-a', productB: 'phone-b' }),
        evt('page_view', 6000, { page: '/product/phone-a' }),
        evt('compare_spec', 7500, { productA: 'phone-a', productB: 'phone-c' }),
        evt('page_view', 9000, { page: '/reviews' }),
        evt('compare_spec', 10500, { productA: 'phone-b', productB: 'phone-c' }),
        evt('add_to_cart', 12000, { sku: 'phone-a', qty: '1' }),
        evt('idle_timeout', 14000, { duration: '600s' }),
      ];
      const result = classifySession(events);
      expect(result).not.toBeNull();
      // Cart Abandoner (9) barely beats Comparer (8)
      expect(result!.state).toBe('Cart Abandoner');
      expect(result!.confidence.label).toBe('High');
    });

    it('Loyal VIP → Loyal Customer', () => {
      const events = [
        evt('checkout_success', 0, { orderId: 'ORD-1234', total: '249.99' }),
        evt('page_view', 5000, { page: '/category/new-arrivals' }),
        evt('page_view', 6000, { page: '/product/new-shoe-2026' }),
        evt('add_to_cart', 7000, { sku: 'new-shoe-2026', qty: '1' }),
        evt('checkout_success', 8000, { orderId: 'ORD-1235', total: '129.99' }),
      ];
      const result = expectClassification(events, 'Loyal Customer', 'High');
      expect(result.evidence.length).toBeGreaterThan(0);
    });

    it('Serial Comparer → Comparer with Medium confidence', () => {
      // 4 compare_spec: only rule 3 fires (>=3). Strength 5/8 = 63 → Medium.
      // (Rule 4 requires < 3 compare_spec)
      const events = [
        evt('page_view', 0, { page: '/category/cameras' }),
        evt('page_view', 2000, { page: '/product/cam-a' }),
        evt('compare_spec', 3500, { productA: 'cam-a', productB: 'cam-b' }),
        evt('page_view', 5000, { page: '/product/cam-b' }),
        evt('compare_spec', 6500, { productA: 'cam-a', productB: 'cam-c' }),
        evt('compare_spec', 8000, { productA: 'cam-b', productB: 'cam-c' }),
        evt('page_view', 9500, { page: '/product/cam-a' }),
        evt('compare_spec', 11000, { productA: 'cam-d', productB: 'cam-e' }),
      ];
      const result = expectClassification(events, 'Comparer', 'Medium');
      // 4 compare_spec events → only rule 3 fires (>=3)
      // Rule 4 requires < 3, so it does NOT fire
      expect(result.evidence.length).toBe(1);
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

    it('produces different confidence values across different scenarios', () => {
      // The diversity bonus (firedRules.length × 5, capped at 15) means even a
      // single weak rule yields at least 45 (Medium). With the current rule set,
      // "Low" (value < 40) only occurs for zero fired rules (returned as null).
      //
      // These three scenarios produce progressively higher confidence values.

      // 1 apply_coupon → Discount Seeker (strength 3/8 = 38) + bonus 5 = 43 → Medium
      const lowResult = classifySession([evt('apply_coupon', 0, { code: 'SAVE10' })]);
      expect(lowResult).not.toBeNull();
      expect(lowResult!.state).toBe('Discount Seeker');
      expect(lowResult!.confidence.label).toBe('Medium');

      // 6 page_views → Browser (strength 3/5 = 60) + bonus 5 = 65 → Medium
      const medResult = classifySession(Array.from({ length: 6 }, (_, i) => evt('page_view', i * 1000)));
      expect(medResult).not.toBeNull();
      expect(medResult!.state).toBe('Browser');
      expect(medResult!.confidence.label).toBe('Medium');

      // checkout_success → Loyal Customer (strength 5/5 = 100) + bonus 5 = 100 → High
      const highResult = classifySession([evt('checkout_success', 0, { orderId: 'ORD-1' })]);
      expect(highResult).not.toBeNull();
      expect(highResult!.state).toBe('Loyal Customer');
      expect(highResult!.confidence.label).toBe('High');

      // Verify progressive ordering
      expect(highResult!.confidence.value).toBeGreaterThan(medResult!.confidence.value);
      expect(medResult!.confidence.value).toBeGreaterThan(lowResult!.confidence.value);
    });
  });
});
