import { Mic, MicOff, Pause, Play, Square, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { ActivationMode, AssistantMode } from '../types/suzume';

export type WakeState = 'standby' | 'awake' | 'manual';

interface VoiceListenerStageProps {
  mode: AssistantMode;
  wakeState: WakeState;
  wakePhrase: string;
  activationMode: ActivationMode;
  analyser: AnalyserNode | null;
  transcriptPreview: string;
  autoSpeak: boolean;
  micArmed: boolean;
  micBlockedHint: boolean;
  dark: boolean;
  onOrbClick: () => void;
  onToggleArm: () => void;
  onWakeManually: () => void;
  onPauseResume: () => void;
  onStopSpeaking: () => void;
  onToggleAutoSpeak: () => void;
  onSwitchMode: (mode: ActivationMode) => void;
}

export function VoiceListenerStage({
  mode,
  wakeState,
  wakePhrase,
  activationMode,
  analyser,
  transcriptPreview,
  autoSpeak,
  micArmed,
  micBlockedHint,
  dark,
  onOrbClick,
  onToggleArm,
  onWakeManually,
  onPauseResume,
  onStopSpeaking,
  onToggleAutoSpeak,
  onSwitchMode,
}: VoiceListenerStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothedLevelRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    const freqData = new Uint8Array(analyser ? analyser.frequencyBinCount : 64);
    const timeData = new Uint8Array(analyser ? analyser.fftSize : 128);
    let phase = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      const cx = width / 2;
      const cy = height / 2;
      const minDim = Math.min(width, height);
      const baseRadius = minDim * 0.25;

      ctx.clearRect(0, 0, width, height);

      const isListening = mode === 'listening';
      const isAwake = isListening && (wakeState === 'awake' || activationMode !== 'wake_word');
      const isStandby = isListening && wakeState === 'standby' && activationMode === 'wake_word';
      const isSpeaking = mode === 'speaking';
      const isThinking = mode === 'thinking';
      const isPaused = mode === 'paused';
      const isApproval = mode === 'awaiting_approval';
      const isError = mode === 'error';

      // Measure real microphone RMS level + spectrum when analyser is live
      let targetLevel = 0;
      if (analyser && isListening) {
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        targetLevel = Math.min(1, rms * 4.2);
      } else if (isSpeaking && !prefersReduced) {
        targetLevel = 0.28 + Math.abs(Math.sin(phase * 1.9)) * 0.26 + Math.abs(Math.cos(phase * 1.1)) * 0.14;
      } else if (isThinking && !prefersReduced) {
        targetLevel = 0.2 + Math.sin(phase * 1.6) * 0.08;
      } else if (isStandby && !prefersReduced) {
        targetLevel = 0.06 + Math.sin(phase * 0.7) * 0.025;
      } else {
        targetLevel = 0.02;
      }

      smoothedLevelRef.current += (targetLevel - smoothedLevelRef.current) * 0.16;
      const amp = smoothedLevelRef.current;

      if (!prefersReduced) {
        phase += isAwake
          ? 0.065
          : isSpeaking
            ? 0.055
            : isThinking
              ? 0.048
              : isStandby
                ? 0.026
                : 0.015;
      }

      // Color palette matched to current state & theme (never garish neon)
      let primaryRgb = '37, 99, 235'; // blue-600
      let secondaryRgb = '14, 165, 233'; // sky-500
      let coreTop = '#3B82F6';
      let coreBottom = '#1D4ED8';

      if (isSpeaking) {
        primaryRgb = '13, 148, 136'; // teal-600
        secondaryRgb = '37, 99, 235';
        coreTop = '#14B8A6';
        coreBottom = '#0F766E';
      } else if (isThinking) {
        primaryRgb = '79, 70, 229'; // indigo-600
        secondaryRgb = '59, 130, 246';
        coreTop = '#6366F1';
        coreBottom = '#4338CA';
      } else if (isStandby) {
        primaryRgb = dark ? '96, 165, 250' : '59, 130, 246';
        secondaryRgb = dark ? '148, 163, 184' : '100, 116, 139';
        coreTop = dark ? '#1E3A8A' : '#60A5FA';
        coreBottom = dark ? '#0F172A' : '#2563EB';
      } else if (isApproval) {
        primaryRgb = '217, 119, 6'; // amber-600
        secondaryRgb = '245, 158, 11';
        coreTop = '#F59E0B';
        coreBottom = '#B45309';
      } else if (isError) {
        primaryRgb = '220, 38, 38'; // red-600
        secondaryRgb = '239, 68, 68';
        coreTop = '#EF4444';
        coreBottom = '#B91C1C';
      } else if (isPaused || mode === 'idle') {
        primaryRgb = dark ? '100, 116, 139' : '148, 163, 184';
        secondaryRgb = dark ? '71, 85, 105' : '203, 213, 225';
        coreTop = dark ? '#334155' : '#E2E8F0';
        coreBottom = dark ? '#1E293B' : '#CBD5E1';
      }

      // Soft ambient halo scaled by real audio energy
      const haloRadius = baseRadius * (1.75 + amp * 0.72);
      const halo = ctx.createRadialGradient(cx, cy, baseRadius * 0.55, cx, cy, haloRadius);
      const haloAlpha = isAwake
        ? 0.24 + amp * 0.16
        : isSpeaking
          ? 0.22 + amp * 0.14
          : isThinking
            ? 0.18
            : isStandby
              ? 0.14 + amp * 0.18
              : 0.06;
      halo.addColorStop(0, `rgba(${primaryRgb}, ${haloAlpha})`);
      halo.addColorStop(0.6, `rgba(${secondaryRgb}, ${haloAlpha * 0.35})`);
      halo.addColorStop(1, `rgba(${primaryRgb}, 0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      // Subtle concentric echo ripples
      const ringCount = isAwake || isSpeaking ? 3 : isStandby ? 2 : 1;
      for (let r = 0; r < ringCount; r++) {
        const waveProgress = (phase * 0.35 + r / ringCount) % 1;
        const ringRadius =
          baseRadius * (1.06 + waveProgress * (isAwake || isSpeaking ? 0.68 : 0.42)) + amp * 16;
        const ringAlpha =
          (1 - waveProgress) * (isAwake ? 0.34 : isSpeaking ? 0.28 : isStandby ? 0.2 : 0.12);
        ctx.strokeStyle = `rgba(${primaryRgb}, ${ringAlpha.toFixed(3)})`;
        ctx.lineWidth = r === 0 ? 1.5 : 1;
        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Radial frequency ticks around the outer perimeter (real FFT reactive)
      const tickCount = 64;
      const tickInner = baseRadius * 1.18;
      ctx.lineCap = 'round';
      for (let i = 0; i < tickCount; i++) {
        const angle = (i / tickCount) * Math.PI * 2 - Math.PI / 2;
        let mag = 0.04;
        if (analyser && isListening) {
          // Mirror spectrum smoothly across circle
          const mirrorIdx = i < tickCount / 2 ? i : tickCount - 1 - i;
          const bin = Math.min(
            freqData.length - 1,
            Math.floor((mirrorIdx / (tickCount / 2)) * freqData.length * 0.72)
          );
          mag = (freqData[bin] / 255) * (isAwake ? 1.0 : 0.55);
        } else if (isSpeaking) {
          mag =
            0.18 +
            Math.abs(Math.sin(phase * 2.2 + i * 0.45)) * 0.42 * (0.6 + 0.4 * Math.cos(i * 0.2));
        } else if (isThinking) {
          const sweep = (Math.sin(phase * 2.5 - i * 0.28) + 1) / 2;
          mag = 0.08 + sweep * 0.38;
        } else if (isStandby) {
          mag = 0.05 + ((Math.sin(phase + i * 0.2) + 1) / 2) * 0.1 + amp * 0.35;
        }

        const tickLen = Math.max(3, 3 + mag * (minDim * 0.1));
        const x1 = cx + Math.cos(angle) * tickInner;
        const y1 = cy + Math.sin(angle) * tickInner;
        const x2 = cx + Math.cos(angle) * (tickInner + tickLen);
        const y2 = cy + Math.sin(angle) * (tickInner + tickLen);

        const tickAlpha = isAwake
          ? 0.32 + mag * 0.62
          : isSpeaking
            ? 0.3 + mag * 0.6
            : isThinking
              ? 0.28 + mag * 0.55
              : isStandby
                ? 0.22 + mag * 0.45
                : dark
                  ? 0.2
                  : 0.28;

        ctx.strokeStyle = `rgba(${i % 2 === 0 ? primaryRgb : secondaryRgb}, ${tickAlpha.toFixed(3)})`;
        ctx.lineWidth = isAwake || isSpeaking ? 2.2 : 1.75;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // Organic fluid voice wave contour around the core orb
      const waveLayers = isAwake || isSpeaking ? 2 : 1;
      for (let layer = 0; layer < waveLayers; layer++) {
        const points = 72;
        ctx.beginPath();
        for (let i = 0; i <= points; i++) {
          const theta = (i / points) * Math.PI * 2;
          let distortion = 0;
          if (!prefersReduced) {
            const harmonic =
              Math.sin(theta * 4 + phase * (1.8 + layer * 0.6)) * 0.55 +
              Math.cos(theta * 7 - phase * (1.3 - layer * 0.4)) * 0.45;
            distortion = harmonic * (isAwake ? 5 + amp * 20 : isSpeaking ? 6 + amp * 16 : isThinking ? 6 : isStandby ? 2.5 + amp * 8 : 1.5);
          }
          const radius = baseRadius * (1.03 + layer * 0.05) + distortion;
          const px = cx + Math.cos(theta) * radius;
          const py = cy + Math.sin(theta) * radius;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(${layer === 0 ? primaryRgb : secondaryRgb}, ${(isAwake ? 0.65 - layer * 0.22 : isSpeaking ? 0.58 - layer * 0.2 : 0.34).toFixed(3)})`;
        ctx.lineWidth = layer === 0 ? 1.8 : 1.25;
        ctx.stroke();
      }

      // Core orb surface
      const coreScale = 1 + amp * (isAwake ? 0.14 : isSpeaking ? 0.1 : 0.05);
      const coreRadius = baseRadius * 0.94 * coreScale;
      const orbGrad = ctx.createRadialGradient(
        cx - coreRadius * 0.28,
        cy - coreRadius * 0.3,
        coreRadius * 0.1,
        cx,
        cy,
        coreRadius
      );
      orbGrad.addColorStop(0, coreTop);
      orbGrad.addColorStop(1, coreBottom);

      ctx.fillStyle = orbGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreRadius, 0, Math.PI * 2);
      ctx.fill();

      // Inner crisp glass sheen (restrained, non-glossy)
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, coreRadius - 0.5, 0, Math.PI * 2);
      ctx.stroke();

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [mode, wakeState, activationMode, analyser, dark]);

  const isListening = mode === 'listening';
  const isStandby = isListening && wakeState === 'standby' && activationMode === 'wake_word';
  const isAwake = isListening && (wakeState === 'awake' || activationMode !== 'wake_word');
  const isSpeaking = mode === 'speaking';
  const isThinking = mode === 'thinking';
  const isPaused = mode === 'paused';

  let headline = 'Ready to listen';
  let subline = `Click the orb to enable hands-free "${wakePhrase}" detection`;

  if (isAwake) {
    headline = "I'm listening";
    subline = 'Speak your command — say "stop" anytime to interrupt';
  } else if (isStandby) {
    headline = `Say "${wakePhrase}"`;
    subline = 'Hands-free wake listener is active';
  } else if (isSpeaking) {
    headline = 'Speaking response';
    subline = `Interrupt anytime or click Stop speaking`;
  } else if (isThinking) {
    headline = 'Thinking';
    subline = 'Planning your request and selecting tools';
  } else if (isPaused) {
    headline = 'Listening paused';
    subline = 'Resume when you are ready';
  } else if (mode === 'awaiting_approval') {
    headline = 'Approval needed';
    subline = 'Review the pending action before Suzume executes it';
  } else if (mode === 'error') {
    headline = 'Microphone or command notice';
    subline = micBlockedHint
      ? 'Allow microphone permission in your browser, then tap the orb'
      : 'Tap the orb to try listening again';
  } else if (activationMode === 'wake_word' && micBlockedHint) {
    headline = 'Tap to enable voice';
    subline = `Browser paused autoplay mic — click the orb to start "${wakePhrase}"`;
  } else if (activationMode === 'push_to_talk') {
    headline = 'Tap to speak';
    subline = 'Push-to-talk mode is active';
  } else if (activationMode === 'continuous') {
    headline = 'Ready for continuous listening';
    subline = 'Tap the orb to begin streaming commands';
  }

  return (
    <section
      aria-label="Real-time voice listener"
      className="relative rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] px-6 py-7 overflow-hidden"
    >
      {/* Top quiet header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-900 dark:text-slate-100">Voice Listener</span>
          <span aria-hidden="true">·</span>
          <span>
            {activationMode === 'wake_word'
              ? `Wake word "${wakePhrase}"`
              : activationMode === 'continuous'
                ? 'Continuous'
                : 'Push to talk'}
          </span>
        </div>

        {/* Interactive segmented activation mode switcher */}
        <div
          role="group"
          aria-label="Activation mode"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17]"
        >
          {(
            [
              { id: 'wake_word', label: 'Wake word' },
              { id: 'continuous', label: 'Continuous' },
              { id: 'push_to_talk', label: 'Push to talk' },
            ] as const
          ).map((item) => {
            const active = activationMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSwitchMode(item.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Centerpiece Animated Real-Time Orb */}
      <div className="mt-4 flex flex-col items-center text-center">
        <div className="relative w-[228px] h-[228px] sm:w-[252px] sm:h-[252px] flex items-center justify-center">
          <canvas
            ref={canvasRef}
            aria-hidden="true"
            className="absolute inset-0 w-full h-full pointer-events-none"
          />
          <button
            type="button"
            onClick={onOrbClick}
            aria-label={
              isListening
                ? isStandby
                  ? `Wake Suzume now or click to talk`
                  : 'Stop listening'
                : 'Start listening'
            }
            className="relative z-10 w-24 h-24 sm:w-[106px] sm:h-[106px] rounded-full flex items-center justify-center text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-4 dark:focus-visible:ring-offset-[#121826] transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] cursor-pointer"
          >
            {isSpeaking ? (
              <Volume2 className="w-8 h-8" />
            ) : isPaused ? (
              <MicOff className="w-8 h-8 text-slate-600 dark:text-slate-200" />
            ) : isListening ? (
              <Mic className="w-8 h-8" />
            ) : (
              <Mic
                className={`w-8 h-8 ${
                  mode === 'idle' ? 'text-slate-600 dark:text-slate-200' : 'text-white'
                }`}
              />
            )}
          </button>
        </div>

        {/* Dynamic Live Status Text */}
        <div className="space-y-1 max-w-lg -mt-1">
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            {headline}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {transcriptPreview ? (
              <span className="text-slate-800 dark:text-slate-200 font-medium">
                “{transcriptPreview}”
              </span>
            ) : (
              subline
            )}
          </p>
        </div>

        {/* Clean Action Row */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={onToggleArm}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              micArmed || isListening
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {micArmed || isListening ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop listener
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" />
                {activationMode === 'wake_word' ? 'Enable Hey Suzume' : 'Start listening'}
              </>
            )}
          </button>

          {isStandby ? (
            <button
              type="button"
              onClick={onWakeManually}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Wake now
            </button>
          ) : null}

          {isListening || isPaused ? (
            <button
              type="button"
              onClick={onPauseResume}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {isPaused ? (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Resume
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  Pause
                </>
              )}
            </button>
          ) : null}

          {isSpeaking ? (
            <button
              type="button"
              onClick={onStopSpeaking}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <VolumeX className="w-3.5 h-3.5" />
              Interrupt
            </button>
          ) : null}

          <button
            type="button"
            onClick={onToggleAutoSpeak}
            aria-pressed={autoSpeak}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            {autoSpeak ? 'Voice reply on' : 'Voice reply off'}
          </button>
        </div>
      </div>
    </section>
  );
}
