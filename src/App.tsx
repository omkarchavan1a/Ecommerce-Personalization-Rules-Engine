/**
 * Ecommerce Personalization Rules Engine – Main Application
 *
 * Layout:
 *   ┌──────────────────────────────────────────────────────┐
 *   │  Header (with dark mode toggle)                      │
 *   ├──────────────┬───────────────────────────────────────┤
 *   │              │                                       │
 *   │   Event      │   Dashboard Grid:                     │
 *   │   Simulator  │   ┌──────────────┐  ┌──────────────┐ │
 *   │   (Sidebar)  │   │ Explanation  │  │  Timeline    │ │
 *   │              │   │ Panel        │  │              │ │
 *   │              │   └──────────────┘  └──────────────┘ │
 *   └──────────────┴───────────────────────────────────────┘
 */

import { useState, useEffect, useCallback } from 'react';
import { Sparkles, Globe, Wifi, WifiOff, Loader, Sun, Moon } from 'lucide-react';
import { useEventStream } from './hooks/useEventStream';
import type { ConnectionStatus } from './hooks/useEventStream';
import EventSimulator from './components/EventSimulator';
import ExplanationPanel from './components/ExplanationPanel';
import EventTimeline from './components/EventTimeline';

// ── Dark mode persistence ──────────────────────────────────────────────────

const DARK_KEY = 'rules-engine-theme';

function getInitialDark(): boolean {
  try {
    const stored = localStorage.getItem(DARK_KEY);
    if (stored !== null) return stored === 'dark';
  } catch { /* localStorage unavailable */ }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyDark(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark);
  try {
    localStorage.setItem(DARK_KEY, dark ? 'dark' : 'light');
  } catch { /* noop */ }
}

// ── Components ─────────────────────────────────────────────────────────────

/** Small status indicator for WebSocket connection */
function WsStatus({ status }: { status: ConnectionStatus }) {
  const config: Record<ConnectionStatus, { icon: typeof Wifi; label: string; classes: string }> = {
    connecting: { icon: Loader, label: 'Connecting...', classes: 'text-amber-500' },
    connected: { icon: Wifi, label: 'Live', classes: 'text-emerald-500' },
    disconnected: { icon: WifiOff, label: 'Disconnected', classes: 'text-slate-400' },
    error: { icon: WifiOff, label: 'Error', classes: 'text-red-500' },
  };

  const { icon: Icon, label, classes } = config[status];

  return (
    <div className="flex items-center gap-1.5 text-xs font-medium">
      <Icon
        className={`w-3.5 h-3.5 ${classes} ${
          status === 'connecting' ? 'animate-spin' : ''
        }`}
      />
      <span className="text-slate-500 dark:text-slate-400 hidden sm:inline">{label}</span>
    </div>
  );
}

function App() {
  const { sessionState, addEvent, playPreset, clearSession, isPlaying, pausePlayback, connectionStatus } =
    useEventStream();

  const [dark, setDark] = useState(getInitialDark);

  // Apply dark mode on mount & when it changes
  useEffect(() => { applyDark(dark); }, [dark]);

  const toggleDark = useCallback(() => setDark((d) => !d), []);

  return (
    <div className="min-h-screen">
      {/* ── Header ──────────────────────────────────────────── */}
      <header className="sticky top-0 z-30 glass border-b border-slate-200/60 dark:border-slate-700/50">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-14 sm:h-16">
            {/* Logo area */}
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <div className="p-1.5 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 shadow-md shadow-indigo-200 dark:shadow-indigo-900/50 shrink-0">
                <Sparkles className="w-4 sm:w-5 h-4 sm:h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xs sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  Personalization Rules Engine
                </h1>
                <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
                  In-memory classifier &amp; event simulator
                </p>
              </div>
            </div>

            {/* Right controls */}
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              {/* WebSocket status — hidden on smallest screens */}
              <div className="hidden xs:flex px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/50">
                <WsStatus status={connectionStatus} />
              </div>

              {/* Session status — hidden on small screens */}
              <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/50">
                <span
                  className={`w-2 h-2 rounded-full ${
                    sessionState.isRunning
                      ? 'bg-emerald-500 animate-pulse-dot'
                      : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {sessionState.isRunning ? 'Active' : 'Idle'}
                </span>
              </div>

              {/* Dark mode toggle */}
              <button
                onClick={toggleDark}
                className="p-2 rounded-lg text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-amber-400 transition-all cursor-pointer"
                title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-label="Toggle dark mode"
              >
                {dark ? <Sun className="w-4 sm:w-5 h-4 sm:h-5" /> : <Moon className="w-4 sm:w-5 h-4 sm:h-5" />}
              </button>

              {/* GitHub link */}
              <a
                href="https://github.com"
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all"
                aria-label="GitHub repository"
              >
                <Globe className="w-4 sm:w-5 h-4 sm:h-5" />
              </a>
            </div>
          </div>
        </div>
      </header>

      {/* ── Main Content ───────────────────────────────────── */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
        <div className="flex flex-col lg:flex-row gap-4 sm:gap-6">
          {/* ── Sidebar ───────────────────────────────── */}
          <aside className="lg:w-80 shrink-0">
            <div className="glass-card rounded-2xl p-4 sm:p-5">
              <EventSimulator
                onAddEvent={addEvent}
                onPlayPreset={playPreset}
                onClear={clearSession}
                isPlaying={isPlaying}
                onPause={pausePlayback}
              />
            </div>
          </aside>

          {/* ── Dashboard Grid ────────────────────────── */}
          <main className="flex-1 min-w-0 space-y-4 sm:space-y-6">
            {/* Explanation Panel */}
            <section className="glass-card rounded-2xl p-4 sm:p-6">
              <ExplanationPanel
                classification={sessionState.classification}
                eventCount={sessionState.events.length}
              />
            </section>

            {/* Event Timeline */}
            <section className="glass-card rounded-2xl p-4 sm:p-6">
              <EventTimeline events={sessionState.events} />
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}

export default App;
