/**
 * EventTimeline – A modern vertical timeline showing events as they land
 * in real-time, colour-coded by event type.
 *
 * Supports dark mode via `dark:` Tailwind variants.
 */

import { useEffect, useRef } from 'react';
import { Clock, Eye, Scale, ShoppingCart, TicketPercent, CreditCard, Timer } from 'lucide-react';
import type { CustomerEvent, EventType } from '../types';
import { EVENT_LABELS } from '../types';

interface EventTimelineProps {
  events: CustomerEvent[];
}

const EVENT_ICONS: Record<EventType, React.ReactNode> = {
  page_view: <Eye className="w-3.5 h-3.5" />,
  compare_spec: <Scale className="w-3.5 h-3.5" />,
  add_to_cart: <ShoppingCart className="w-3.5 h-3.5" />,
  apply_coupon: <TicketPercent className="w-3.5 h-3.5" />,
  checkout_success: <CreditCard className="w-3.5 h-3.5" />,
  idle_timeout: <Timer className="w-3.5 h-3.5" />,
};

// Static Tailwind class maps (light mode)
const LEGEND_DOT_COLORS: Record<EventType, string> = {
  page_view: 'bg-indigo-500',
  compare_spec: 'bg-amber-500',
  add_to_cart: 'bg-emerald-500',
  apply_coupon: 'bg-pink-500',
  checkout_success: 'bg-violet-500',
  idle_timeout: 'bg-gray-500',
};

const LEGEND_BG_COLORS: Record<EventType, string> = {
  page_view: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300',
  compare_spec: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  add_to_cart: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  apply_coupon: 'bg-pink-50 text-pink-700 dark:bg-pink-950/40 dark:text-pink-300',
  checkout_success: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
  idle_timeout: 'bg-gray-50 text-gray-700 dark:bg-gray-800/60 dark:text-gray-300',
};

const DOT_CLASSES: Record<EventType, string> = {
  page_view: 'bg-indigo-500',
  compare_spec: 'bg-amber-500',
  add_to_cart: 'bg-emerald-500',
  apply_coupon: 'bg-pink-500',
  checkout_success: 'bg-violet-500',
  idle_timeout: 'bg-gray-500',
};

/** Format elapsed time nicely */
function formatElapsed(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}m ${secs}s`;
}

interface TimelineItemProps {
  event: CustomerEvent;
  relativeTime: number;
  isLast: boolean;
}

function EventTimelineItem({ event, relativeTime, isLast }: TimelineItemProps) {
  const dotColor = DOT_CLASSES[event.type];

  return (
    <div className="relative flex gap-4 animate-fade-in-up">
      {/* Timeline line + dot */}
      <div className="flex flex-col items-center">
        <div
          className={`w-8 h-8 rounded-full flex items-center justify-center text-white shadow-sm
            ${dotColor}
            ring-4 ring-white dark:ring-slate-800 z-10`}
        >
          {EVENT_ICONS[event.type]}
        </div>
        {!isLast && (
          <div className="w-0.5 flex-1 bg-slate-200 dark:bg-slate-700 -mt-0.5" />
        )}
      </div>

      {/* Event card (glassmorphism) */}
      <div className="flex-1 pb-5">
        <div
          className="rounded-xl border border-slate-100 dark:border-slate-700/50 p-3
            shadow-sm hover:shadow-md transition-shadow
            bg-white/70 dark:bg-slate-800/50 backdrop-blur-md"
        >
          <div className="flex items-center justify-between mb-1 gap-2">
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
              {EVENT_LABELS[event.type]}
            </span>
            <span className="flex items-center gap-1 text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
              <Clock className="w-3 h-3" />
              {formatElapsed(relativeTime)}
            </span>
          </div>
          {event.payload && Object.keys(event.payload).length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-1">
              {Object.entries(event.payload).map(([key, value]) => (
                <span
                  key={key}
                  className="text-[10px] px-1.5 py-0.5 rounded-md
                    bg-slate-100 dark:bg-slate-700/60
                    text-slate-500 dark:text-slate-300 font-mono"
                >
                  {key}: {value}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function EventTimeline({ events }: EventTimelineProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new events arrive
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [events.length]);

  if (events.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 sm:py-16 text-center">
        <Clock className="w-10 sm:w-12 h-10 sm:h-12 text-slate-300 dark:text-slate-600 mb-3" />
        <p className="text-slate-400 dark:text-slate-500 font-medium">No events yet</p>
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
          Your event timeline will appear here
        </p>
      </div>
    );
  }

  const firstTs = events[0].timestamp;

  return (
    <div className="space-y-1">
      {/* ── Header ─────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <Clock className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Event Timeline
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {events.length} event{events.length !== 1 ? 's' : ''}
          </p>
        </div>

        {/* Legend — wraps on small screens */}
        <div className="flex flex-wrap gap-1.5">
          {(Object.entries(EVENT_LABELS) as [EventType, string][]).map(([type, label]) => (
            <span
              key={type}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${LEGEND_BG_COLORS[type]}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${LEGEND_DOT_COLORS[type]}`} />
              <span className="hidden 2xs:inline">{label}</span>
            </span>
          ))}
        </div>
      </div>

      {/* ── Timeline ────────────────────────── */}
      <div className="max-h-[420px] sm:max-h-[480px] overflow-y-auto pr-1 -mr-1">
        {events.map((event, i) => (
          <EventTimelineItem
            key={event.id}
            event={event}
            relativeTime={event.timestamp - firstTs}
            isLast={i === events.length - 1}
          />
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
