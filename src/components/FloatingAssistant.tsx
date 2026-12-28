import { Maximize2, Mic, MicOff, Pause, Send, Square, VolumeX } from 'lucide-react';
import { FormEvent, useState } from 'react';
import type { AssistantMode } from '../types/suzume';
import { WaveformVisualizer } from './WaveformVisualizer';

interface FloatingAssistantProps {
  mode: AssistantMode;
  modeLabel: string;
  wakeState?: 'standby' | 'awake' | 'manual';
  analyser: AnalyserNode | null;
  latestReply: string;
  transcriptPreview: string;
  pendingCount: number;
  dark: boolean;
  onStartStop: () => void;
  onWakeManually?: () => void;
  onPauseResume: () => void;
  onStopSpeaking: () => void;
  onSubmitCommand: (text: string) => void;
  onExpand: () => void;
  onOpenApprovals: () => void;
}

export function FloatingAssistant({
  mode,
  modeLabel,
  wakeState,
  analyser,
  latestReply,
  transcriptPreview,
  pendingCount,
  dark,
  onStartStop,
  onWakeManually,
  onPauseResume,
  onStopSpeaking,
  onSubmitCommand,
  onExpand,
  onOpenApprovals,
}: FloatingAssistantProps) {
  const [draft, setDraft] = useState('');
  const isListening = mode === 'listening';
  const isPaused = mode === 'paused';
  const isSpeaking = mode === 'speaking';

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    onSubmitCommand(text);
  };

  return (
    <aside
      aria-label="Floating Suzume assistant"
      className="fixed bottom-6 right-6 z-40 w-[348px] max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] shadow-xl overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-tight">
            Suzume
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {modeLabel}
          </div>
        </div>
        <button
          type="button"
          onClick={onExpand}
          title="Return to full workspace"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          Expand
        </button>
      </div>

      <div className="p-4 space-y-3">
        <div className="rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200/80 dark:border-slate-800 px-3 py-2.5">
          <WaveformVisualizer mode={mode} analyser={analyser} compact dark={dark} />
          {transcriptPreview ? (
            <p className="mt-2 text-xs text-slate-700 dark:text-slate-300 line-clamp-2">
              {transcriptPreview}
            </p>
          ) : null}
        </div>

        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-4">
          {latestReply}
        </p>

        {pendingCount > 0 ? (
          <button
            type="button"
            onClick={onOpenApprovals}
            className="w-full px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-xs font-medium text-left hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors"
          >
            {pendingCount} pending action{pendingCount > 1 ? 's' : ''} awaiting approval — review
          </button>
        ) : null}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onStartStop}
            className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              isListening
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {isListening ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" />
                Listen
              </>
            )}
          </button>
          {isListening && wakeState === 'standby' && onWakeManually ? (
            <button
              type="button"
              onClick={onWakeManually}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Wake
            </button>
          ) : null}
          {(isListening || isPaused) ? (
            <button
              type="button"
              onClick={onPauseResume}
              title={isPaused ? 'Resume listening' : 'Pause listening'}
              className="inline-flex items-center justify-center px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {isPaused ? <MicOff className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>
          ) : null}
          {isSpeaking ? (
            <button
              type="button"
              onClick={onStopSpeaking}
              title="Stop speaking"
              className="inline-flex items-center justify-center px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <VolumeX className="w-3.5 h-3.5" />
            </button>
          ) : null}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Type a command..."
            className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="Send command"
            className="inline-flex items-center justify-center p-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-40 hover:opacity-90 transition-opacity shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </aside>
  );
}
