/**
 * EventSimulator – Sidebar panel for manually triggering events
 * and selecting preset customer journeys.
 *
 * Supports dark mode via `dark:` Tailwind variants.
 */

import { useState } from 'react';
import {
  MousePointerClick,
  Eye,
  Scale,
  ShoppingCart,
  TicketPercent,
  CreditCard,
  Timer,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import type { EventType, PresetJourney } from '../types';
import { EVENT_BG_COLORS, EVENT_LABELS } from '../types';
import { PRESET_JOURNEYS } from '../data/presets';

interface EventSimulatorProps {
  onAddEvent: (type: EventType) => void;
  onPlayPreset: (preset: PresetJourney) => void;
  onClear: () => void;
  isPlaying: boolean;
  onPause: () => void;
}

const EVENT_OPTIONS: { type: EventType; icon: React.ReactNode }[] = [
  { type: 'page_view', icon: <Eye className="w-4 h-4" /> },
  { type: 'compare_spec', icon: <Scale className="w-4 h-4" /> },
  { type: 'add_to_cart', icon: <ShoppingCart className="w-4 h-4" /> },
  { type: 'apply_coupon', icon: <TicketPercent className="w-4 h-4" /> },
  { type: 'checkout_success', icon: <CreditCard className="w-4 h-4" /> },
  { type: 'idle_timeout', icon: <Timer className="w-4 h-4" /> },
];

export default function EventSimulator({
  onAddEvent,
  onPlayPreset,
  onClear,
  isPlaying,
  onPause,
}: EventSimulatorProps) {
  const [selectedPreset, setSelectedPreset] = useState<string>(PRESET_JOURNEYS[0].id);

  const handlePlayPreset = () => {
    const preset = PRESET_JOURNEYS.find((p) => p.id === selectedPreset);
    if (preset) {
      onPlayPreset(preset);
    }
  };

  return (
    <div className="space-y-5">
      {/* ── Header ──────────────────────────────────── */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <MousePointerClick className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Event Simulator
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Trigger events or play preset journeys
          </p>
        </div>
        <button
          onClick={onClear}
          className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-all cursor-pointer"
          title="Clear session"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* ── Manual Event Buttons ────────────────────── */}
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
          Manual Trigger
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {EVENT_OPTIONS.map(({ type, icon }) => (
            <button
              key={type}
              onClick={() => onAddEvent(type)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-all
                hover:scale-[1.02] active:scale-95 cursor-pointer
                ${EVENT_BG_COLORS[type]}
                dark:backdrop-blur-md
                hover:shadow-sm disabled:opacity-50 disabled:cursor-not-allowed`}
              disabled={isPlaying}
            >
              {icon}
              <span className="truncate">{EVENT_LABELS[type]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ── Divider ─────────────────────────────────── */}
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-slate-200 dark:border-slate-700/50" />
        </div>
        <div className="relative flex justify-center">
          <span className="bg-white dark:bg-slate-800/60 px-2 text-xs text-slate-400 dark:text-slate-500">
            or
          </span>
        </div>
      </div>

      {/* ── Preset Selector ─────────────────────────── */}
      <div>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
          Preset Journeys
        </p>
        <div className="space-y-2 max-h-64 overflow-y-auto pr-1 -mr-1">
          {PRESET_JOURNEYS.map((preset) => (
            <label
              key={preset.id}
              className={`flex items-start gap-3 p-3 rounded-xl border-2 cursor-pointer transition-all
                ${
                  selectedPreset === preset.id
                    ? 'border-indigo-400 dark:border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/40 shadow-sm'
                    : 'border-slate-100 dark:border-slate-700/50 bg-white dark:bg-slate-800/40 hover:border-slate-200 dark:hover:border-slate-600 hover:shadow-sm'
                }`}
            >
              <input
                type="radio"
                name="preset"
                value={preset.id}
                checked={selectedPreset === preset.id}
                onChange={() => setSelectedPreset(preset.id)}
                className="mt-0.5 accent-indigo-600 dark:accent-indigo-400 shrink-0"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-base">{preset.icon}</span>
                  <span className="text-sm font-medium text-slate-800 dark:text-slate-200">{preset.name}</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{preset.description}</p>
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {preset.events.map((evt, i) => (
                    <span
                      key={i}
                      className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium
                        ${EVENT_BG_COLORS[evt.type]}
                        dark:backdrop-blur-sm`}
                    >
                      {EVENT_LABELS[evt.type].split(' ')[0]}
                    </span>
                  ))}
                </div>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* ── Playback Controls ───────────────────────── */}
      <div className="flex gap-2 pt-1">
        {isPlaying ? (
          <button
            onClick={onPause}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl
              bg-amber-500 hover:bg-amber-600 text-white text-sm font-medium
              transition-all hover:shadow-md active:scale-[0.98] cursor-pointer"
          >
            <Square className="w-4 h-4" />
            Stop Playback
          </button>
        ) : (
          <button
            onClick={handlePlayPreset}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl
              bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500
              text-white text-sm font-medium
              transition-all hover:shadow-lg active:scale-[0.98] cursor-pointer
              disabled:opacity-40 disabled:cursor-not-allowed"
            disabled={isPlaying}
          >
            <Play className="w-4 h-4" />
            Play Journey
          </button>
        )}
      </div>
    </div>
  );
}
