/**
 * ExplanationPanel – Displays the shopper persona classification with
 * an elegant badge, confidence meter, evidence list, and recommended action.
 *
 * Supports dark mode via `dark:` Tailwind variants.
 */

import type { Classification, ShopperState } from '../types';
import { ShieldCheck, Lightbulb, TrendingUp, AlertTriangle } from 'lucide-react';

interface ExplanationPanelProps {
  classification: Classification | null;
  eventCount: number;
}

// ── Persona badge configuration (light + dark) ──────────────────────────────

interface PersonaStyle {
  bg: string;
  text: string;
  ring: string;
  gradient: string;
  darkBg: string;
  darkText: string;
  darkRing: string;
}

const PERSONA_STYLES: Record<ShopperState, PersonaStyle> = {
  Browser: {
    bg: 'bg-indigo-100',
    text: 'text-indigo-800',
    ring: 'ring-indigo-600/20',
    gradient: 'from-indigo-500 to-indigo-600',
    darkBg: 'dark:bg-indigo-950/50',
    darkText: 'dark:text-indigo-200',
    darkRing: 'dark:ring-indigo-400/30',
  },
  Comparer: {
    bg: 'bg-amber-100',
    text: 'text-amber-800',
    ring: 'ring-amber-600/20',
    gradient: 'from-amber-500 to-orange-500',
    darkBg: 'dark:bg-amber-950/50',
    darkText: 'dark:text-amber-200',
    darkRing: 'dark:ring-amber-400/30',
  },
  'Discount Seeker': {
    bg: 'bg-pink-100',
    text: 'text-pink-800',
    ring: 'ring-pink-600/20',
    gradient: 'from-pink-500 to-rose-500',
    darkBg: 'dark:bg-pink-950/50',
    darkText: 'dark:text-pink-200',
    darkRing: 'dark:ring-pink-400/30',
  },
  'Cart Abandoner': {
    bg: 'bg-red-100',
    text: 'text-red-800',
    ring: 'ring-red-600/20',
    gradient: 'from-red-500 to-rose-500',
    darkBg: 'dark:bg-red-950/50',
    darkText: 'dark:text-red-200',
    darkRing: 'dark:ring-red-400/30',
  },
  'Loyal Customer': {
    bg: 'bg-emerald-100',
    text: 'text-emerald-800',
    ring: 'ring-emerald-600/20',
    gradient: 'from-emerald-500 to-teal-500',
    darkBg: 'dark:bg-emerald-950/50',
    darkText: 'dark:text-emerald-200',
    darkRing: 'dark:ring-emerald-400/30',
  },
};

const STATE_ICONS: Record<ShopperState, string> = {
  Browser: '🔍',
  Comparer: '⚖️',
  'Discount Seeker': '🏷️',
  'Cart Abandoner': '🛒',
  'Loyal Customer': '⭐',
};

function ConfidenceGauge({ value, label }: { value: number; label: string }) {
  const getColor = () => {
    if (value >= 70) return 'text-emerald-600 dark:text-emerald-400 stroke-emerald-500 dark:stroke-emerald-400';
    if (value >= 40) return 'text-amber-600 dark:text-amber-400 stroke-amber-500 dark:stroke-amber-400';
    return 'text-slate-500 dark:text-slate-400 stroke-slate-400 dark:stroke-slate-500';
  };

  const getStrokeBg = () => {
    return '#e2e8f0';
  };

  const circumference = 2 * Math.PI * 28;
  const offset = circumference - (value / 100) * circumference;

  return (
    <div className="flex items-center gap-3">
      <div className="relative w-16 h-16 flex-shrink-0">
        <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
          <circle
            cx="32" cy="32" r="28"
            fill="none"
            stroke={getStrokeBg()}
            className="dark:opacity-30"
            strokeWidth="5"
          />
          <circle
            cx="32" cy="32" r="28"
            fill="none"
            className={getColor()}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{ transition: 'stroke-dashoffset 0.6s ease-out' }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={`text-sm font-bold ${getColor()}`}>{value}%</span>
        </div>
      </div>
      <div>
        <p className="text-xs text-slate-500 dark:text-slate-400">Confidence</p>
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium
            ${value >= 70 ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
              : value >= 40 ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
              : 'bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300'}`}
        >
          {label}
        </span>
      </div>
    </div>
  );
}

export default function ExplanationPanel({ classification, eventCount }: ExplanationPanelProps) {
  if (!classification || eventCount === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 sm:py-16 text-center">
        <ShieldCheck className="w-10 sm:w-12 h-10 sm:h-12 text-slate-300 dark:text-slate-600 mb-4" />
        <p className="text-slate-400 dark:text-slate-500 font-medium">No classification yet</p>
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
          Trigger events to see the rules engine in action
        </p>
      </div>
    );
  }

  const styles = PERSONA_STYLES[classification.state];

  return (
    <div className="space-y-5 animate-slide-in">
      {/* ── Persona Badge ────────────────────────────── */}
      <div className="text-center">
        <div
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-2xl
            ${styles.bg} ${styles.text} ${styles.ring}
            ${styles.darkBg} ${styles.darkText} ${styles.darkRing}
            ring-2 transition-all`}
        >
          <span className="text-2xl">{STATE_ICONS[classification.state]}</span>
          <div className="text-left">
            <p className="text-xs font-medium opacity-70 dark:opacity-80">Shopper Persona</p>
            <p className="text-lg font-bold leading-tight">{classification.state}</p>
          </div>
        </div>
      </div>

      {/* ── Confidence Gauge ─────────────────────────── */}
      <div className="flex justify-center">
        <ConfidenceGauge value={classification.confidence.value} label={classification.confidence.label} />
      </div>

      {/* ── Evidence List ────────────────────────────── */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <TrendingUp className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Evidence</h3>
          <span className="text-xs text-slate-400 dark:text-slate-500">
            ({classification.evidence.length} rules matched)
          </span>
        </div>
        <ul className="space-y-2">
          {classification.evidence.map((ev, i) => (
            <li
              key={i}
              className="flex items-start gap-2.5 p-2.5 rounded-lg
                bg-slate-50 dark:bg-slate-800/40
                border border-slate-100 dark:border-slate-700/50
                animate-fade-in-up"
              style={{ animationDelay: `${i * 80}ms` }}
            >
              {/* Strength indicator */}
              <div className="flex flex-col items-center gap-0.5 pt-0.5">
                {Array.from({ length: ev.strength }, (_, j) => (
                  <div
                    key={j}
                    className={`w-1 h-1 rounded-full ${
                      classification.confidence.value >= 70
                        ? 'bg-emerald-400 dark:bg-emerald-500'
                        : classification.confidence.value >= 40
                          ? 'bg-amber-400 dark:bg-amber-500'
                          : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                  />
                ))}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{ev.text}</p>
            </li>
          ))}
        </ul>
      </div>

      {/* ── Recommended Action ───────────────────────── */}
      <div
        className="rounded-xl bg-gradient-to-br from-indigo-50 to-purple-50
          dark:from-indigo-950/40 dark:to-purple-950/40
          border border-indigo-100 dark:border-indigo-900/50 p-4"
      >
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-indigo-100 dark:bg-indigo-900/60 shrink-0">
            <Lightbulb className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-indigo-900 dark:text-indigo-200">
              {classification.action.headline}
            </h3>
            <p className="text-xs text-indigo-700/70 dark:text-indigo-300/70 mt-1 leading-relaxed">
              {classification.action.description}
            </p>
            {classification.action.cta && (
              <div
                className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg
                  bg-indigo-600/10 dark:bg-indigo-400/10
                  text-indigo-700 dark:text-indigo-300
                  text-xs font-medium"
              >
                <AlertTriangle className="w-3 h-3" />
                {classification.action.cta}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Event summary ────────────────────────────── */}
      <p className="text-[11px] text-slate-400 dark:text-slate-500 text-center">
        Based on {eventCount} event{eventCount !== 1 ? 's' : ''} in this session
      </p>
    </div>
  );
}
