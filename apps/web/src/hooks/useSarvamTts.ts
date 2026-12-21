'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiClientError, ttsApi, type TtsConfigResponse } from '@/lib/api';

export type TtsPlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface TtsUserPreferences {
  enabled: boolean;
  /** 'auto' detects dominant language from each assistant message, or explicit BCP-47 code (e.g. 'en-IN', 'hi-IN', 'kn-IN') */
  language: string;
  speaker: string;
  pace: number;
}

const STORAGE_TTS_PREFS_KEY = 'inquirex_tts_prefs';
const MAX_CHUNK_CHARS = 2200; // safely below Sarvam REST 2,500-char limit

const DEFAULT_PREFS: TtsUserPreferences = {
  enabled: true,
  language: 'auto',
  speaker: 'simran_en_customer',
  pace: 1.0,
};

/**
 * Splits long assistant messages cleanly along sentence/paragraph boundaries
 * without cutting words or translating text.
 */
export interface TtsPlayOptions {
  /** Split first 1-2 sentences as a short lead chunk & prefetch remaining chunks for ultra-low latency */
  fastFirstChunk?: boolean;
  /** Fires the exact millisecond real audio begins playing in the speaker */
  onAudioStart?: () => void;
  /** Fires when audio playback completes or stops */
  onAudioEnd?: () => void;
}

export function splitTextIntoTtsChunks(
  raw: string,
  maxChars = MAX_CHUNK_CHARS,
  fastFirstChunk = false,
): string[] {
  const clean = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\n)#{1,6}\s+/g, '$1')
    .replace(/(^|\n)\s*[-*•]\s+/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim();

  if (!clean) return [];
  if (!fastFirstChunk && clean.length <= maxChars) return [clean];

  const sentences = clean.split(/(?<=[.!?।])\s+|\n+/).filter((s) => s.trim().length > 0);
  const chunks: string[] = [];
  let current = '';
  const firstLimit = fastFirstChunk ? Math.min(240, maxChars) : maxChars;

  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    const activeLimit = chunks.length === 0 ? firstLimit : maxChars;

    if (piece.length > activeLimit) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      // Hard wrap very long unbroken sentence at word boundaries
      const wrapLimit = chunks.length === 0 ? firstLimit : maxChars;
      let start = 0;
      while (start < piece.length) {
        let end = Math.min(piece.length, start + wrapLimit);
        if (end < piece.length) {
          const sp = piece.lastIndexOf(' ', end);
          if (sp > start + wrapLimit * 0.55) end = sp;
        }
        chunks.push(piece.slice(start, end).trim());
        start = end;
      }
      continue;
    }

    if (!current) {
      current = piece;
    } else if (current.length + 1 + piece.length <= activeLimit) {
      current = `${current} ${piece}`;
    } else {
      chunks.push(current);
      current = piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function useSarvamTts(isAuthenticated: boolean) {
  const [config, setConfig] = useState<TtsConfigResponse | null>(null);
  const [prefs, setPrefs] = useState<TtsUserPreferences>(DEFAULT_PREFS);

  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [status, setStatus] = useState<TtsPlaybackStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeLanguage, setActiveLanguage] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const objectUrlCacheRef = useRef<Map<string, { url: string; language: string }>>(new Map());
  const sessionSeqRef = useRef<number>(0);

  // Restore persisted user preferences from localStorage
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_TTS_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<TtsUserPreferences>;
        setPrefs((prev) => ({
          enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : prev.enabled,
          language: typeof parsed.language === 'string' && parsed.language ? parsed.language : prev.language,
          speaker: typeof parsed.speaker === 'string' && parsed.speaker ? parsed.speaker : prev.speaker,
          pace:
            typeof parsed.pace === 'number' && parsed.pace >= 0.5 && parsed.pace <= 2.0
              ? parsed.pace
              : prev.pace,
        }));
      }
    } catch {
      // ignore storage restrictions
    }
  }, []);

  // Load server TTS configuration once authenticated
  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    ttsApi
      .config()
      .then((cfg) => {
        if (!active) return;
        setConfig(cfg);
        setPrefs((prev) => {
          const validSpeaker =
            cfg.speakers.length === 0 || cfg.speakers.some((s) => s.id === prev.speaker);
          return validSpeaker ? prev : { ...prev, speaker: cfg.defaultSpeaker };
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const updatePrefs = useCallback((patch: Partial<TtsUserPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(STORAGE_TTS_PREFS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const stop = useCallback(() => {
    sessionSeqRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    const el = audioRef.current;
    if (el) {
      el.onended = null;
      el.onerror = null;
      el.onpause = null;
      el.onplay = null;
      el.onplaying = null;
      el.pause();
      el.removeAttribute('src');
      el.load();
      audioRef.current = null;
    }
    setActiveMessageId(null);
    setStatus('idle');
    setErrorMessage(null);
    setActiveLanguage(null);
  }, []);

  // Cleanup all audio resources and object URLs on unmount
  useEffect(() => {
    const cache = objectUrlCacheRef.current;
    return () => {
      sessionSeqRef.current += 1;
      abortRef.current?.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current = null;
      }
      for (const entry of cache.values()) {
        URL.revokeObjectURL(entry.url);
      }
      cache.clear();
    };
  }, []);

  const pause = useCallback(() => {
    const el = audioRef.current;
    if (el && !el.paused) {
      el.pause();
      setStatus('paused');
    }
  }, []);

  const resume = useCallback(() => {
    const el = audioRef.current;
    if (el && el.paused) {
      void el
        .play()
        .then(() => setStatus('playing'))
        .catch(() => {
          setStatus('error');
          setErrorMessage('Browser blocked audio playback. Click Retry to play.');
        });
    }
  }, []);

  const play = useCallback(
    async (
      messageId: string,
      rawText: string,
      languageOverride?: string,
      speakerOverride?: string,
      options?: TtsPlayOptions,
    ): Promise<boolean> => {
      if (!prefs.enabled && !speakerOverride && !options?.fastFirstChunk) return false;

      // If clicking the exact same message while playing or paused, toggle pause/resume
      if (activeMessageId === messageId && status === 'playing') {
        pause();
        return false;
      }
      if (activeMessageId === messageId && status === 'paused') {
        resume();
        return false;
      }
      // Prevent duplicate concurrent requests on repeated rapid clicks
      if (activeMessageId === messageId && status === 'loading') {
        return false;
      }

      // Stop any previous message before starting the new one
      stop();

      const chunks = splitTextIntoTtsChunks(
        rawText,
        config?.maxTextLength ?? MAX_CHUNK_CHARS,
        Boolean(options?.fastFirstChunk),
      );
      if (chunks.length === 0) {
        setActiveMessageId(messageId);
        setStatus('error');
        setErrorMessage('This message has no readable text.');
        return false;
      }

      const seq = sessionSeqRef.current;
      const requestedLanguage = languageOverride || prefs.language || 'auto';
      const requestedSpeaker = speakerOverride || prefs.speaker || config?.defaultSpeaker;
      const requestedPace = prefs.pace || 1.0;

      setActiveMessageId(messageId);
      setStatus('loading');
      setErrorMessage(null);

      const getChunkAudio = async (
        chunkIndex: number,
        chunkText: string,
        signal: AbortSignal,
      ): Promise<{ url: string; language: string }> => {
        const key = `${messageId}|${chunkIndex}|${requestedLanguage}|${requestedSpeaker || ''}|${requestedPace}|${chunkText.length}`;
        const hit = objectUrlCacheRef.current.get(key);
        if (hit) return hit;

        const res = await ttsApi.speak({
          text: chunkText,
          language: requestedLanguage,
          speaker: requestedSpeaker,
          pace: requestedPace,
          signal,
        });

        const url = URL.createObjectURL(res.blob);
        // Keep client blob cache bounded (max 30 chunks)
        if (objectUrlCacheRef.current.size >= 30) {
          const oldestKey = objectUrlCacheRef.current.keys().next().value;
          if (oldestKey) {
            const oldest = objectUrlCacheRef.current.get(oldestKey);
            if (oldest) URL.revokeObjectURL(oldest.url);
            objectUrlCacheRef.current.delete(oldestKey);
          }
        }
        const entry = { url, language: res.language };
        objectUrlCacheRef.current.set(key, entry);
        return entry;
      };

      const controller = new AbortController();
      abortRef.current = controller;
      let firedStart = false;

      try {
        // Prefetch pipeline: start fetching chunk i+1 while chunk i is playing for gapless playback
        let nextChunkPromise: Promise<{ url: string; language: string }> | null = getChunkAudio(
          0,
          chunks[0],
          controller.signal,
        );

        for (let i = 0; i < chunks.length; i++) {
          if (sessionSeqRef.current !== seq) return false;
          if (i === 0) setStatus('loading');

          const { url, language } = await (nextChunkPromise ??
            getChunkAudio(i, chunks[i], controller.signal));
          if (sessionSeqRef.current !== seq) return false;

          // Immediately start prefetching the next chunk while this chunk plays
          nextChunkPromise =
            i + 1 < chunks.length
              ? getChunkAudio(i + 1, chunks[i + 1], controller.signal)
              : null;

          setActiveLanguage(language);

          await new Promise<void>((resolve, reject) => {
            if (sessionSeqRef.current !== seq) {
              resolve();
              return;
            }
            const audio = new Audio(url);
            audio.preload = 'auto';
            audioRef.current = audio;

            audio.onplaying = () => {
              if (sessionSeqRef.current !== seq) return;
              setStatus('playing');
              if (!firedStart) {
                firedStart = true;
                options?.onAudioStart?.();
              }
            };
            audio.onpause = () => {
              if (sessionSeqRef.current === seq && !audio.ended) {
                setStatus('paused');
              }
            };
            audio.onended = () => {
              resolve();
            };
            audio.onerror = () => {
              reject(new Error('Could not decode or play generated audio.'));
            };

            void audio.play().catch((playErr) => {
              reject(
                playErr instanceof Error
                  ? playErr
                  : new Error('Audio playback was blocked by the browser.'),
              );
            });
          });
        }

        if (sessionSeqRef.current === seq) {
          audioRef.current = null;
          setStatus('idle');
          setActiveMessageId(null);
          setActiveLanguage(null);
          options?.onAudioEnd?.();
          return true;
        }
        return false;
      } catch (err) {
        if (sessionSeqRef.current !== seq) return false;
        if (err instanceof DOMException && err.name === 'AbortError') return false;
        const msg =
          err instanceof ApiClientError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Failed to generate audio.';
        setStatus('error');
        setErrorMessage(msg);
        options?.onAudioEnd?.();
        return false;
      }
    },
    [
      activeMessageId,
      config?.defaultSpeaker,
      config?.maxTextLength,
      pause,
      prefs,
      resume,
      status,
      stop,
    ],
  );

  const previewVoice = useCallback(
    async (speakerId: string, uiLang: 'en' | 'hi' = 'en'): Promise<boolean> => {
      const sampleText =
        uiLang === 'hi'
          ? 'नमस्ते! मैं इन्क्वायर-एक्स की आवाज़ हूँ। मैं आपके कानूनी प्रश्नों का सरल भाषा में उत्तर दे सकता हूँ।'
          : 'Hello! I am your Inquire-X assistant voice. You can listen to legal answers clearly in English or Hindi.';
      const sampleLang =
        prefs.language && prefs.language !== 'auto'
          ? prefs.language
          : uiLang === 'hi'
            ? 'hi-IN'
            : 'en-IN';
      return play(`preview-${speakerId}`, sampleText, sampleLang, speakerId);
    },
    [play, prefs.language],
  );

  return {
    config,
    prefs,
    updatePrefs,
    activeMessageId,
    status,
    errorMessage,
    activeLanguage,
    play,
    previewVoice,
    pause,
    resume,
    stop,
  };
}
