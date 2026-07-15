/**
 * Ecommerce Personalization Backend - Type Definitions
 *
 * These types define the core domain model for the REST & WebSocket API.
 */

// ── Event Types ──────────────────────────────────────────────────────────────

export type EventType =
  | 'page_view'
  | 'compare_spec'
  | 'add_to_cart'
  | 'apply_coupon'
  | 'checkout_success'
  | 'idle_timeout';

// ── API Request/Response Types ───────────────────────────────────────────────

/** Schema for POST /api/events request body */
export interface EventPayload {
  session_id: string;
  user_id?: string;
  event_type: EventType;
  /** ISO-8601 timestamp string */
  timestamp: string;
  metadata?: Record<string, string | number>;
}

/** Internal event representation after parsing and validation */
export interface InternalEvent {
  id: string;
  session_id: string;
  user_id?: string;
  event_type: EventType;
  /** Unix timestamp in milliseconds */
  timestamp: number;
  metadata: Record<string, string | number>;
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

// ── Session ──────────────────────────────────────────────────────────────────

export interface Session {
  session_id: string;
  user_id?: string;
  events: InternalEvent[];
  created_at: number;
  updated_at: number;
  classification: Classification | null;
}

// ── WebSocket Messages ───────────────────────────────────────────────────────

export type WsServerMessage =
  | { type: 'connection_ack'; clientId: string }
  | { type: 'classification_update'; session_id: string; classification: Classification }
  | { type: 'session_cleared'; session_id: string }
  | { type: 'error'; message: string };

export type WsClientMessage =
  | { type: 'subscribe'; session_id: string }
  | { type: 'unsubscribe'; session_id: string };

// ── Rules Engine Config Types ────────────────────────────────────────────────

export type ConditionOperator = '>=' | '<=' | '==' | '>' | '<';

export interface CountCondition {
  type: 'count';
  eventType: EventType;
  operator: ConditionOperator;
  value: number;
}

export interface SequenceCondition {
  type: 'sequence';
  /** The event type that must occur first */
  eventTypeA: EventType;
  /** The event type that must follow */
  eventTypeB: EventType;
  /** If true, eventTypeB must NOT occur after eventTypeA */
  negation?: boolean;
  /** Time window in milliseconds in which the sequence must occur */
  windowMs?: number;
}

export interface TimeDeltaCondition {
  type: 'timeDelta';
  eventTypeA: EventType;
  eventTypeB: EventType;
  operator: ConditionOperator;
  /** Expected time difference in milliseconds */
  value: number;
}

export type RuleCondition = CountCondition | SequenceCondition | TimeDeltaCondition;

export interface RuleConfig {
  /** The shopper persona to classify as when this rule fires */
  state: ShopperState;
  /** Human-readable description shown as evidence */
  description: string;
  /** Array of conditions — ALL must be met for the rule to fire (AND logic) */
  conditions: RuleCondition[];
  /** Strength weight 1–5 */
  strength: number;
  /** The marketing nudge to trigger */
  actionNudge: {
    headline: string;
    description: string;
    cta?: string;
  };
}

export interface RulesConfig {
  rules: RuleConfig[];
}
