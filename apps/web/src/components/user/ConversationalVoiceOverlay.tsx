'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AudioLines,
  Captions,
  Languages,
  Lock,
  Mic,
  MicOff,
  Send,
  Volume2,
  X,
} from 'lucide-react';
import { ParticleAgent, type ParticleAgentState } from '@/components/ui/particle-agent';
import type { TtsSpeakerOption } from '@/lib/api';
import type { AppLang } from '@/lib/i18n';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

type VoiceStage = 'listening' | 'thinking' | 'speaking' | 'muted' | 'error';

export interface ConversationalVoiceOverlayProps {
  open: boolean;
  onClose: () => void;
  lang: AppLang;
  onToggleLang: (next: AppLang) => void;
  speakers: TtsSpeakerOption[];
  selectedSpeaker: string;
  onSelectSpeaker: (speakerId: string) => void;
  attachedFileCount: number;
  /** Sends the user's spoken question into the active chat & returns the AI's reply text + ID */
  onAskQuestion: (spokenText: string) => Promise<{ messageId: string; text: string } | null>;
  /** Speaks the AI's reply aloud via Sarvam AI TTS; resolves true when finished naturally */
  onSpeakReply: (messageId: string, text: string, langCode: string) => Promise<boolean>;
  /** Immediately stops any playing TTS audio */
  onStopSpeaking: () => void;
}

export function ConversationalVoiceOverlay({
  open,
  onClose,
  lang,
  onToggleLang,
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
  const [liveTranscript, setLiveTranscript] = useState('');
  const [lastUserText, setLastUserText] = useState('');
  const [lastAiText, setLastAiText] = useState('');
  const [errorNote, setErrorNote] = useState<string | null>(null);
  const [showCaptions, setShowCaptions] = useState(true);
  const [micLevel, setMicLevel] = useState(0);

  const openRef = useRef(open);
  const stageRef = useRef<VoiceStage>(stage);
  const langRef = useRef<AppLang>(lang);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const transcriptAccRef = useRef('');
  const submittedForTurnRef = useRef(false);
  const turnSeqRef = useRef(0);
  const restartTimerRef = useRef<number | null>(null);

  // Web Audio analyser refs for smooth mic amplitude animation
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const startAudioMeter = useCallback(async () => {
    stopAudioMeter();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!openRef.current || stageRef.current !== 'listening') {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      mediaStreamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!openRef.current || stageRef.current !== 'listening') {
          setMicLevel(0);
          return;
        }
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        setMicLevel(Math.min(1, rms * 5.2));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Visual meter is optional; speech recognition still functions independently
    }
  }, [stopAudioMeter]);

  const stopRecognition = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const rec = recognitionRef.current;
    if (rec) {
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    stopAudioMeter();
  }, [stopAudioMeter]);

  const startListeningRef = useRef<() => void>(() => {});

  const handleUtterance = useCallback(
    async (spoken: string, seq: number) => {
      const clean = spoken.trim();
      if (!clean || !openRef.current || turnSeqRef.current !== seq) return;

      stopRecognition();
      setLiveTranscript('');
      setLastUserText(clean);
      setErrorNote(null);
      setStage('thinking');

      try {
        const reply = await onAskQuestion(clean);
        if (!openRef.current || turnSeqRef.current !== seq) return;

        if (!reply || !reply.text.trim()) {
          setErrorNote(
            langRef.current === 'hi'
              ? 'कोई उत्तर प्राप्त नहीं हुआ। कृपया फिर से पूछें।'
              : 'No reply received. Tap the mic to ask again.',
          );
          setStage('error');
          return;
        }

        setLastAiText(reply.text);
        setStage('speaking');

        const speakLang = langRef.current === 'hi' ? 'hi-IN' : 'en-IN';
        const finishedNaturally = await onSpeakReply(reply.messageId, reply.text, speakLang);
        if (!openRef.current || turnSeqRef.current !== seq) return;

        if (finishedNaturally) {
          // Seamless ChatGPT-style conversational turn loop: listen again after speaking!
          restartTimerRef.current = window.setTimeout(() => {
            if (openRef.current && turnSeqRef.current === seq) {
              startListeningRef.current();
            }
          }, 350);
        } else if (stageRef.current === 'speaking') {
          setStage('muted');
        }
      } catch {
        if (!openRef.current || turnSeqRef.current !== seq) return;
        setErrorNote(
          langRef.current === 'hi'
            ? 'उत्तर प्राप्त करने में त्रुटि हुई। कृपया पुनः प्रयास करें।'
            : 'Something went wrong while answering. Tap the orb to try again.',
        );
        setStage('error');
      }
    },
    [onAskQuestion, onSpeakReply, stopRecognition],
  );

  const startListening = useCallback(() => {
    if (!openRef.current) return;
    stopRecognition();
    onStopSpeaking();

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorNote(
        langRef.current === 'hi'
          ? 'यह ब्राउज़र वॉइस इनपुट का समर्थन नहीं करता। कृपया Chrome या Edge का उपयोग करें।'
          : 'Live voice recognition is not supported in this browser. Please use Chrome or Edge.',
      );
      setStage('error');
      return;
    }

    const seq = ++turnSeqRef.current;
    transcriptAccRef.current = '';
    submittedForTurnRef.current = false;
    setLiveTranscript('');
    setErrorNote(null);
    setStage('listening');

    const rec = new Ctor();
    rec.lang = langRef.current === 'hi' ? 'hi-IN' : 'en-IN';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      if (!openRef.current || turnSeqRef.current !== seq) return;
      void startAudioMeter();
    };

    rec.onresult = (event) => {
      if (!openRef.current || turnSeqRef.current !== seq) return;
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res[0]?.transcript ?? '';
        if (res.isFinal) finalChunk += piece;
        else interimChunk += piece;
      }
      if (finalChunk) {
        transcriptAccRef.current = [transcriptAccRef.current, finalChunk.trim()]
          .filter(Boolean)
          .join(' ');
      }
      const combined = [transcriptAccRef.current, interimChunk.trim()].filter(Boolean).join(' ');
      setLiveTranscript(combined);
    };

    rec.onerror = (event) => {
      if (!openRef.current || turnSeqRef.current !== seq) return;
      if (event.error === 'aborted') return;
      if (event.error === 'no-speech') {
        // Quiet pause -> gently re-listen if still in listening stage
        return;
      }
      stopAudioMeter();
      const msg =
        event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? langRef.current === 'hi'
            ? 'माइक्रोफ़ोन अनुमति अस्वीकृत। कृपया ब्राउज़र में माइक की अनुमति दें।'
            : 'Microphone permission was denied. Please allow mic access in your browser.'
          : langRef.current === 'hi'
            ? 'माइक्रोफ़ोन से आवाज़ नहीं मिल सकी। कृपया फिर कोशिश करें।'
            : `Voice recognition error (${event.error}). Tap to try again.`;
      setErrorNote(msg);
      setStage('error');
    };

    rec.onend = () => {
      stopAudioMeter();
      recognitionRef.current = null;
      if (!openRef.current || turnSeqRef.current !== seq) return;
      if (submittedForTurnRef.current) return;

      const spoken = transcriptAccRef.current.trim();
      if (spoken) {
        submittedForTurnRef.current = true;
        void handleUtterance(spoken, seq);
      } else if (stageRef.current === 'listening') {
        // User stayed silent -> keep listening smoothly without crashing out
        restartTimerRef.current = window.setTimeout(() => {
          if (openRef.current && stageRef.current === 'listening' && turnSeqRef.current === seq) {
            startListeningRef.current();
          }
        }, 250);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setStage('muted');
    }
  }, [handleUtterance, onStopSpeaking, startAudioMeter, stopAudioMeter, stopRecognition]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  // Kick off listening when modal opens; clean up everything when closed
  useEffect(() => {
    if (open) {
      setLastUserText('');
      setLastAiText('');
      setLiveTranscript('');
      setErrorNote(null);
      const t = window.setTimeout(() => {
        if (openRef.current) startListeningRef.current();
      }, 150);
      return () => {
        window.clearTimeout(t);
        turnSeqRef.current += 1;
        stopRecognition();
        onStopSpeaking();
      };
    } else {
      turnSeqRef.current += 1;
      stopRecognition();
      onStopSpeaking();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Close cleanly on Escape key
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        turnSeqRef.current += 1;
        stopRecognition();
        onStopSpeaking();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, onStopSpeaking, stopRecognition]);

  const handleClose = () => {
    turnSeqRef.current += 1;
    stopRecognition();
    onStopSpeaking();
    onClose();
  };

  const handleToggleMuteOrInterrupt = () => {
    if (stage === 'speaking' || stage === 'thinking') {
      // Barge-in: interrupt AI immediately and listen to the user!
      turnSeqRef.current += 1;
      onStopSpeaking();
      startListening();
      return;
    }
    if (stage === 'listening') {
      turnSeqRef.current += 1;
      stopRecognition();
      setLiveTranscript('');
      setStage('muted');
      return;
    }
    // From muted or error -> resume listening
    startListening();
  };

  const handleSendNow = () => {
    const text = (liveTranscript || transcriptAccRef.current).trim();
    if (!text) return;
    submittedForTurnRef.current = true;
    const seq = turnSeqRef.current;
    void handleUtterance(text, seq);
  };

  const handleLanguageSwitch = () => {
    const next: AppLang = lang === 'en' ? 'hi' : 'en';
    onToggleLang(next);
    langRef.current = next;
    if (stage === 'listening') {
      // Restart recognizer immediately in the new language (hi-IN <-> en-IN)
      startListening();
    }
  };

  const statusHeading =
    stage === 'listening'
      ? isHi
        ? 'सुन रहा हूँ… अपना सवाल बोलें'
        : 'Listening… Ask your question'
      : stage === 'thinking'
        ? isHi
          ? 'उत्तर तैयार हो रहा है…'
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
            level={stage === 'listening' ? Math.max(0.08, micLevel) : undefined}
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
                onClick={handleLanguageSwitch}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-3 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-white/15"
              >
                <Languages size={13} />
                <span>{lang === 'en' ? 'हिन्दी' : 'English'}</span>
              </button>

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
            {showCaptions && (liveTranscript || lastUserText || lastAiText) && (
              <div className="relative z-10 max-h-[24vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/12 bg-black/65 px-4 py-3 text-left shadow-xl backdrop-blur-xl">
                {liveTranscript && stage === 'listening' && (
                  <p className="text-[14.5px] leading-relaxed text-white">
                    <span className="mr-1.5 text-xs font-semibold uppercase tracking-wide text-white/60">
                      {isHi ? 'आप:' : 'You:'}
                    </span>
                    {liveTranscript}
                  </p>
                )}

                {(!liveTranscript || stage !== 'listening') && lastUserText && (
                  <p className="text-xs text-white/55">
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

            {stage === 'listening' && liveTranscript.trim().length > 0 && (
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
