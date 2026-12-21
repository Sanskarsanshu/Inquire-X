'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AudioLines,
  Captions,
  Lock,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { ParticleAgent, type ParticleAgentState } from '@/components/ui/particle-agent';
import { ApiClientError, ttsApi, type TtsSpeakerOption } from '@/lib/api';
import type { AppLang } from '@/lib/i18n';

type VoiceStage = 'listening' | 'thinking' | 'speaking' | 'muted' | 'error';

function pickSupportedAudioMime(): { mimeType: string; ext: string } {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return { mimeType: 'audio/webm', ext: 'webm' };
  }
  const candidates: { mimeType: string; ext: string }[] = [
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/webm', ext: 'webm' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mimeType: 'audio/mp4', ext: 'm4a' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {
      // ignore unsupported check
    }
  }
  return { mimeType: '', ext: 'webm' };
}

export interface ConversationalVoiceOverlayProps {
  open: boolean;
  onClose: () => void;
  /** UI chrome language only — NEVER overrides automatic speech recognition or AI reply language */
  lang: AppLang;
  onToggleLang?: (next: AppLang) => void;
  speakers: TtsSpeakerOption[];
  selectedSpeaker: string;
  onSelectSpeaker: (speakerId: string) => void;
  attachedFileCount: number;
  /** Sends the user's spoken question into the active chat & returns the AI's reply text + ID + detected language */
  onAskQuestion: (
    spokenText: string,
    detectedLanguage?: 'en' | 'hi' | 'mixed',
  ) => Promise<{ messageId: string; text: string; language?: 'en' | 'hi' | 'mixed' } | null>;
  /** Speaks the AI's reply aloud via Sarvam AI TTS; calls onAudioStart the exact millisecond audio begins playing */
  onSpeakReply: (
    messageId: string,
    text: string,
    langCode: string,
    onAudioStart: () => void,
  ) => Promise<boolean>;
  /** Immediately stops any playing TTS audio */
  onStopSpeaking: () => void;
}

export function ConversationalVoiceOverlay({
  open,
  onClose,
  lang,
  speakers,
  selectedSpeaker,
  onSelectSpeaker,
  attachedFileCount,
  onAskQuestion,
  onSpeakReply,
  onStopSpeaking,
}: ConversationalVoiceOverlayProps) {
  const isHi = lang === 'hi';
  const [stage, setStage] = useState<VoiceStage>('listening');
  const [heardSpeech, setHeardSpeech] = useState(false);
  const [detectedLang, setDetectedLang] = useState<'en' | 'hi' | 'mixed' | null>(null);
  const [lastUserText, setLastUserText] = useState('');
  const [lastAiText, setLastAiText] = useState('');
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [showCaptions, setShowCaptions] = useState(true);
  const [micLevel, setMicLevel] = useState(0);

  const openRef = useRef(open);
  const stageRef = useRef<VoiceStage>(stage);
  const langRef = useRef<AppLang>(lang);
  const turnSeqRef = useRef(0);

  // Audio capture & VAD refs (always cleaned up completely before TTS playback!)
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const sttAbortRef = useRef<AbortController | null>(null);

  const chunksRef = useRef<Blob[]>([]);
  const hasSpokenRef = useRef(false);
  const manualSendRef = useRef(false);
  const discardedRef = useRef(false);
  const mimeRef = useRef<{ mimeType: string; ext: string }>({ mimeType: 'audio/webm', ext: 'webm' });

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const stopVadAndHardware = useCallback(() => {
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) {
      ctx.close().catch(() => undefined);
    }
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    setMicLevel(0);
  }, []);

  const abortEverything = useCallback(() => {
    discardedRef.current = true;
    if (sttAbortRef.current) {
      sttAbortRef.current.abort();
      sttAbortRef.current = null;
    }
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    stopVadAndHardware();
    setHeardSpeech(false);
  }, [stopVadAndHardware]);

  const startListeningRef = useRef<() => void>(() => {});

  const processRecordedAudio = useCallback(
    async (blob: Blob, ext: string, seq: number) => {
      if (!openRef.current || turnSeqRef.current !== seq) return;
      if (!blob || blob.size < 1200) {
        // Empty / near-silent capture -> cleanly resume listening
        if (openRef.current && turnSeqRef.current === seq) {
          startListeningRef.current();
        }
        return;
      }

      setHeardSpeech(false);
      setErrorNote(null);
      setStage('thinking');

      const controller = new AbortController();
      sttAbortRef.current = controller;

      try {
        // Automatic spoken language detection via Sarvam AI Saaras (language_code="unknown")
        const stt = await ttsApi.transcribe(blob, `voice.${ext}`, controller.signal);
        if (sttAbortRef.current === controller) sttAbortRef.current = null;
        if (!openRef.current || turnSeqRef.current !== seq) return;

        const clean = stt.transcript.trim();
        if (!clean) {
          // Ambient noise with no real words -> silently keep listening
          restartTimerRef.current = window.setTimeout(() => {
            if (openRef.current && turnSeqRef.current === seq) {
              startListeningRef.current();
            }
          }, 200);
          return;
        }

        setDetectedLang(stt.language);
        setLastUserText(clean);

        // Pass the audio-detected language (never UI language!) so AI responds in the exact spoken language
        const reply = await onAskQuestion(clean, stt.language);
        if (!openRef.current || turnSeqRef.current !== seq) return;

        if (!reply || !reply.text.trim()) {
          setErrorNote(
            langRef.current === 'hi'
              ? 'कोई उत्तर प्राप्त नहीं हुआ। कृपया फिर से बोलें।'
              : 'No reply received. Tap the mic to ask again.',
          );
          setStage('error');
          return;
        }

        // Route TTS explicitly to the reply's actual language (en-IN for English, hi-IN for Hindi)
        const ttsLang =
          reply.language === 'hi' || reply.language === 'mixed'
            ? 'hi-IN'
            : reply.language === 'en'
              ? 'en-IN'
              : stt.languageCode || 'auto';

        // Stay in "thinking" until audio.onplaying fires so ParticleAgent speaks in exact sync with audio
        const finishedNaturally = await onSpeakReply(
          reply.messageId,
          reply.text,
          ttsLang,
          () => {
            if (!openRef.current || turnSeqRef.current !== seq) return;
            setLastAiText(reply.text);
            setStage('speaking');
          },
        );
        if (!openRef.current || turnSeqRef.current !== seq) return;

        if (finishedNaturally) {
          // Seamless ChatGPT-style conversational loop: automatically listen for the next turn
          restartTimerRef.current = window.setTimeout(() => {
            if (openRef.current && turnSeqRef.current === seq) {
              startListeningRef.current();
            }
          }, 320);
        } else if (stageRef.current === 'speaking' || stageRef.current === 'thinking') {
          setLastAiText(reply.text);
          setStage('muted');
        }
      } catch (err) {
        if (sttAbortRef.current === controller) sttAbortRef.current = null;
        if (!openRef.current || turnSeqRef.current !== seq) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;

        const message =
          err instanceof ApiClientError
            ? err.message
            : langRef.current === 'hi'
              ? 'आवाज़ समझने में त्रुटि हुई। कृपया पुनः प्रयास करें।'
              : 'Could not process your voice right now. Tap to try again.';
        setErrorNote(message);
        setStage('error');
      }
    },
    [onAskQuestion, onSpeakReply],
  );

  const stopRecordingAndTranscribe = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const startListening = useCallback(async () => {
    if (!openRef.current) return;
    abortEverything();
    onStopSpeaking();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorNote(
        langRef.current === 'hi'
          ? 'यह ब्राउज़र माइक्रोफ़ोन रिकॉर्डिंग का समर्थन नहीं करता। कृपया Chrome या Edge का उपयोग करें।'
          : 'Microphone recording is not supported in this browser. Please use Chrome or Edge.',
      );
      setStage('error');
      return;
    }

    const seq = ++turnSeqRef.current;
    discardedRef.current = false;
    hasSpokenRef.current = false;
    manualSendRef.current = false;
    chunksRef.current = [];
    setHeardSpeech(false);
    setErrorNote(null);
    setMicLevel(0.16);
    setStage('listening');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch (err) {
      if (!openRef.current || turnSeqRef.current !== seq) return;
      const isDenied =
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      setErrorNote(
        isDenied
          ? langRef.current === 'hi'
            ? 'माइक्रोफ़ोन अनुमति अस्वीकृत। कृपया ब्राउज़र में माइक की अनुमति दें।'
            : 'Microphone permission was denied. Please allow mic access in your browser.'
          : langRef.current === 'hi'
            ? 'माइक्रोफ़ोन शुरू नहीं हो सका। कृपया जाँच करें कि माइक जुड़ा है।'
            : 'Unable to access microphone. Please check your audio device and try again.',
      );
      setStage('error');
      return;
    }

    // If modal was closed or interrupted while waiting for mic permission, release tracks immediately
    if (!openRef.current || turnSeqRef.current !== seq) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    streamRef.current = stream;

    const chosen = pickSupportedAudioMime();
    mimeRef.current = chosen;

    let recorder: MediaRecorder;
    try {
      recorder = chosen.mimeType
        ? new MediaRecorder(stream, { mimeType: chosen.mimeType })
        : new MediaRecorder(stream);
    } catch {
      recorder = new MediaRecorder(stream);
    }

    recorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    recorder.onerror = () => {
      stopVadAndHardware();
      recorderRef.current = null;
      if (!openRef.current || turnSeqRef.current !== seq || discardedRef.current) return;
      setErrorNote(
        langRef.current === 'hi'
          ? 'ऑडियो रिकॉर्डिंग में समस्या आई। कृपया पुनः प्रयास करें।'
          : 'Audio recording error. Tap to try again.',
      );
      setStage('error');
    };

    recorder.onstop = () => {
      // ALWAYS release mic tracks + VAD AudioContext BEFORE calling STT / TTS
      // so Windows WASAPI never locks or glitches during TTS playback!
      stopVadAndHardware();
      recorderRef.current = null;

      if (!openRef.current || turnSeqRef.current !== seq || discardedRef.current) {
        chunksRef.current = [];
        return;
      }

      const shouldProcess = hasSpokenRef.current || manualSendRef.current;
      const recordedChunks = chunksRef.current.slice();
      chunksRef.current = [];

      if (!shouldProcess || recordedChunks.length === 0) {
        // No speech detected before cycle reset -> cleanly reopen a fresh buffer
        restartTimerRef.current = window.setTimeout(() => {
          if (openRef.current && turnSeqRef.current === seq && stageRef.current === 'listening') {
            void startListeningRef.current();
          }
        }, 120);
        return;
      }

      const blobType = chosen.mimeType || recorder.mimeType || 'audio/webm';
      const blob = new Blob(recordedChunks, { type: blobType });
      void processRecordedAudio(blob, chosen.ext, seq);
    };

    // Start lightweight RMS Voice Activity Detection (VAD) on the SAME stream
    try {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtxCtor();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.25;
      source.connect(analyser);

      const samples = new Float32Array(analyser.fftSize);
      const startedAt = performance.now();
      let noiseFloor = 0.008;
      let calibrationTicks = 0;
      let speechStreak = 0;
      let lastSpeechAt = 0;
      let stopping = false;

      vadTimerRef.current = window.setInterval(() => {
        if (!openRef.current || turnSeqRef.current !== seq || stopping) return;

        analyser.getFloatTimeDomainData(samples);
        let sumSq = 0;
        for (let i = 0; i < samples.length; i++) {
          const s = samples[i];
          sumSq += s * s;
        }
        const rms = Math.sqrt(sumSq / samples.length);
        const now = performance.now();
        const elapsed = now - startedAt;

        // Smooth visual energy level for ParticleAgent's ear rings
        const visualLevel = Math.min(0.95, Math.max(0.14, rms * 9.5));
        setMicLevel(visualLevel);

        // Adaptive room noise calibration during first ~300ms before speech starts
        if (!hasSpokenRef.current && calibrationTicks < 6) {
          calibrationTicks += 1;
          noiseFloor = Math.min(0.035, Math.max(0.005, noiseFloor * 0.65 + rms * 0.35));
        }

        const speechThreshold = Math.max(0.02, noiseFloor * 2.4);
        const silenceThreshold = Math.max(0.014, noiseFloor * 1.65);

        if (rms >= speechThreshold) {
          speechStreak += 1;
          lastSpeechAt = now;
          if (!hasSpokenRef.current && speechStreak >= 2) {
            hasSpokenRef.current = true;
            setHeardSpeech(true);
          }
        } else {
          speechStreak = 0;
          if (hasSpokenRef.current && rms >= silenceThreshold) {
            lastSpeechAt = now;
          }
        }

        // Auto-stop ~1.15s after the user finishes speaking
        if (
          hasSpokenRef.current &&
          elapsed >= 700 &&
          lastSpeechAt > 0 &&
          now - lastSpeechAt >= 1150
        ) {
          stopping = true;
          stopRecordingAndTranscribe();
          return;
        }

        // Safety cap at 25s (safely under Sarvam's 30s REST limit)
        if (elapsed >= 25_000) {
          stopping = true;
          stopRecordingAndTranscribe();
        }
      }, 50);
    } catch {
      // Even if AudioContext fails for any reason, MediaRecorder still records cleanly;
      // user can tap the Ask button to send manually.
      setHeardSpeech(true);
    }

    try {
      recorder.start(250);
    } catch {
      stopVadAndHardware();
      recorderRef.current = null;
      setStage('muted');
    }
  }, [
    abortEverything,
    onStopSpeaking,
    processRecordedAudio,
    stopRecordingAndTranscribe,
    stopVadAndHardware,
  ]);

  useEffect(() => {
    startListeningRef.current = () => {
      void startListening();
    };
  }, [startListening]);

  // Start listening when modal opens; tear down everything cleanly on close
  useEffect(() => {
    if (open) {
      setLastUserText('');
      setLastAiText('');
      setDetectedLang(null);
      setHeardSpeech(false);
      setErrorNote(null);
      const t = window.setTimeout(() => {
        if (openRef.current) startListeningRef.current();
      }, 150);
      return () => {
        window.clearTimeout(t);
        turnSeqRef.current += 1;
        abortEverything();
        onStopSpeaking();
      };
    } else {
      turnSeqRef.current += 1;
      abortEverything();
      onStopSpeaking();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Close cleanly on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        turnSeqRef.current += 1;
        abortEverything();
        onStopSpeaking();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [abortEverything, onClose, onStopSpeaking, open]);

  const handleClose = () => {
    turnSeqRef.current += 1;
    abortEverything();
    onStopSpeaking();
    onClose();
  };

  const handleToggleMuteOrInterrupt = () => {
    if (stage === 'speaking' || stage === 'thinking') {
      // Barge-in: interrupt AI immediately and listen to the user
      turnSeqRef.current += 1;
      abortEverything();
      onStopSpeaking();
      void startListening();
      return;
    }
    if (stage === 'listening') {
      turnSeqRef.current += 1;
      abortEverything();
      setStage('muted');
      return;
    }
    void startListening();
  };

  const handleSendNow = () => {
    if (stage !== 'listening') return;
    manualSendRef.current = true;
    stopRecordingAndTranscribe();
  };

  const detectedBadgeLabel =
    detectedLang === 'hi'
      ? 'Auto · हिन्दी'
      : detectedLang === 'mixed'
        ? 'Auto · Hinglish'
        : detectedLang === 'en'
          ? 'Auto · English'
          : 'Auto · EN / हिन्दी';

  const statusHeading =
    stage === 'listening'
      ? heardSpeech
        ? isHi
          ? 'आपकी आवाज़ सुन रहा हूँ…'
          : 'Hearing you…'
        : isHi
          ? 'सुन रहा हूँ… इंग्लिश या हिंदी में बोलें'
          : 'Listening… Speak in English or Hindi'
      : stage === 'thinking'
        ? isHi
          ? 'समझ रहा हूँ और उत्तर तैयार कर रहा हूँ…'
          : 'Thinking…'
        : stage === 'speaking'
          ? isHi
            ? 'बोल रहा हूँ… रोकने के लिए टैप करें'
            : 'Speaking… Tap to interrupt'
          : stage === 'muted'
            ? isHi
              ? 'माइक बंद है · बोलने के लिए टैप करें'
              : 'Mic paused · Tap to speak'
            : isHi
              ? 'पुनः प्रयास करने के लिए टैप करें'
              : 'Tap to try again';

  // Map live voice conversation stage directly to ParticleAgent's WebGL shader state
  const agentState: ParticleAgentState =
    stage === 'listening'
      ? 'voice'
      : stage === 'thinking'
        ? 'thinking'
        : stage === 'speaking'
          ? 'speaking'
          : stage === 'error'
            ? 'error'
            : 'asleep';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={isHi ? 'वॉइस बातचीत मोड' : 'Conversational Voice Mode'}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="fixed inset-0 z-[95] flex flex-col overflow-hidden bg-black text-white"
        >
          {/* FULL-BLEED WEBGL PARTICLE AGENT FIGURE */}
          <ParticleAgent
            state={agentState}
            level={stage === 'listening' ? micLevel : undefined}
            followCursor={stage === 'muted'}
            className="absolute inset-0 h-full w-full"
          />

          {/* Subtle top & bottom gradient vignettes so controls and captions stay crisp */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/80 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/95 via-black/65 to-transparent"
          />

          {/* TOP BAR */}
          <header className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-6">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
                <AudioLines size={14} className="text-white/90" />
                <span>{isHi ? 'Inquire-X वॉइस' : 'Inquire-X Voice'}</span>
              </span>
              {attachedFileCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md">
                  <Lock size={11} />
                  <span>
                    {attachedFileCount}{' '}
                    {isHi
                      ? 'निजी फ़ाइल सक्रिय'
                      : attachedFileCount === 1
                        ? 'private file'
                        : 'private files'}
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {/* Automatic Spoken Language Detection Indicator (zero manual switching!) */}
              <span
                title={
                  isHi
                    ? 'अंग्रेज़ी और हिंदी स्वचालित पहचान सक्रिय है'
                    : 'Automatic English & Hindi speech detection is active'
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 text-xs font-medium text-emerald-200 backdrop-blur-md"
              >
                <Sparkles size={12} className="shrink-0 text-emerald-300" />
                <span>{detectedBadgeLabel}</span>
              </span>

              {/* Quick Voice Changer right inside Voice Mode */}
              {speakers.length > 0 && (
                <label className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-2.5 py-1 text-xs text-white backdrop-blur-md">
                  <Volume2 size={13} className="shrink-0 text-white/70" />
                  <select
                    aria-label={isHi ? 'आवाज़ बदलें' : 'Change voice'}
                    value={selectedSpeaker}
                    onChange={(e) => onSelectSpeaker(e.target.value)}
                    className="max-w-[140px] bg-transparent text-xs font-medium text-white outline-none"
                  >
                    {speakers.map((s) => (
                      <option key={s.id} value={s.id} className="bg-neutral-950 text-white">
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <button
                type="button"
                onClick={() => setShowCaptions((v) => !v)}
                aria-pressed={showCaptions}
                title={isHi ? 'कैप्शन दिखाएँ / छिपाएँ' : 'Toggle live captions'}
                className={`inline-flex size-8 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${
                  showCaptions
                    ? 'border-white/35 bg-white/20 text-white'
                    : 'border-white/15 bg-white/[0.07] text-white/65 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Captions size={15} />
              </button>

              <button
                type="button"
                onClick={handleClose}
                aria-label={isHi ? 'वॉइस मोड बंद करें' : 'Close voice mode'}
                className="inline-flex size-8 items-center justify-center rounded-full border border-white/15 bg-white/[0.07] text-white/80 backdrop-blur-md transition-colors hover:bg-white/20 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
          </header>

          {/* INTERACTIVE TAP-TO-INTERRUPT CENTER OVERLAY (LEAVES PARTICLE FIGURE COMPLETELY UNOBSTRUCTED) */}
          <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-end gap-3 px-4 pb-4 sm:px-6">
            <button
              type="button"
              onClick={handleToggleMuteOrInterrupt}
              aria-label={statusHeading}
              className="absolute inset-0 cursor-pointer bg-transparent focus:outline-none"
            />

            {/* LIVE CAPTIONS / CONVERSATION TRANSCRIPT */}
            {showCaptions && (lastUserText || lastAiText) && (
              <div className="relative z-10 max-h-[24vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/12 bg-black/65 px-4 py-3 text-left shadow-xl backdrop-blur-xl">
                {lastUserText && (
                  <p className="text-xs text-white/65">
                    <span className="mr-1.5 font-semibold uppercase">
                      {isHi ? 'आप:' : 'You:'}
                    </span>
                    {lastUserText}
                  </p>
                )}

                {lastAiText && stage !== 'listening' && (
                  <p className="mt-1.5 whitespace-pre-wrap text-[13.5px] leading-relaxed text-white/95">
                    {lastAiText}
                  </p>
                )}
              </div>
            )}

            <div className="relative z-10 text-center">
              <p className="text-sm font-medium tracking-wide text-white/85 sm:text-[15px]">
                {statusHeading}
              </p>
              {errorNote && (
                <p role="alert" className="mt-1.5 text-xs font-medium text-rose-400">
                  {errorNote}
                </p>
              )}
            </div>
          </main>

          {/* BOTTOM ACTION DOCK (CHATGPT STYLE OVER BLACK STAGE) */}
          <footer className="relative z-10 flex items-center justify-center gap-4 px-6 pb-7 pt-1">
            <button
              type="button"
              onClick={handleToggleMuteOrInterrupt}
              aria-label={
                stage === 'listening'
                  ? isHi
                    ? 'माइक रोकें'
                    : 'Pause microphone'
                  : isHi
                    ? 'बोलना शुरू करें'
                    : 'Start speaking'
              }
              className={`grid size-14 place-items-center rounded-full border shadow-lg backdrop-blur-md transition-all hover:scale-105 active:scale-95 ${
                stage === 'listening'
                  ? 'border-white/20 bg-white/12 text-white hover:bg-white/20'
                  : 'border-white bg-white text-black'
              }`}
            >
              {stage === 'listening' ? <Mic size={22} /> : <MicOff size={22} />}
            </button>

            {stage === 'listening' && heardSpeech && (
              <button
                type="button"
                onClick={handleSendNow}
                aria-label={isHi ? 'अभी भेजें' : 'Send question now'}
                className="inline-flex h-14 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-black shadow-lg transition-all hover:scale-105 active:scale-95"
              >
                <Send size={17} />
                <span>{isHi ? 'पूछें' : 'Ask'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleClose}
              aria-label={isHi ? 'वॉइस बातचीत समाप्त करें' : 'End voice conversation'}
              className="grid size-14 place-items-center rounded-full bg-rose-600 text-white shadow-lg transition-all hover:scale-105 hover:bg-rose-500 active:scale-95"
            >
              <X size={24} />
            </button>
          </footer>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
