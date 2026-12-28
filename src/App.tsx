import {
  Activity,
  Brain,
  Check,
  Clock,
  Code2,
  FolderOpen,
  History,
  ListChecks,
  Menu,
  Mic,
  Minimize2,
  Moon,
  Package,
  Send,
  Settings,
  ShieldAlert,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FloatingAssistant } from './components/FloatingAssistant';
import { AgentTasksView, MemoryView } from './components/Phase2Views';
import { CodingAgentView } from './components/Phase3Views';
import { AutomationView } from './components/Phase4Views';
import {
  DesktopPackageView,
  HistoryView,
  PermissionsView,
  SandboxView,
  SettingsView,
} from './components/Views';
import { VoiceListenerStage, type WakeState } from './components/VoiceListenerStage';
import type {
  ActiveNavSection,
  AgentTaskRun,
  AppStatePayload,
  AssistantMode,
  ConversationMessage,
  DesktopPackageFile,
  MemoryCategory,
  MemoryEntry,
  PendingApprovalAction,
  PermissionPolicy,
  ProcessEntry,
  SuzumeSettings,
  SystemSnapshot,
  ToolActionRecord,
} from './types/suzume';

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface SpeechRecognitionResultEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
}

const DEFAULT_SETTINGS: SuzumeSettings = {
  wakeWord: 'Hey Suzume',
  activationMode: 'wake_word',
  autoSpeak: true,
  ttsProvider: 'gemini',
  ttsVoice: 'Kore',
  aiModel: 'gemini-helium',
  continuousSilenceMs: 1400,
  projectRootHint: 'C:\\Users\\Developer\\Projects',
  theme: 'light',
  requireApproval: {
    open_application: false,
    close_application: true,
    open_website: false,
    keyboard_mouse_action: true,
    take_screenshot: false,
    file_create_write: false,
    file_delete: true,
    run_powershell_command: true,
    run_terminal_command: false,
    manage_process: true,
  },
};

const QUICK_COMMANDS = [
  'Find all C# files in SampleBookEWS containing SQL queries.',
  'Read the SampleBookEWS project structure and explain how it works.',
  'Check whether .NET, Node, Python, and Git are ready.',
  'Remember that my favorite IDE for C# is Visual Studio 2022.',
  'What is currently running on my computer?',
  'Run PowerShell Get-Date to check the clock.',
];

function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result ?? '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio.'));
    reader.readAsDataURL(blob);
  });
}

function matchWakePhrase(
  spoken: string,
  configuredWakeWord: string
): { matched: boolean; remainder: string } {
  const cleaned = spoken.trim();
  const wakeTarget = configuredWakeWord.trim().toLowerCase().replace(/[^a-z0-9\s]/g, '');

  const candidates = new Set<string>([
    'hey suzume',
    'hi suzume',
    'okay suzume',
    'ok suzume',
    'hey suzumi',
    'hey suzu me',
    'hey susume',
    'hey suzumy',
    'hey suzuma',
    'hey sue zume',
    'hey sume',
    'suzume',
    'suzumi',
  ]);
  if (wakeTarget) {
    candidates.add(wakeTarget);
    if (!wakeTarget.startsWith('hey ')) {
      candidates.add(`hey ${wakeTarget}`);
    }
  }

  // Prefer longest phrase match first so "hey suzume" strips cleanly
  const ordered = Array.from(candidates).sort((a, b) => b.length - a.length);
  const lower = cleaned.toLowerCase();

  for (const phrase of ordered) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const regex = new RegExp(`\\b${escaped}\\b[,.:!?\\s]*`, 'i');
    const match = regex.exec(lower);
    if (match) {
      const remainder = cleaned.slice(match.index + match[0].length).replace(/^[,.\s]+/, '').trim();
      return { matched: true, remainder };
    }
  }

  return { matched: false, remainder: '' };
}

function playWakeChime(): void {
  try {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    const ctx = new AudioCtor();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(523.25, now); // C5
    gain1.gain.setValueAtTime(0.001, now);
    gain1.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc1.connect(gain1).connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.18);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(783.99, now + 0.09); // G5
    gain2.gain.setValueAtTime(0.001, now + 0.09);
    gain2.gain.exponentialRampToValueAtTime(0.08, now + 0.11);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc2.connect(gain2).connect(ctx.destination);
    osc2.start(now + 0.09);
    osc2.stop(now + 0.3);

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 400);
  } catch {
    // ignore chime error if audio context is unavailable
  }
}

function statusPillText(status: ToolActionRecord['status']): string {
  switch (status) {
    case 'completed':
      return 'Completed';
    case 'approved_executed':
      return 'Approved & executed';
    case 'queued_windows':
      return 'Queued for Windows agent';
    case 'awaiting_approval':
      return 'Awaiting approval';
    case 'denied':
      return 'Denied';
    case 'failed':
      return 'Failed';
  }
}

function statusColor(status: ToolActionRecord['status']): string {
  switch (status) {
    case 'completed':
    case 'approved_executed':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'queued_windows':
      return 'text-blue-700 dark:text-blue-400';
    case 'awaiting_approval':
      return 'text-amber-700 dark:text-amber-400';
    case 'denied':
    case 'failed':
      return 'text-red-700 dark:text-red-400';
  }
}

export default function App() {
  const [activeNav, setActiveNav] = useState<ActiveNavSection>('assistant');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [floatingMode, setFloatingMode] = useState(false);

  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [settings, setSettings] = useState<SuzumeSettings>(DEFAULT_SETTINGS);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApprovalAction[]>([]);
  const [commandHistory, setCommandHistory] = useState<ToolActionRecord[]>([]);
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [tasks, setTasks] = useState<AgentTaskRun[]>([]);
  const [processes, setProcesses] = useState<ProcessEntry[]>([]);
  const [runningTask, setRunningTask] = useState(false);
  const [systemSnapshot, setSystemSnapshot] = useState<SystemSnapshot | null>(null);
  const [packageFiles, setPackageFiles] = useState<DesktopPackageFile[]>([]);

  const [mode, setMode] = useState<AssistantMode>('idle');
  const [wakeState, setWakeState] = useState<WakeState>('standby');
  const [micArmed, setMicArmed] = useState(false);
  const [micBlockedHint, setMicBlockedHint] = useState(false);
  const [transcriptPreview, setTranscriptPreview] = useState('');
  const [draft, setDraft] = useState('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [testingVoice, setTestingVoice] = useState(false);
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);

  // Real audio refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const keepListeningRef = useRef(false);
  const pausedRef = useRef(false);
  const wakeStateRef = useRef<WakeState>('standby');
  const modeRef = useRef<AssistantMode>('idle');
  const awakeTimeoutRef = useRef<number | null>(null);
  const autoArmedRef = useRef(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    wakeStateRef.current = wakeState;
  }, [wakeState]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const clearAwakeTimeout = useCallback(() => {
    if (awakeTimeoutRef.current !== null) {
      window.clearTimeout(awakeTimeoutRef.current);
      awakeTimeoutRef.current = null;
    }
  }, []);

  const enterStandby = useCallback(() => {
    clearAwakeTimeout();
    wakeStateRef.current = 'standby';
    setWakeState('standby');
    setTranscriptPreview('');
  }, [clearAwakeTimeout]);

  const enterAwake = useCallback(() => {
    clearAwakeTimeout();
    playWakeChime();
    wakeStateRef.current = 'awake';
    setWakeState('awake');
    setTranscriptPreview('');
    awakeTimeoutRef.current = window.setTimeout(() => {
      if (keepListeningRef.current && settings.activationMode === 'wake_word') {
        enterStandby();
      }
    }, 9000);
  }, [clearAwakeTimeout, enterStandby, settings.activationMode]);

  const isDark = settings.theme === 'dark';

  // Sync Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // Initial data load
  const loadSystemSnapshot = useCallback(async () => {
    try {
      const [sysRes, procRes] = await Promise.all([
        fetch('/api/system'),
        fetch('/api/processes'),
      ]);
      if (sysRes.ok) {
        setSystemSnapshot((await sysRes.json()) as SystemSnapshot);
      }
      if (procRes.ok) {
        const pData = (await procRes.json()) as { processes: ProcessEntry[] };
        setProcesses(pData.processes ?? []);
      }
    } catch {
      // ignore transient network failure
    }
  }, []);

  useEffect(() => {
    const boot = async () => {
      try {
        const [stateRes, sysRes, pkgRes, procRes] = await Promise.all([
          fetch('/api/state'),
          fetch('/api/system'),
          fetch('/api/desktop-package'),
          fetch('/api/processes'),
        ]);
        if (stateRes.ok) {
          const data = (await stateRes.json()) as AppStatePayload;
          setMessages(data.messages);
          setSettings(data.settings);
          setPendingApprovals(data.pendingApprovals);
          setCommandHistory(data.commandHistory);
          setMemories(data.memories ?? []);
          setTasks(data.tasks ?? []);
        }
        if (sysRes.ok) {
          setSystemSnapshot((await sysRes.json()) as SystemSnapshot);
        }
        if (procRes.ok) {
          const pData = (await procRes.json()) as { processes: ProcessEntry[] };
          setProcesses(pData.processes ?? []);
        }
        if (pkgRes.ok) {
          const pkgData = (await pkgRes.json()) as { files: DesktopPackageFile[] };
          setPackageFiles(pkgData.files ?? []);
        }
      } catch {
        setStatusNotice('Unable to load initial workspace state from local server.');
      } finally {
        setLoading(false);
      }
    };
    void boot();
  }, []);

  useEffect(() => {
    if (activeNav === 'assistant') {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, activeNav]);

  // Stop any playing speech audio
  const stopSpeaking = useCallback(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setMode((prev) => (prev === 'speaking' ? (keepListeningRef.current ? 'listening' : 'idle') : prev));
  }, []);

  // Speak text using Gemini 3.8 Flash Lite TTS or browser fallback
  const speakText = useCallback(
    async (text: string, overrideSettings?: SuzumeSettings) => {
      const cfg = overrideSettings ?? settings;
      const clean = text.replace(/[`*_#]/g, '').trim();
      if (!clean) return;

      stopSpeaking();
      setMode('speaking');

      if (cfg.ttsProvider === 'gemini') {
        try {
          const res = await fetch('/api/voice/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: clean, voice: cfg.ttsVoice }),
          });
          if (res.ok) {
            const data = (await res.json()) as { audioBase64: string; mimeType: string };
            const audio = new Audio(`data:${data.mimeType};base64,${data.audioBase64}`);
            activeAudioRef.current = audio;
            audio.onended = () => {
              activeAudioRef.current = null;
              setMode((prev) =>
                prev === 'speaking' ? (keepListeningRef.current ? 'listening' : 'idle') : prev
              );
              if (keepListeningRef.current && cfg.activationMode === 'wake_word') {
                enterStandby();
              }
            };
            audio.onerror = () => {
              activeAudioRef.current = null;
              setMode(keepListeningRef.current ? 'listening' : 'idle');
            };
            await audio.play();
            return;
          }
        } catch {
          // Fall through cleanly to browser speech synthesis if server TTS unavailable
        }
      }

      if ('speechSynthesis' in window) {
        const utterance = new SpeechSynthesisUtterance(clean);
        utterance.rate = 1.02;
        utterance.onend = () => {
          setMode((prev) =>
            prev === 'speaking' ? (keepListeningRef.current ? 'listening' : 'idle') : prev
          );
          if (keepListeningRef.current && cfg.activationMode === 'wake_word') {
            enterStandby();
          }
        };
        utterance.onerror = () => setMode(keepListeningRef.current ? 'listening' : 'idle');
        window.speechSynthesis.speak(utterance);
      } else {
        setMode(keepListeningRef.current ? 'listening' : 'idle');
      }
    },
    [enterStandby, settings, stopSpeaking]
  );

  // Stop microphone streams & recognizers
  const teardownAudio = useCallback(() => {
    clearAwakeTimeout();
    keepListeningRef.current = false;
    pausedRef.current = false;
    setMicArmed(false);
    wakeStateRef.current = 'standby';
    setWakeState('standby');

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }

    analyserRef.current = null;
    setAnalyserNode(null);
  }, [clearAwakeTimeout]);

  useEffect(() => {
    return () => {
      teardownAudio();
      stopSpeaking();
    };
  }, [teardownAudio, stopSpeaking]);

  // Send natural language command to backend Gemini tool-calling engine
  const submitCommand = useCallback(
    async (rawText: string, source: 'voice' | 'text' = 'text') => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      // Handle immediate local voice stop/interruption commands
      const lower = cleaned.toLowerCase();
      if (
        source === 'voice' &&
        (lower === 'stop' ||
          lower === 'stop listening' ||
          lower === 'stop talking' ||
          lower === 'quiet' ||
          lower === 'be quiet')
      ) {
        stopSpeaking();
        teardownAudio();
        setTranscriptPreview('');
        setMode('idle');
        setStatusNotice('Voice stopped.');
        return;
      }

      if (source === 'voice' && lower === 'pause listening') {
        pausedRef.current = true;
        if (recognitionRef.current) {
          try {
            recognitionRef.current.stop();
          } catch {
            // ignore
          }
        }
        setMode('paused');
        return;
      }

      setStatusNotice(null);
      setTranscriptPreview('');
      setMode('thinking');

      const optimisticUser: ConversationMessage = {
        id: `temp-${Date.now()}`,
        role: 'user',
        text: cleaned,
        source,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);

      try {
        const res = await fetch('/api/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: cleaned, source }),
        });
        const data = (await res.json()) as {
          userMessage?: ConversationMessage;
          assistantMessage?: ConversationMessage;
          errorMessage?: ConversationMessage;
          pendingApprovals?: PendingApprovalAction[];
          commandHistory?: ToolActionRecord[];
          systemSnapshot?: SystemSnapshot;
          error?: string;
        };

        if (!res.ok) {
          setMessages((prev) => [
            ...prev.filter((m) => m.id !== optimisticUser.id),
            ...(data.userMessage ? [data.userMessage] : [optimisticUser]),
            ...(data.errorMessage
              ? [data.errorMessage]
              : [
                  {
                    id: `err-${Date.now()}`,
                    role: 'system' as const,
                    text: data.error ?? 'Failed to process command.',
                    source: 'text' as const,
                    timestamp: new Date().toISOString(),
                    error: data.error,
                  },
                ]),
          ]);
          setMode('error');
          setStatusNotice(data.error ?? 'Failed to process command.');
          return;
        }

        setMessages((prev) => [
          ...prev.filter((m) => m.id !== optimisticUser.id),
          ...(data.userMessage ? [data.userMessage] : [optimisticUser]),
          ...(data.assistantMessage ? [data.assistantMessage] : []),
        ]);
        if (data.pendingApprovals) setPendingApprovals(data.pendingApprovals);
        if (data.commandHistory) setCommandHistory(data.commandHistory);
        if (data.systemSnapshot) setSystemSnapshot(data.systemSnapshot);

        const hasNewApproval = data.assistantMessage?.actions?.some(
          (a) => a.status === 'awaiting_approval'
        );

        if (settings.autoSpeak && data.assistantMessage?.text) {
          await speakText(data.assistantMessage.text);
        } else if (hasNewApproval) {
          setMode('awaiting_approval');
        } else if (keepListeningRef.current) {
          setMode('listening');
          if (settings.activationMode === 'wake_word') enterStandby();
        } else {
          setMode('idle');
        }
      } catch {
        setStatusNotice('Connection error while reaching the local Suzume server.');
        setMode('error');
      }
    },
    [enterStandby, settings.activationMode, settings.autoSpeak, speakText, stopSpeaking, teardownAudio]
  );

  // Start real microphone listening (SpeechRecognition + MediaRecorder fallback)
  const startListening = useCallback(
    async (options?: { silentFail?: boolean; overrideMode?: SuzumeSettings['activationMode'] }) => {
      const effectiveMode = options?.overrideMode ?? settings.activationMode;
      stopSpeaking();
      setStatusNotice(null);
      setTranscriptPreview('');

      // Initialize Web Audio analyser for live reactive orb waveform
      try {
        if (!streamRef.current && navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          streamRef.current = stream;
          const ctx = new AudioContext();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.8;
          source.connect(analyser);
          audioCtxRef.current = ctx;
          analyserRef.current = analyser;
          setAnalyserNode(analyser);
        }
        setMicBlockedHint(false);
      } catch {
        setMicBlockedHint(true);
        setMicArmed(false);
        if (!options?.silentFail) {
          setStatusNotice(
            'Microphone access was denied or is unavailable. Click the orb after allowing mic permission, or type below.'
          );
          setMode('error');
        }
        return;
      }

      const RecognitionCtor = getSpeechRecognitionCtor();
      keepListeningRef.current = effectiveMode !== 'push_to_talk';
      pausedRef.current = false;
      setMicArmed(true);

      if (effectiveMode === 'wake_word') {
        wakeStateRef.current = 'standby';
        setWakeState('standby');
      } else {
        wakeStateRef.current = 'manual';
        setWakeState('manual');
      }

      setMode('listening');

      if (RecognitionCtor) {
        if (recognitionRef.current) {
          try {
            recognitionRef.current.abort();
          } catch {
            // ignore
          }
          recognitionRef.current = null;
        }

        const recognition = new RecognitionCtor();
        recognition.continuous = effectiveMode !== 'push_to_talk';
        recognition.interimResults = true;
        recognition.lang = 'en-US';

        recognition.onresult = (event) => {
          if (pausedRef.current) return;

          let interim = '';
          let finalChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const item = event.results[i];
            if (item.isFinal) {
              finalChunk += item[0].transcript;
            } else {
              interim += item[0].transcript;
            }
          }

          const combined = (finalChunk || interim).trim();

          // Ignore Suzume's own speech echo except direct interruption words
          if (modeRef.current === 'speaking') {
            const lowerCheck = combined.toLowerCase();
            if (lowerCheck.includes('stop') || lowerCheck.includes('quiet') || lowerCheck.includes('interrupt')) {
              stopSpeaking();
              setTranscriptPreview('');
            }
            return;
          }

          // Instant interim wake-word trigger while in standby
          if (effectiveMode === 'wake_word' && wakeStateRef.current === 'standby') {
            const interimCheck = matchWakePhrase(combined, settings.wakeWord);
            if (interimCheck.matched) {
              if (!finalChunk.trim()) {
                // Heard "Hey Suzume" mid-utterance — wake the orb immediately with chime
                enterAwake();
                if (interimCheck.remainder) {
                  setTranscriptPreview(interimCheck.remainder);
                }
                return;
              }

              // Final utterance includes wake word
              if (interimCheck.remainder) {
                playWakeChime();
                enterStandby();
                void submitCommand(interimCheck.remainder, 'voice');
              } else {
                enterAwake();
              }
              return;
            }

            // Quietly display faint heard snippet without nagging
            setTranscriptPreview('');
            return;
          }

          // Awake or continuous/push-to-talk mode: stream live words
          setTranscriptPreview(combined);

          if (effectiveMode === 'wake_word' && wakeStateRef.current === 'awake' && combined) {
            clearAwakeTimeout();
            awakeTimeoutRef.current = window.setTimeout(() => {
              if (keepListeningRef.current && effectiveMode === 'wake_word') {
                enterStandby();
              }
            }, 9000);
          }

          if (finalChunk.trim()) {
            const spoken = finalChunk.trim();
            if (effectiveMode === 'wake_word') {
              // Strip repeated "Hey Suzume" if user said it again while already awake
              const stripped = matchWakePhrase(spoken, settings.wakeWord);
              const commandText = stripped.matched ? stripped.remainder : spoken;
              if (!commandText) {
                enterAwake();
                return;
              }
              enterStandby();
              void submitCommand(commandText, 'voice');
              return;
            }

            if (effectiveMode === 'push_to_talk') {
              teardownAudio();
            }
            void submitCommand(spoken, 'voice');
          }
        };

        recognition.onerror = (event) => {
          if (event.error === 'not-allowed' || event.error === 'audio-capture') {
            setMicBlockedHint(true);
            setStatusNotice('Microphone permission blocked in browser settings.');
            teardownAudio();
            setMode('error');
          } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
            setStatusNotice(`Voice recognition notice: ${event.error}`);
          }
        };

        recognition.onend = () => {
          if (keepListeningRef.current && !pausedRef.current) {
            window.setTimeout(() => {
              if (keepListeningRef.current && !pausedRef.current && recognitionRef.current === recognition) {
                try {
                  recognition.start();
                } catch {
                  // ignore restart race
                }
              }
            }, 180);
          } else if (!pausedRef.current) {
            teardownAudio();
            setMode((prev) => (prev === 'listening' ? 'idle' : prev));
          }
        };

        recognitionRef.current = recognition;
        try {
          recognition.start();
        } catch {
          setStatusNotice('Could not start speech recognition.');
          teardownAudio();
          setMode('error');
        }
        return;
      }

      // Fallback: record real audio blob and transcribe via server Gemini 3.5 Transcribe
    if (streamRef.current && typeof MediaRecorder !== 'undefined') {
      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(streamRef.current);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        if (chunks.length === 0) return;
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: mimeType });
        void (async () => {
          setMode('thinking');
          setTranscriptPreview('Transcribing audio...');
          try {
            const audioBase64 = await blobToBase64(blob);
            const res = await fetch('/api/voice/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64, mimeType }),
            });
            const data = (await res.json()) as { text?: string; error?: string };
            if (!res.ok || !data.text) {
              setStatusNotice(data.error ?? 'No speech detected in audio clip.');
              setTranscriptPreview('');
              setMode('idle');
              return;
            }
            await submitCommand(data.text, 'voice');
          } catch {
            setStatusNotice('Audio transcription failed.');
            setTranscriptPreview('');
            setMode('error');
          }
        })();
      };
      recorder.start();
      setTranscriptPreview('Recording audio — press Stop when finished speaking.');
    }
  }, [
    clearAwakeTimeout,
    enterAwake,
    enterStandby,
    settings.activationMode,
    settings.wakeWord,
    stopSpeaking,
    submitCommand,
    teardownAudio,
  ]);

  // Automatically arm hands-free "Hey Suzume" wake listener on load
  useEffect(() => {
    if (loading || autoArmedRef.current) return;
    if (settings.activationMode === 'wake_word') {
      autoArmedRef.current = true;
      void startListening({ silentFail: true });
    }
  }, [loading, settings.activationMode, startListening]);

  const stopListening = useCallback(() => {
    const recorderActive = mediaRecorderRef.current?.state === 'recording';
    keepListeningRef.current = false;
    pausedRef.current = false;

    if (recorderActive && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
      setAnalyserNode(null);
      return;
    }

    teardownAudio();
    setTranscriptPreview('');
    setMode((prev) => (prev === 'listening' || prev === 'paused' ? 'idle' : prev));
  }, [teardownAudio]);

  const toggleListen = useCallback(() => {
    if (micArmed || mode === 'listening' || mode === 'paused') {
      stopListening();
    } else {
      void startListening();
    }
  }, [micArmed, mode, startListening, stopListening]);

  const handleOrbClick = useCallback(() => {
    if (mode === 'speaking') {
      stopSpeaking();
      if (settings.activationMode === 'wake_word' && keepListeningRef.current) {
        enterAwake();
      }
      return;
    }
    if (mode === 'listening' && settings.activationMode === 'wake_word' && wakeState === 'standby') {
      enterAwake();
      return;
    }
    toggleListen();
  }, [enterAwake, mode, settings.activationMode, stopSpeaking, toggleListen, wakeState]);

  const togglePause = useCallback(() => {
    if (mode === 'listening') {
      pausedRef.current = true;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      setMode('paused');
      setTranscriptPreview('Listening paused.');
    } else if (mode === 'paused') {
      pausedRef.current = false;
      setMode('listening');
      setTranscriptPreview('Resumed listening...');
      if (recognitionRef.current) {
        try {
          recognitionRef.current.start();
        } catch {
          void startListening();
        }
      }
    }
  }, [mode, startListening]);

  const handleResolveApproval = useCallback(async (id: string, decision: 'approve' | 'deny') => {
    try {
      const res = await fetch(`/api/approvals/${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        resolvedAction: ToolActionRecord;
        summaryMessage: ConversationMessage;
        pendingApprovals: PendingApprovalAction[];
        commandHistory: ToolActionRecord[];
        tasks?: AgentTaskRun[];
        memories?: MemoryEntry[];
        systemSnapshot: SystemSnapshot;
      };
      setPendingApprovals(data.pendingApprovals);
      setCommandHistory(data.commandHistory);
      if (data.tasks) setTasks(data.tasks);
      if (data.memories) setMemories(data.memories);
      setSystemSnapshot(data.systemSnapshot);
      setMessages((prev) =>
        [
          ...prev.map((m) =>
            m.actions
              ? {
                  ...m,
                  actions: m.actions.map((a) => (a.id === id ? data.resolvedAction : a)),
                }
              : m
          ),
          data.summaryMessage,
        ]
      );
      setMode(data.pendingApprovals.length > 0 ? 'awaiting_approval' : 'idle');
    } catch {
      setStatusNotice('Could not submit approval decision.');
    }
  }, []);

  const handleRunAgentTask = useCallback(async (goal: string) => {
    setRunningTask(true);
    setStatusNotice(null);
    setMode('thinking');
    try {
      const res = await fetch('/api/tasks/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal }),
      });
      const data = (await res.json()) as {
        task?: AgentTaskRun;
        tasks?: AgentTaskRun[];
        pendingApprovals?: PendingApprovalAction[];
        commandHistory?: ToolActionRecord[];
        memories?: MemoryEntry[];
        systemSnapshot?: SystemSnapshot;
        error?: string;
      };
      if (!res.ok) {
        setStatusNotice(data.error ?? 'Agent task failed.');
        setMode('error');
        return;
      }
      if (data.tasks) setTasks(data.tasks);
      if (data.pendingApprovals) setPendingApprovals(data.pendingApprovals);
      if (data.commandHistory) setCommandHistory(data.commandHistory);
      if (data.memories) setMemories(data.memories);
      if (data.systemSnapshot) setSystemSnapshot(data.systemSnapshot);
      setMode(data.task?.status === 'awaiting_approval' ? 'awaiting_approval' : 'idle');
    } catch {
      setStatusNotice('Failed to reach Suzume agent orchestrator.');
      setMode('error');
    } finally {
      setRunningTask(false);
    }
  }, []);

  const handleCancelTask = useCallback(async (taskId: string) => {
    const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { tasks: AgentTaskRun[] };
      setTasks(data.tasks);
    }
  }, []);

  const handleSaveMemory = useCallback(
    async (payload: { key: string; value: string; category: MemoryCategory }) => {
      const res = await fetch('/api/memories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json()) as { memories: MemoryEntry[] };
        setMemories(data.memories);
        setStatusNotice(`Saved memory "${payload.key}".`);
      }
    },
    []
  );

  const handleDeleteMemory = useCallback(async (id: string) => {
    const res = await fetch(`/api/memories/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      const data = (await res.json()) as { memories: MemoryEntry[] };
      setMemories(data.memories);
    }
  }, []);

  const handleSaveSettings = useCallback(
    async (patch: Partial<SuzumeSettings>) => {
      const optimistic: SuzumeSettings = {
        ...settings,
        ...patch,
        requireApproval: {
          ...settings.requireApproval,
          ...(patch.requireApproval ?? {}),
        },
      };
      setSettings(optimistic);
      try {
        const res = await fetch('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(optimistic),
        });
        if (res.ok) {
          const saved = (await res.json()) as SuzumeSettings;
          setSettings(saved);
        }
      } catch {
        setStatusNotice('Failed to save settings.');
      }
    },
    [settings]
  );

  const handleUpdatePolicy = useCallback(
    (key: keyof PermissionPolicy, value: boolean) => {
      void handleSaveSettings({
        requireApproval: {
          ...settings.requireApproval,
          [key]: value,
        },
      });
    },
    [handleSaveSettings, settings.requireApproval]
  );

  const handleClearHistory = useCallback(async () => {
    const res = await fetch('/api/history/clear', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as AppStatePayload;
      setMessages(data.messages);
      setPendingApprovals(data.pendingApprovals);
      setCommandHistory(data.commandHistory);
      setStatusNotice('Conversation and tool history cleared.');
    }
  }, []);

  const handleTestVoice = useCallback(async () => {
    setTestingVoice(true);
    await speakText(
      `Hello. I am Suzume, ready to help you control Windows and run approved commands.`
    );
    setTestingVoice(false);
  }, [speakText]);

  const handleCaptureScreen = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setStatusNotice('Browser screen capture is not available in this context. On Windows 11 the Python agent captures via MSS.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0);
      setScreenshotUrl(canvas.toDataURL('image/png'));
      stream.getTracks().forEach((track) => track.stop());
      setActiveNav('sandbox');
      setStatusNotice('Captured screenshot preview from browser screen share.');
    } catch {
      setStatusNotice('Screen capture cancelled.');
    }
  }, []);

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || mode === 'thinking') return;
    setDraft('');
    void submitCommand(text, 'text');
  };

  const modeLabel = useMemo(() => {
    switch (mode) {
      case 'listening':
        if (settings.activationMode === 'wake_word') {
          return wakeState === 'awake'
            ? "Awake — listening..."
            : `Say "${settings.wakeWord}"`;
        }
        return 'Listening';
      case 'paused':
        return 'Paused';
      case 'thinking':
        return 'Processing command...';
      case 'speaking':
        return 'Speaking response';
      case 'awaiting_approval':
        return 'Waiting for approval';
      case 'error':
        return 'Attention needed';
      default:
        return 'Ready';
    }
  }, [mode, settings.activationMode, settings.wakeWord, wakeState]);

  const latestReply = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i].text;
    }
    return 'Press Listen or enter a command to get started.';
  }, [messages]);

  const navItems: Array<{
    id: ActiveNavSection;
    label: string;
    icon: typeof Mic;
    count?: number;
  }> = [
    { id: 'assistant', label: 'Assistant', icon: Mic },
    { id: 'coding', label: 'Coding Agent', icon: Code2 },
    { id: 'tasks', label: 'Agent Tasks', icon: ListChecks, count: tasks.filter((t) => t.status === 'awaiting_approval').length },
    { id: 'automation', label: 'Automation', icon: Activity },
    { id: 'memory', label: 'Memory', icon: Brain },
    { id: 'permissions', label: 'Permissions', icon: ShieldAlert, count: pendingApprovals.length },
    { id: 'history', label: 'History', icon: History },
    { id: 'sandbox', label: 'System & Sandbox', icon: FolderOpen },
    { id: 'desktop_package', label: 'Desktop Package', icon: Package },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const sectionTitle = navItems.find((n) => n.id === activeNav)?.label ?? 'Assistant';

  return (
    <div className="min-h-screen flex bg-[#F6F7F9] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
        />
      ) : null}

      {/* Left Sidebar (240px desktop) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 bg-white dark:bg-[#0F1522] border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setActiveNav('assistant')}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
          >
            Suzume
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveNav(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count && item.count > 0 ? (
                  <span className="text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                    {item.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="font-medium text-slate-700 dark:text-slate-300">Phase 4 Autonomous Assistant</div>
          <div>
            {systemSnapshot?.runningMode === 'windows-local'
              ? 'Windows local host'
              : 'Web sandbox · Windows 11 package ready'}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Single-Row Top Bar */}
        <header className="h-16 px-4 sm:px-6 bg-white dark:bg-[#0F1522] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">Suzume</span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {sectionTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSaveSettings({ theme: isDark ? 'light' : 'dark' })}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setFloatingMode((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              {floatingMode ? 'Hide float' : 'Float widget'}
            </button>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="max-w-6xl mx-auto">
            {statusNotice ? (
              <div className="mb-5 px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121826] flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200">
                <span>{statusNotice}</span>
                <button
                  type="button"
                  onClick={() => setStatusNotice(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : null}

            {loading ? (
              <div className="py-20 text-center text-sm text-slate-500 dark:text-slate-400">
                Loading Suzume workspace...
              </div>
            ) : activeNav === 'assistant' ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Primary Conversation & Voice Column */}
                <div className="lg:col-span-8 space-y-5">
                  {/* Real-Time Animated Voice Listener Stage */}
                  <VoiceListenerStage
                    mode={mode}
                    wakeState={wakeState}
                    wakePhrase={settings.wakeWord || 'Hey Suzume'}
                    activationMode={settings.activationMode}
                    analyser={analyserNode}
                    transcriptPreview={transcriptPreview}
                    autoSpeak={settings.autoSpeak}
                    micArmed={micArmed}
                    micBlockedHint={micBlockedHint}
                    dark={isDark}
                    onOrbClick={handleOrbClick}
                    onToggleArm={toggleListen}
                    onWakeManually={enterAwake}
                    onPauseResume={togglePause}
                    onStopSpeaking={stopSpeaking}
                    onToggleAutoSpeak={() =>
                      void handleSaveSettings({ autoSpeak: !settings.autoSpeak })
                    }
                    onSwitchMode={(nextMode) => {
                      void handleSaveSettings({ activationMode: nextMode });
                      if (nextMode === 'wake_word') {
                        void startListening({ overrideMode: 'wake_word' });
                      } else if (nextMode === 'continuous') {
                        void startListening({ overrideMode: 'continuous' });
                      } else {
                        stopListening();
                      }
                    }}
                  />

                  {/* Conversation Stream */}
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] flex flex-col overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Conversation
                      </h3>
                      <span className="text-xs text-slate-400 tabular-nums">
                        {messages.length} messages
                      </span>
                    </div>

                    <div className="p-5 space-y-5 max-h-[460px] overflow-y-auto">
                      {messages.map((msg) => (
                        <div key={msg.id} className="space-y-2">
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {msg.role === 'user'
                                ? 'You'
                                : msg.role === 'assistant'
                                  ? 'Suzume'
                                  : 'System'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{formatShortTime(msg.timestamp)}</span>
                            {msg.source === 'voice' ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Voice</span>
                              </>
                            ) : null}
                            {msg.role === 'assistant' ? (
                              <button
                                type="button"
                                onClick={() => void speakText(msg.text)}
                                aria-label="Read response aloud"
                                className="ml-auto p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </button>
                            ) : null}
                          </div>

                          <div
                            className={`text-sm leading-relaxed max-w-[70ch] ${
                              msg.role === 'system'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {msg.text}
                          </div>

                          {msg.actions && msg.actions.length > 0 ? (
                            <div className="space-y-2.5 pt-1">
                              {msg.actions.map((action) => (
                                <div
                                  key={action.id}
                                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3.5 space-y-2"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="font-medium text-slate-900 dark:text-slate-100">
                                      {action.summary}
                                    </span>
                                    <span className={`font-medium ${statusColor(action.status)}`}>
                                      {statusPillText(action.status)}
                                    </span>
                                  </div>
                                  {action.result ? (
                                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-wrap">
                                      {action.result}
                                    </p>
                                  ) : null}
                                  {action.windowsCommand ? (
                                    <pre className="p-2 rounded bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300 overflow-x-auto">
                                      {action.windowsCommand}
                                    </pre>
                                  ) : null}
                                  {action.status === 'awaiting_approval' ? (
                                    <div className="flex items-center gap-2 pt-1">
                                      <button
                                        type="button"
                                        onClick={() => void handleResolveApproval(action.id, 'approve')}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                        Approve
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleResolveApproval(action.id, 'deny')}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                        Deny
                                      </button>
                                    </div>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ))}
                      {mode === 'thinking' ? (
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Suzume is thinking and selecting the right tool...
                        </div>
                      ) : null}
                      <div ref={scrollEndRef} />
                    </div>

                    {/* Text Command Composer */}
                    <form
                      onSubmit={handleFormSubmit}
                      className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="Type a natural command for Suzume..."
                        className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                      />
                      <button
                        type="submit"
                        disabled={!draft.trim() || mode === 'thinking'}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Send className="w-4 h-4" />
                        Send
                      </button>
                    </form>
                  </section>
                </div>

                {/* Right Utility Rail */}
                <div className="lg:col-span-4 space-y-5">
                  {/* Pending Approvals Summary */}
                  {pendingApprovals.length > 0 ? (
                    <section className="rounded-2xl border border-amber-300 dark:border-amber-700/70 bg-white dark:bg-[#121826] p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-300">
                          Needs approval ({pendingApprovals.length})
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveNav('permissions')}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Review all
                        </button>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {pendingApprovals[0].summary}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleResolveApproval(pendingApprovals[0].id, 'approve')
                          }
                          className="flex-1 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleResolveApproval(pendingApprovals[0].id, 'deny')
                          }
                          className="flex-1 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                        >
                          Deny
                        </button>
                      </div>
                    </section>
                  ) : null}

                  {/* Quick Voice Commands */}
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Try saying "{settings.wakeWord || 'Hey Suzume'}, ..."
                    </h3>
                    <div className="space-y-1.5">
                      {QUICK_COMMANDS.map((cmd) => (
                        <button
                          key={cmd}
                          type="button"
                          disabled={mode === 'thinking'}
                          onClick={() => void submitCommand(cmd, 'text')}
                          className="w-full text-left px-3 py-2 rounded-lg text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-[#0B0F17] hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-800 transition-colors disabled:opacity-50"
                        >
                          {cmd}
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Recent Tool Activity */}
                  <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121826] p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Recent activity
                      </h3>
                      <button
                        type="button"
                        onClick={() => setActiveNav('history')}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Full log
                      </button>
                    </div>
                    {commandHistory.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Executed tool calls and queued Windows commands will appear here.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                        {commandHistory.slice(0, 5).map((item) => (
                          <div key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                            <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                              {item.summary}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              <Clock className="w-3 h-3 shrink-0" />
                              <span className="tabular-nums">{formatShortTime(item.createdAt)}</span>
                              <span aria-hidden="true">·</span>
                              <span className={statusColor(item.status)}>
                                {statusPillText(item.status)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </div>
            ) : activeNav === 'coding' ? (
              <CodingAgentView
                onOpenPackage={() => setActiveNav('desktop_package')}
                onNotify={(msg) => setStatusNotice(msg)}
              />
            ) : activeNav === 'tasks' ? (
              <AgentTasksView
                tasks={tasks}
                running={runningTask}
                onRunTask={(goal) => void handleRunAgentTask(goal)}
                onCancelTask={(id) => void handleCancelTask(id)}
                onResolveApproval={(id, decision) => void handleResolveApproval(id, decision)}
              />
            ) : activeNav === 'automation' ? (
              <AutomationView onNotify={(msg) => setStatusNotice(msg)} />
            ) : activeNav === 'memory' ? (
              <MemoryView
                memories={memories}
                onSaveMemory={(payload) => void handleSaveMemory(payload)}
                onDeleteMemory={(id) => void handleDeleteMemory(id)}
              />
            ) : activeNav === 'history' ? (
              <HistoryView
                history={commandHistory}
                onClearHistory={() => void handleClearHistory()}
              />
            ) : activeNav === 'permissions' ? (
              <PermissionsView
                pendingApprovals={pendingApprovals}
                settings={settings}
                onResolveApproval={(id, decision) => void handleResolveApproval(id, decision)}
                onUpdatePolicy={handleUpdatePolicy}
              />
            ) : activeNav === 'sandbox' ? (
              <SandboxView
                snapshot={systemSnapshot}
                processes={processes}
                onRefresh={() => void loadSystemSnapshot()}
                screenshotUrl={screenshotUrl}
                onCaptureScreen={() => void handleCaptureScreen()}
              />
            ) : activeNav === 'desktop_package' ? (
              <DesktopPackageView files={packageFiles} />
            ) : (
              <SettingsView
                settings={settings}
                onSaveSettings={(patch) => void handleSaveSettings(patch)}
                onTestVoice={() => void handleTestVoice()}
                testingVoice={testingVoice}
              />
            )}
          </div>
        </main>
      </div>

      {/* Toggleable Floating Desktop Widget */}
      {floatingMode ? (
        <FloatingAssistant
          mode={mode}
          modeLabel={modeLabel}
          wakeState={wakeState}
          analyser={analyserNode}
          latestReply={latestReply}
          transcriptPreview={transcriptPreview}
          pendingCount={pendingApprovals.length}
          dark={isDark}
          onStartStop={toggleListen}
          onWakeManually={enterAwake}
          onPauseResume={togglePause}
          onStopSpeaking={stopSpeaking}
          onSubmitCommand={(text) => void submitCommand(text, 'text')}
          onExpand={() => {
            setFloatingMode(false);
            setActiveNav('assistant');
          }}
          onOpenApprovals={() => {
            setFloatingMode(false);
            setActiveNav('permissions');
          }}
        />
      ) : null}
    </div>
  );
}
