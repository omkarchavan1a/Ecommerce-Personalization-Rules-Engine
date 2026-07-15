/**
 * Ecommerce Personalization Rules Engine – In-Memory Classifier
 *
 * A heuristic state-machine that evaluates an array of session events
 * and produces a shopper persona classification with confidence scoring,
 * supporting evidence, and a recommended site action.
 *
 * ## Architecture Note
 *
 * This module is a pure function – it takes events in, returns a
 * classification out.  To connect to a real event stream (WebSockets,
 * Kafka, Kinesis, etc.):
 *
 *   1. Subscribe to the stream and accumulate `CustomerEvent[]` in a buffer.
 *   2. Call `classifySession(events)` on each new batch (debounced).
 *   3. Render the output however you like.
 */

import type {
  CustomerEvent,
  EventType,
  ShopperState,
  Classification,
  ConfidenceScore,
  Evidence,
  RecommendedAction,
} from '../types';

// ── Rule definition helpers ──────────────────────────────────────────────────

interface Rule {
  state: ShopperState;
  /** Human-readable description shown as evidence */
  description: string;
  /** Which event type(s) this rule cares about */
  sourceEvents: EventType[];
  /** Strength weight 1–5 */
  strength: number;
  /** Predicate that returns true when the rule fires */
  evaluate: (events: CustomerEvent[]) => boolean;
}

// ── Rules ────────────────────────────────────────────────────────────────────

/**
 * Each rule is a small, isolated predicate.  Add or remove rules to tune
 * classification behaviour without touching the scoring logic below.
 */
const RULES: Rule[] = [
  // ── Browser ──────────────────────────────────────────────────────────────
  {
    state: 'Browser',
    description: 'High page_view count (5+) across multiple sessions or categories with low cart activity',
    sourceEvents: ['page_view'],
    strength: 3,
    evaluate: (events) => {
      const pageViews = events.filter((e) => e.type === 'page_view').length;
      const cartEvents = events.filter((e) => e.type === 'add_to_cart').length;
      return pageViews >= 5 && cartEvents === 0;
    },
  },
  {
    state: 'Browser',
    description: 'Browsing multiple categories without adding anything to cart',
    sourceEvents: ['page_view'],
    strength: 2,
    evaluate: (events) => {
      const pageViews = events.filter((e) => e.type === 'page_view').length;
      const cartEvents = events.filter((e) => e.type === 'add_to_cart').length;
      return pageViews >= 3 && pageViews < 5 && cartEvents === 0;
    },
  },

  // ── Comparer ─────────────────────────────────────────────────────────────
  {
    state: 'Comparer',
    description: 'Triggered because user clicked "Compare" 3 or more times',
    sourceEvents: ['compare_spec'],
    strength: 5,
    evaluate: (events) => events.filter((e) => e.type === 'compare_spec').length >= 3,
  },
  {
    state: 'Comparer',
    description: 'User is switching back and forth between product comparisons',
    sourceEvents: ['compare_spec'],
    strength: 3,
    evaluate: (events) => {
      const compares = events.filter((e) => e.type === 'compare_spec');
      return compares.length >= 1 && compares.length < 3;
    },
  },

  // ── Discount Seeker ──────────────────────────────────────────────────────
  {
    state: 'Discount Seeker',
    description: 'Applied a coupon code 2 or more times (promo-seeking behaviour)',
    sourceEvents: ['apply_coupon'],
    strength: 5,
    evaluate: (events) => events.filter((e) => e.type === 'apply_coupon').length >= 2,
  },
  {
    state: 'Discount Seeker',
    description: 'Visited a promo/discount page and attempted at least one coupon',
    sourceEvents: ['apply_coupon', 'page_view'],
    strength: 3,
    evaluate: (events) => {
      const coupons = events.filter((e) => e.type === 'apply_coupon').length;
      return coupons === 1;
    },
  },

  // ── Cart Abandoner ───────────────────────────────────────────────────────
  {
    state: 'Cart Abandoner',
    description: 'Added items to cart but then went idle — possible abandonment',
    sourceEvents: ['add_to_cart', 'idle_timeout'],
    strength: 5,
    evaluate: (events) => {
      const hasAddToCart = events.some((e) => e.type === 'add_to_cart');
      const noCheckout = !events.some((e) => e.type === 'checkout_success');
      const hasIdle = events.some((e) => e.type === 'idle_timeout');
      return hasAddToCart && (hasIdle || noCheckout);
    },
  },
  {
    state: 'Cart Abandoner',
    description: 'Added to cart but no checkout within the session window',
    sourceEvents: ['add_to_cart', 'checkout_success'],
    strength: 4,
    evaluate: (events) => {
      const hasAddToCart = events.some((e) => e.type === 'add_to_cart');
      const noCheckout = !events.some((e) => e.type === 'checkout_success');
      return hasAddToCart && noCheckout;
    },
  },

  // ── Loyal Customer ──────────────────────────────────────────────────────
  {
    state: 'Loyal Customer',
    description: 'Completed checkout successfully — strong purchase signal',
    sourceEvents: ['checkout_success'],
    strength: 5,
    evaluate: (events) => events.filter((e) => e.type === 'checkout_success').length >= 1,
  },
];

// ── Persona metadata ────────────────────────────────────────────────────────

interface PersonaMeta {
  icon: string;
  description: string;
  getAction: (events: CustomerEvent[]) => RecommendedAction;
}

const PERSONA_META: Record<ShopperState, PersonaMeta> = {
  Browser: {
    icon: '🔍',
    description: 'Window-shopping without clear intent',
    getAction: () => ({
      headline: 'Spark interest with a curated recommendation',
      description: 'Show a "You might also like" carousel or a trending-products widget to help them find a reason to buy.',
      cta: 'Show personalised recommendations',
    }),
  },
  Comparer: {
    icon: '⚖️',
    description: 'Actively comparing products before deciding',
    getAction: (events) => {
      const compares = events.filter((e) => e.type === 'compare_spec').length;
      return {
        headline: 'Help them decide with a side-by-side comparison',
        description:
          compares >= 3
            ? 'They have compared several items. Offer a live chat prompt or a "Why choose X" summary.'
            : 'They are comparing options. Highlight key differentiators and social proof.',
        cta: 'Enable live chat prompt',
      };
    },
  },
  'Discount Seeker': {
    icon: '🏷️',
    description: 'Price-sensitive and looking for deals',
    getAction: () => ({
      headline: 'Offer a time-limited discount to close the sale',
      description: 'Display a targeted coupon popup or a "Spend X more for free shipping" countdown.',
      cta: 'Show exit-intent coupon',
    }),
  },
  'Cart Abandoner': {
    icon: '🛒',
    description: 'Has intent but hasn\'t completed purchase',
    getAction: () => ({
      headline: 'Reduce friction and re-engage',
      description: 'Show a reminder notification, offer free shipping, or provide a one-click checkout option.',
      cta: 'Display abandoned-cart reminder',
    }),
  },
  'Loyal Customer': {
    icon: '⭐',
    description: 'Repeat purchaser with high lifetime value',
    getAction: () => ({
      headline: 'Reward loyalty and cross-sell',
      description: 'Offer a VIP discount, early access to new arrivals, or a personalised "frequently bought together" suggestion.',
      cta: 'Show VIP loyalty offer',
    }),
  },
};

// ── Confidence scoring ───────────────────────────────────────────────────────

/**
 * Calculate a confidence score (0–100) based on:
 *   - Total weight of all fired rules (normalised)
 *   - Bonus for agreement across multiple distinct rules for the same state
 */
function calculateConfidence(firedRules: Rule[], totalPossibleWeight: number): ConfidenceScore {
  if (firedRules.length === 0) {
    return { value: 0, label: 'Low' };
  }

  // Sum the strength of all fired rules for this state
  const totalWeight = firedRules.reduce((sum, r) => sum + r.strength, 0);

  // Normalise: firedWeight / maxPossibleWeight, then clamp to [0, 100]
  const normalised = Math.min(totalWeight / Math.max(totalPossibleWeight, 1), 1);
  const rawScore = Math.round(normalised * 100);

  // Bonus for rule count diversity (more matching rules => more confident)
  const diversityBonus = Math.min(firedRules.length * 5, 15);
  const value = Math.min(rawScore + diversityBonus, 100);

  const label = value >= 70 ? 'High' : value >= 40 ? 'Medium' : 'Low';
  return { value, label };
}

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Classify a session based on accumulated events.
 *
 * @param events - Ordered array of customer events for this session.
 * @returns A `Classification` object, or `null` if no rules matched.
 */
export function classifySession(events: CustomerEvent[]): Classification | null {
  if (events.length === 0) return null;

  // Score each state by summing the strength of all matching rules
  const stateScores = new Map<ShopperState, { rules: Rule[]; score: number }>();

  for (const rule of RULES) {
    if (rule.evaluate(events)) {
      const entry = stateScores.get(rule.state) ?? { rules: [], score: 0 };
      entry.rules.push(rule);
      entry.score += rule.strength;
      stateScores.set(rule.state, entry);
    }
  }

  if (stateScores.size === 0) return null;

  // Pick the state with the highest total score
  let bestState: ShopperState = 'Browser';
  let bestScore = 0;
  let bestRules: Rule[] = [];

  for (const [state, { rules, score }] of stateScores) {
    if (score > bestScore) {
      bestState = state;
      bestScore = score;
      bestRules = rules;
    }
  }

  // Compute total possible weight for the winning state (all rules for that state)
  const totalPossibleWeight = RULES.filter((r) => r.state === bestState).reduce(
    (sum, r) => sum + r.strength,
    0,
  );

  const confidence = calculateConfidence(bestRules, totalPossibleWeight);
  const meta = PERSONA_META[bestState];

  // Build evidence list
  const evidence: Evidence[] = bestRules.map((rule) => ({
    text: rule.description,
    sourceEvents: rule.sourceEvents,
    strength: rule.strength,
  }));

  const action = meta.getAction(events);

  return {
    state: bestState,
    confidence,
    evidence,
    action,
  };
}
