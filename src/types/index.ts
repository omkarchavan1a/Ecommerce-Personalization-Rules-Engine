/**
 * Ecommerce Personalization Rules Engine - Type Definitions
 *
 * These types define the core domain model. Swap these out for real
 * protobuf/AVRO schemas when connecting to a live event stream.
 */

// ── Event Types ──────────────────────────────────────────────────────────────

export type EventType =
  | 'page_view'
  | 'compare_spec'
  | 'add_to_cart'
  | 'apply_coupon'
  | 'checkout_success'
  | 'idle_timeout';

/** A single customer event within a session */
export interface CustomerEvent {
  id: string;
  type: EventType;
  /** Arbitrary payload – category URL, SKU, coupon code, etc. */
  payload?: Record<string, string>;
  /** Simulated timestamp (ms since session start) */
  timestamp: number;
}

// ── Shopper States ───────────────────────────────────────────────────────────

export type ShopperState =
  | 'Browser'
  | 'Comparer'
  | 'Discount Seeker'
  | 'Cart Abandoner'
  | 'Loyal Customer';

/** Confidence that this classification is correct */
export interface ConfidenceScore {
  value: number; // 0–100
  label: 'Low' | 'Medium' | 'High';
}

/** One piece of evidence justifying the classification */
export interface Evidence {
  text: string;
  /** Which event type(s) triggered this evidence */
  sourceEvents: EventType[];
  /** How strongly this evidence supports the classification (1–5) */
  strength: number;
}

/** A recommended site action tailored to the shopper persona */
export interface RecommendedAction {
  headline: string;
  description: string;
  /** Example: "Show free shipping countdown", "Display exit-intent coupon" */
  cta?: string;
}

// ── Classification Output ────────────────────────────────────────────────────

export interface Classification {
  state: ShopperState;
  confidence: ConfidenceScore;
  evidence: Evidence[];
  action: RecommendedAction;
}

// ── Preset Journey ───────────────────────────────────────────────────────────

export interface PresetJourney {
  id: string;
  name: string;
  description: string;
  icon: string; // emoji or icon name
  events: Omit<CustomerEvent, 'id' | 'timestamp'>[];
  /** Delay between events in ms  (for simulatio playback) */
  delays: number[];
}

// ── Global Session State ────────────────────────────────────────────────────

export interface SessionState {
  events: CustomerEvent[];
  classification: Classification | null;
  isRunning: boolean;
  /** Simulation time offset (ms) */
  elapsedTime: number;
}

// ── Event colour map (used for timeline colour-coding) ──────────────────────

export const EVENT_COLORS: Record<EventType, string> = {
  page_view: 'bg-indigo-500 border-indigo-500',
  compare_spec: 'bg-amber-500 border-amber-500',
  add_to_cart: 'bg-emerald-500 border-emerald-500',
  apply_coupon: 'bg-pink-500 border-pink-500',
  checkout_success: 'bg-violet-500 border-violet-500',
  idle_timeout: 'bg-gray-500 border-gray-500',
};

export const EVENT_BG_COLORS: Record<EventType, string> = {
  page_view: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  compare_spec: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  add_to_cart: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  apply_coupon: 'bg-pink-50 text-pink-700 ring-pink-600/20',
  checkout_success: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  idle_timeout: 'bg-gray-50 text-gray-700 ring-gray-600/20',
};

/** Human-readable event labels */
export const EVENT_LABELS: Record<EventType, string> = {
  page_view: 'Page View',
  compare_spec: 'Compare Specs',
  add_to_cart: 'Add to Cart',
  apply_coupon: 'Apply Coupon',
  checkout_success: 'Checkout Success',
  idle_timeout: 'Idle Timeout',
};
