'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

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

export interface UseVoiceInputOptions {
  language: 'en' | 'hi';
  onTranscriptChange: (text: string) => void;
  onFinalTranscript?: (text: string) => void;
  onError?: (message: string) => void;
}

export function useVoiceInput({
  language,
  onTranscriptChange,
  onFinalTranscript,
  onError,
}: UseVoiceInputOptions) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');

  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const finalBufferRef = useRef('');
  const interimBufferRef = useRef('');
  const cancelledRef = useRef(false);

  const onTranscriptChangeRef = useRef(onTranscriptChange);
  const onFinalTranscriptRef = useRef(onFinalTranscript);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onTranscriptChangeRef.current = onTranscriptChange;
    onFinalTranscriptRef.current = onFinalTranscript;
    onErrorRef.current = onError;
  }, [onTranscriptChange, onFinalTranscript, onError]);

  useEffect(() => {
    setSupported(Boolean(getSpeechRecognitionCtor()));
    return () => {
      try {
        recRef.current?.abort();
      } catch {
        // ignore
      }
      recRef.current = null;
    };
  }, []);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      onErrorRef.current?.(
        language === 'hi'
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
    rec.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      setListening(true);
    };

    rec.onresult = (ev) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const txt = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += txt;
        } else {
          interimChunk += txt;
        }
      }
      if (finalChunk) {
        finalBufferRef.current = `${finalBufferRef.current} ${finalChunk}`.trim();
      }
      interimBufferRef.current = interimChunk.trim();
      const combined = `${finalBufferRef.current} ${interimBufferRef.current}`.trim();
      setInterimText(combined);
      if (combined) {
        onTranscriptChangeRef.current(combined);
      }
    };

    rec.onerror = (ev) => {
      setListening(false);
      if (cancelledRef.current) return;
      if (ev.error === 'aborted') return;
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        onErrorRef.current?.(
          language === 'hi'
            ? 'माइक्रोफ़ोन की अनुमति अस्वीकृत कर दी गई। कृपया ब्राउज़र सेटिंग्स में माइक्रोफ़ोन की अनुमति दें।'
            : 'Microphone permission denied. Please allow microphone access in your browser.',
        );
      } else if (ev.error === 'no-speech') {
        onErrorRef.current?.(
          language === 'hi'
            ? 'कोई आवाज़ सुनाई नहीं दी। कृपया फिर से बोलें।'
            : 'No speech detected. Tap the microphone and try speaking again.',
        );
      } else if (ev.error === 'audio-capture') {
        onErrorRef.current?.(
          language === 'hi'
            ? 'कोई माइक्रोफ़ोन डिवाइस नहीं मिला।'
            : 'No working microphone device was detected.',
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
  }, [language]);

  const stopListening = useCallback(() => {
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
    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }
    recRef.current = null;
    setListening(false);
  }, []);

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
