'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError, ttsApi } from '@/lib/api';

interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  error: string;
  message?: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((this: BrowserSpeechRecognition, ev: Event) => unknown) | null;
  onresult:
    | ((this: BrowserSpeechRecognition, ev: BrowserSpeechRecognitionEvent) => unknown)
    | null;
  onerror:
    | ((this: BrowserSpeechRecognition, ev: BrowserSpeechRecognitionErrorEvent) => unknown)
    | null;
  onend: ((this: BrowserSpeechRecognition, ev: Event) => unknown) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function pickAudioMime(): { mimeType: string; ext: string } {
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
      // ignore
    }
  }
  return { mimeType: '', ext: 'webm' };
}

export interface UseVoiceInputOptions {
  /** UI language for status/error messages only; speech language is auto-detected when useAutoStt is enabled */
  language: 'en' | 'hi';
  /** When true (authenticated), uses Sarvam AI STT with language_code="unknown" for automatic EN/HI detection */
  useAutoStt?: boolean;
  onTranscriptChange: (text: string) => void;
  onFinalTranscript?: (text: string, detectedLanguage?: 'en' | 'hi' | 'mixed') => void;
  onError?: (message: string) => void;
}

export function useVoiceInput({
  language,
  useAutoStt = false,
  onTranscriptChange,
  onFinalTranscript,
  onError,
}: UseVoiceInputOptions) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');

  // Fallback browser SpeechRecognition refs (unauthenticated preview only)
  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const finalBufferRef = useRef('');
  const interimBufferRef = useRef('');
  const cancelledRef = useRef(false);

  // MediaRecorder + VAD refs (authenticated Sarvam auto-detect STT)
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const hasSpokenRef = useRef(false);

  const onTranscriptChangeRef = useRef(onTranscriptChange);
  const onFinalTranscriptRef = useRef(onFinalTranscript);
  const onErrorRef = useRef(onError);
  const langRef = useRef(language);
  const useAutoSttRef = useRef(useAutoStt);

  useEffect(() => {
    onTranscriptChangeRef.current = onTranscriptChange;
    onFinalTranscriptRef.current = onFinalTranscript;
    onErrorRef.current = onError;
    langRef.current = language;
    useAutoSttRef.current = useAutoStt;
  }, [language, onError, onFinalTranscript, onTranscriptChange, useAutoStt]);

  const cleanupMedia = useCallback(() => {
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) {
      ctx.close().catch(() => undefined);
    }
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
    }
  }, []);

  useEffect(() => {
    const canRecord =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';
    setSupported(canRecord || Boolean(getSpeechRecognitionCtor()));
    return () => {
      cancelledRef.current = true;
      try {
        recRef.current?.abort();
      } catch {
        // ignore
      }
      recRef.current = null;
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        try {
          mediaRecRef.current.stop();
        } catch {
          // ignore
        }
      }
      mediaRecRef.current = null;
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const startAutoStt = useCallback(async () => {
    cancelledRef.current = false;
    hasSpokenRef.current = false;
    chunksRef.current = [];
    setInterimText(langRef.current === 'hi' ? 'सुन रहा हूँ (EN / हिन्दी)…' : 'Listening (Auto EN / हिन्दी)…');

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
      setListening(false);
      setInterimText('');
      const isDenied =
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      onErrorRef.current?.(
        isDenied
          ? langRef.current === 'hi'
            ? 'माइक्रोफ़ोन की अनुमति अस्वीकृत कर दी गई। कृपया ब्राउज़र सेटिंग्स में माइक्रोफ़ोन की अनुमति दें।'
            : 'Microphone permission denied. Please allow microphone access in your browser.'
          : langRef.current === 'hi'
            ? 'माइक्रोफ़ोन शुरू नहीं हो सका।'
            : 'Unable to start microphone right now.',
      );
      return;
    }

    if (cancelledRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    streamRef.current = stream;
    const chosen = pickAudioMime();
    let rec: MediaRecorder;
    try {
      rec = chosen.mimeType
        ? new MediaRecorder(stream, { mimeType: chosen.mimeType })
        : new MediaRecorder(stream);
    } catch {
      rec = new MediaRecorder(stream);
    }

    mediaRecRef.current = rec;
    setListening(true);

    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
    };

    rec.onstop = async () => {
      cleanupMedia();
      mediaRecRef.current = null;
      setListening(false);

      if (cancelledRef.current) {
        chunksRef.current = [];
        setInterimText('');
        return;
      }

      const chunks = chunksRef.current.slice();
      chunksRef.current = [];
      const blob = new Blob(chunks, { type: chosen.mimeType || rec.mimeType || 'audio/webm' });

      if (blob.size < 1200) {
        setInterimText('');
        return;
      }

      setInterimText(langRef.current === 'hi' ? 'लिख रहा हूँ…' : 'Transcribing…');
      try {
        const result = await ttsApi.transcribe(blob, `dictation.${chosen.ext}`);
        setInterimText('');
        const clean = result.transcript.trim();
        if (clean) {
          onTranscriptChangeRef.current(clean);
          onFinalTranscriptRef.current?.(clean, result.language);
        } else {
          onErrorRef.current?.(
            langRef.current === 'hi'
              ? 'कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें।'
              : 'No speech detected. Tap the microphone and try speaking again.',
          );
        }
      } catch (err) {
        setInterimText('');
        onErrorRef.current?.(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to transcribe speech right now.',
        );
      }
    };

    // Lightweight VAD so dictation auto-stops cleanly after ~1.35s of silence
    try {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtxCtor();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const startedAt = performance.now();
      let noiseFloor = 0.008;
      let calTicks = 0;
      let lastSpeechAt = 0;
      let streak = 0;

      vadTimerRef.current = window.setInterval(() => {
        if (cancelledRef.current || rec.state === 'inactive') return;
        analyser.getFloatTimeDomainData(samples);
        let sumSq = 0;
        for (let i = 0; i < samples.length; i++) sumSq += samples[i] * samples[i];
        const rms = Math.sqrt(sumSq / samples.length);
        const now = performance.now();

        if (!hasSpokenRef.current && calTicks < 6) {
          calTicks += 1;
          noiseFloor = Math.min(0.035, Math.max(0.005, noiseFloor * 0.65 + rms * 0.35));
        }

        if (rms >= Math.max(0.02, noiseFloor * 2.4)) {
          streak += 1;
          lastSpeechAt = now;
          if (streak >= 2) hasSpokenRef.current = true;
        } else {
          streak = 0;
          if (hasSpokenRef.current && rms >= Math.max(0.014, noiseFloor * 1.65)) {
            lastSpeechAt = now;
          }
        }

        if (
          (hasSpokenRef.current && now - startedAt >= 800 && now - lastSpeechAt >= 1350) ||
          now - startedAt >= 25_000
        ) {
          try {
            rec.stop();
          } catch {
            // ignore
          }
        }
      }, 60);
    } catch {
      // User can still tap mic to stop manually
    }

    try {
      rec.start(250);
    } catch {
      cleanupMedia();
      mediaRecRef.current = null;
      setListening(false);
      setInterimText('');
    }
  }, [cleanupMedia]);

  const startListening = useCallback(() => {
    const canRecord =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';

    // Prefer Sarvam AI auto-detect STT whenever authenticated
    if (useAutoSttRef.current && canRecord) {
      void startAutoStt();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      onErrorRef.current?.(
        langRef.current === 'hi'
          ? 'इस ब्राउज़र में वॉइस इनपुट समर्थित नहीं है। कृपया Chrome या Edge का उपयोग करें।'
          : 'Voice input is not supported in this browser. Please use Chrome or Edge.',
      );
      return;
    }

    if (recRef.current) {
      try {
        recRef.current.abort();
      } catch {
        // ignore
      }
      recRef.current = null;
    }

    cancelledRef.current = false;
    finalBufferRef.current = '';
    interimBufferRef.current = '';
    setInterimText('');

    const rec = new Ctor();
    rec.lang = langRef.current === 'hi' ? 'hi-IN' : 'en-IN';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => setListening(true);

    rec.onresult = (ev) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const txt = res[0]?.transcript ?? '';
        if (res.isFinal) finalChunk += txt;
        else interimChunk += txt;
      }
      if (finalChunk) {
        finalBufferRef.current = `${finalBufferRef.current} ${finalChunk}`.trim();
      }
      interimBufferRef.current = interimChunk.trim();
      const combined = `${finalBufferRef.current} ${interimBufferRef.current}`.trim();
      setInterimText(combined);
      if (combined) onTranscriptChangeRef.current(combined);
    };

    rec.onerror = (ev) => {
      setListening(false);
      if (cancelledRef.current || ev.error === 'aborted') return;
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        onErrorRef.current?.(
          langRef.current === 'hi'
            ? 'माइक्रोफ़ोन की अनुमति अस्वीकृत कर दी गई। कृपया ब्राउज़र सेटिंग्स में माइक्रोफ़ोन की अनुमति दें।'
            : 'Microphone permission denied. Please allow microphone access in your browser.',
        );
      } else if (ev.error === 'no-speech') {
        onErrorRef.current?.(
          langRef.current === 'hi'
            ? 'कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें।'
            : 'No speech detected. Tap the microphone and try speaking again.',
        );
      } else {
        onErrorRef.current?.(`Voice recognition error (${ev.error}).`);
      }
    };

    rec.onend = () => {
      setListening(false);
      recRef.current = null;
      if (cancelledRef.current) {
        setInterimText('');
        return;
      }
      const spoken = `${finalBufferRef.current} ${interimBufferRef.current}`.trim();
      setInterimText('');
      if (spoken) {
        onTranscriptChangeRef.current(spoken);
        onFinalTranscriptRef.current?.(spoken);
      }
    };

    recRef.current = rec;
    try {
      rec.start();
    } catch {
      setListening(false);
      recRef.current = null;
      onErrorRef.current?.('Unable to start microphone right now.');
    }
  }, [startAutoStt]);

  const stopListening = useCallback(() => {
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      try {
        mediaRecRef.current.stop();
      } catch {
        setListening(false);
      }
      return;
    }
    try {
      recRef.current?.stop();
    } catch {
      setListening(false);
    }
  }, []);

  const cancelListening = useCallback(() => {
    cancelledRef.current = true;
    finalBufferRef.current = '';
    interimBufferRef.current = '';
    setInterimText('');
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      try {
        mediaRecRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecRef.current = null;
    cleanupMedia();
    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }
    recRef.current = null;
    setListening(false);
  }, [cleanupMedia]);

  return {
    supported,
    listening,
    interimText,
    startListening,
    stopListening,
    cancelListening,
  };
}

export function useSpeechReadAloud() {
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  }, []);

  const toggleSpeak = useCallback(
    (id: string, text: string, lang: 'en' | 'hi') => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      if (speakingId === id) {
        window.speechSynthesis.cancel();
        setSpeakingId(null);
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
      utter.rate = 1.0;
      utter.onend = () => setSpeakingId(null);
      utter.onerror = () => setSpeakingId(null);
      setSpeakingId(id);
      window.speechSynthesis.speak(utter);
    },
    [speakingId],
  );

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  return { speakingId, toggleSpeak, stopSpeaking };
}
