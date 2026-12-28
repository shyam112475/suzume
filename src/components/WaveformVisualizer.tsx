import { useEffect, useRef } from 'react';
import type { AssistantMode } from '../types/suzume';

interface WaveformVisualizerProps {
  mode: AssistantMode;
  analyser: AnalyserNode | null;
  compact?: boolean;
  dark?: boolean;
}

export function WaveformVisualizer({
  mode,
  analyser,
  compact = false,
  dark = false,
}: WaveformVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const bufferLength = analyser ? analyser.frequencyBinCount : 64;
    const dataArray = new Uint8Array(bufferLength);
    let phase = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const draw = () => {
      const width = canvas.getBoundingClientRect().width;
      const height = canvas.getBoundingClientRect().height;
      ctx.clearRect(0, 0, width, height);

      const barCount = compact ? 28 : 44;
      const gap = compact ? 3 : 4;
      const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);
      const centerY = height / 2;

      const isListening = mode === 'listening';
      const isSpeaking = mode === 'speaking';
      const isThinking = mode === 'thinking';

      if (analyser && isListening) {
        analyser.getByteFrequencyData(dataArray);
      }

      phase += isSpeaking ? 0.14 : isThinking ? 0.08 : isListening ? 0.07 : 0.025;

      const grad = ctx.createLinearGradient(0, 0, width, 0);
      if (isListening) {
        grad.addColorStop(0, '#38BDF8');
        grad.addColorStop(0.5, '#2563EB');
        grad.addColorStop(1, '#38BDF8');
      } else if (isSpeaking) {
        grad.addColorStop(0, '#14B8A6');
        grad.addColorStop(0.5, '#0D9488');
        grad.addColorStop(1, '#2563EB');
      } else if (isThinking) {
        grad.addColorStop(0, '#6366F1');
        grad.addColorStop(0.5, '#4F46E5');
        grad.addColorStop(1, '#3B82F6');
      } else if (mode === 'awaiting_approval') {
        grad.addColorStop(0, '#D97706');
        grad.addColorStop(1, '#F59E0B');
      } else if (mode === 'error') {
        grad.addColorStop(0, '#DC2626');
        grad.addColorStop(1, '#EF4444');
      } else {
        grad.addColorStop(0, dark ? '#475569' : '#CBD5E1');
        grad.addColorStop(1, dark ? '#475569' : '#CBD5E1');
      }

      ctx.fillStyle = grad;

      for (let i = 0; i < barCount; i++) {
        const normPos = i / (barCount - 1);
        const envelope = Math.sin(normPos * Math.PI);
        let ratio = 0.08;

        if (analyser && isListening) {
          const distFromCenter = Math.abs(normPos - 0.5) * 2;
          const binIndex = Math.min(
            dataArray.length - 1,
            Math.floor(distFromCenter * (dataArray.length * 0.6))
          );
          const sample = dataArray[binIndex] / 255;
          ratio = Math.max(0.08, sample * 0.96 * (0.42 + 0.58 * envelope));
        } else if (isSpeaking) {
          const wave =
            Math.abs(Math.sin(phase * 1.4 + i * 0.42)) * 0.55 +
            Math.abs(Math.cos(phase * 0.8 + i * 0.25)) * 0.35;
          ratio = Math.max(0.1, wave * envelope);
        } else if (isThinking) {
          const sweep = (Math.sin(phase * 1.8 - i * 0.35) + 1) / 2;
          ratio = Math.max(0.08, (0.15 + sweep * 0.45) * envelope);
        } else if (isListening) {
          const wave = (Math.sin(phase * 1.6 + i * 0.35) + 1) / 2;
          ratio = Math.max(0.09, (0.18 + wave * 0.45) * envelope);
        } else {
          ratio = 0.08 + 0.06 * envelope;
        }

        const barHeight = Math.max(3, ratio * (height * 0.86));
        const x = i * (barWidth + gap);
        const y = centerY - barHeight / 2;

        ctx.beginPath();
        const radius = Math.min(barWidth / 2, 3);
        ctx.roundRect(x, y, barWidth, barHeight, radius);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [mode, analyser, compact, dark]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Live voice waveform"
      className={`w-full block ${compact ? 'h-10' : 'h-16'}`}
    />
  );
}
