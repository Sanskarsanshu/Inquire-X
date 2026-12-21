import 'dotenv/config';
import http from 'node:http';
import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { TtsService } from '../tts/tts.module';
import { detectDominantLanguage, sanitizeTextForTts } from '../tts/language-detect.util';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

/** Builds a minimal valid 22.05 kHz mono PCM WAV buffer for mock provider verification. */
function makeValidTestWavBuffer(): Buffer {
  const numSamples = 2205; // 100ms of silence
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(22050, 24);
  buf.writeUInt32LE(22050 * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

async function expectThrows<T extends Error>(
  fn: () => Promise<unknown>,
  ctor: new (...args: never[]) => T,
  label: string,
) {
  let caught: unknown = null;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert(
    caught instanceof ctor,
    `${label}: expected ${ctor.name}, got ${caught ? (caught as Error).constructor.name : 'no error'}`,
  );
}

async function main() {
  const savedEnv = {
    SARVAM_API_KEY: process.env.SARVAM_API_KEY,
    SARVAM_TTS_MODEL: process.env.SARVAM_TTS_MODEL,
    SARVAM_TTS_API_URL: process.env.SARVAM_TTS_API_URL,
    SARVAM_TTS_CODEC: process.env.SARVAM_TTS_CODEC,
    SARVAM_TTS_TIMEOUT_MS: process.env.SARVAM_TTS_TIMEOUT_MS,
  };

  // ── 1. Language detection & mixed-language preservation tests ──────────
  assert(
    detectDominantLanguage('Hello, how can I help you today?') === 'en-IN',
    'English detection failed',
  );
  assert(
    detectDominantLanguage('नमस्ते! मैं आपकी कैसे सहायता कर सकता हूँ?') === 'hi-IN',
    'Hindi detection failed',
  );
  assert(
    detectDominantLanguage('ನಮಸ್ಕಾರ! ನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಹುದು?') === 'kn-IN',
    'Kannada detection failed',
  );
  assert(
    detectDominantLanguage(
      'Section 420 IPC और Supreme Court के अनुसार, आपका FIR दर्ज होना अनिवार्य है।',
    ) === 'hi-IN',
    'Mixed Hindi-English detection should select hi-IN',
  );
  assert(
    detectDominantLanguage(
      'ನಿಮ್ಮ PDF document ಮತ್ತು Section 138 notice ಬಗ್ಗೆ ಇಲ್ಲಿ ವಿವರವಿದೆ.',
    ) === 'kn-IN',
    'Mixed Kannada-English detection should select kn-IN',
  );
  assert(
    detectDominantLanguage('வணக்கம்! நான் உங்களுக்கு எப்படி உதவ முடியும்?') === 'ta-IN',
    'Tamil detection failed',
  );
  assert(
    detectDominantLanguage('నమస్కారం! నేను మీకు ఎలా సహాయం చేయగలను?') === 'te-IN',
    'Telugu detection failed',
  );
  assert(
    detectDominantLanguage('നമസ്കാരം! എനിക്ക് നിങ്ങളെ എങ്ങനെ സഹായിക്കാനാകും?') === 'ml-IN',
    'Malayalam detection failed',
  );
  assert(
    detectDominantLanguage('मला 9876543210 या नंबरवर OTP आला नाही, कृपया पुन्हा पाठवा.') === 'mr-IN',
    'Marathi detection failed',
  );
  assert(
    sanitizeTextForTts('### Summary\n**Section 138** `notice`') === 'Summary\nSection 138 notice',
    'Sanitizer should strip markdown without translating',
  );
  console.log('PASS [1/7] Multilingual & mixed-language detection verified (en/hi/kn/ta/te/ml/mr)');

  // ── 2. Spin up local mock matching exact Sarvam POST /text-to-speech ───
  let mockMode: 'ok' | '401' | '429' | '500' | 'empty' | 'timeout' = 'ok';
  let providerHits = 0;
  const receivedBodies: Record<string, unknown>[] = [];
  const validWav = makeValidTestWavBuffer();

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += String(chunk);
    });
    req.on('end', () => {
      providerHits++;
      assert(req.method === 'POST', 'Mock expected POST');
      assert(
        req.headers['api-subscription-key'] === 'test_sarvam_key_mock',
        'Missing or wrong api-subscription-key header',
      );
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      receivedBodies.push(parsed);

      if (mockMode === 'timeout') {
        setTimeout(() => {
          if (!res.writableEnded) res.end();
        }, 5000);
        return;
      }
      if (mockMode === '401') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid subscription key' } }));
        return;
      }
      if (mockMode === '429') {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Rate limit exceeded' } }));
        return;
      }
      if (mockMode === '500') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Internal provider error' } }));
        return;
      }
      if (mockMode === 'empty') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ request_id: 'mock-empty', audios: [] }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          request_id: `mock-${providerHits}`,
          audios: [validWav.toString('base64')],
        }),
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr !== 'object') {
    throw new Error('Failed to bind mock Sarvam server');
  }
  const mockUrl = `http://127.0.0.1:${addr.port}/text-to-speech`;

  try {
    const tts = new TtsService();

    // ── 3. Missing API key check ────────────────────────────────────────
    process.env.SARVAM_API_KEY = '';
    process.env.SARVAM_TTS_API_URL = mockUrl;
    process.env.SARVAM_TTS_MODEL = 'bulbul:v4-flash';
    process.env.SARVAM_TTS_CODEC = 'wav';

    assert(tts.getPublicConfig().configured === false, 'Config should report configured=false');
    await expectThrows(
      () => tts.synthesize({ text: 'Hello world', language: 'en-IN' }),
      ServiceUnavailableException,
      'Missing API key',
    );
    console.log('PASS [2/7] Missing SARVAM_API_KEY returns 503 ServiceUnavailableException');

    // ── 4. Validation checks (empty, over-length, bad language, bad speaker)
    process.env.SARVAM_API_KEY = 'test_sarvam_key_mock';
    await expectThrows(
      () => tts.synthesize({ text: '   ', language: 'en-IN' }),
      BadRequestException,
      'Empty text',
    );
    await expectThrows(
      () => tts.synthesize({ text: 'A'.repeat(2600), language: 'en-IN' }),
      BadRequestException,
      'Too long text',
    );
    await expectThrows(
      () => tts.synthesize({ text: 'Bonjour', language: 'fr-FR' }),
      BadRequestException,
      'Unsupported language',
    );
    await expectThrows(
      () =>
        tts.synthesize({
          text: 'Hello',
          language: 'en-IN',
          speaker: 'shubh', // flat v3 speaker rejected on bulbul:v4-flash!
        }),
      BadRequestException,
      'Model-incompatible speaker',
    );
    console.log(
      'PASS [3/7] Input validation rejects empty text, >2500 chars, unsupported language & v3/v4 speaker mismatch',
    );

    // ── 5. English, Hindi, Kannada synthesis + binary WAV verification ───
    const enRes = await tts.synthesize({
      text: 'Hello! Welcome to Inquire-X. How can I help you today?',
      language: 'en-IN',
    });
    assert(enRes.language === 'en-IN', 'Expected en-IN');
    assert(enRes.mimeType === 'audio/wav', 'Expected audio/wav');
    assert(enRes.buffer.subarray(0, 4).toString('ascii') === 'RIFF', 'Invalid WAV RIFF header');
    assert(enRes.buffer.subarray(8, 12).toString('ascii') === 'WAVE', 'Invalid WAV WAVE header');
    assert(enRes.cacheHit === false, 'First call should be cache MISS');

    const hiRes = await tts.synthesize({
      text: 'नमस्ते! मैं आपकी कैसे सहायता कर सकता हूँ?',
      language: 'auto',
    });
    assert(hiRes.language === 'hi-IN', 'Auto-detect should send hi-IN');
    assert(receivedBodies[1]?.language_code === 'hi-IN', 'Sarvam payload must use language_code=hi-IN');

    const knRes = await tts.synthesize({
      text: 'ನಮಸ್ಕಾರ! ನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಹುದು?',
      language: 'kn-IN',
    });
    assert(knRes.language === 'kn-IN', 'Expected kn-IN');
    assert(receivedBodies[2]?.language_code === 'kn-IN', 'Sarvam payload must use language_code=kn-IN');
    assert(receivedBodies[2]?.model === 'bulbul:v4-flash', 'Expected model bulbul:v4-flash');
    console.log(
      'PASS [4/7] English (en-IN), Hindi (hi-IN auto), and Kannada (kn-IN) synthesize & decode valid binary audio',
    );

    // ── 6. Audio caching check (repeat click should not re-call Sarvam) ──
    const hitsBefore = providerHits;
    const enCached = await tts.synthesize({
      text: 'Hello! Welcome to Inquire-X. How can I help you today?',
      language: 'en-IN',
    });
    assert(enCached.cacheHit === true, 'Second identical call must be cache HIT');
    assert(providerHits === hitsBefore, 'Cache HIT must not invoke provider');

    const enDifferentSpeaker = await tts.synthesize({
      text: 'Hello! Welcome to Inquire-X. How can I help you today?',
      language: 'en-IN',
      speaker: 'shubh_hi_customer',
    });
    assert(enDifferentSpeaker.cacheHit === false, 'Different speaker must not reuse cached audio');
    assert(providerHits === hitsBefore + 1, 'Different speaker must invoke provider');
    console.log('PASS [5/7] In-memory audio cache hits on repeat clicks & isolates per voice/language');

    // ── 7. Provider failure & timeout handling ───────────────────────────
    mockMode = '401';
    await expectThrows(
      () => tts.synthesize({ text: 'Auth fail test', language: 'en-IN' }),
      BadGatewayException,
      'Provider 401',
    );

    mockMode = '429';
    let caught429: unknown = null;
    try {
      await tts.synthesize({ text: 'Rate limit test', language: 'en-IN' });
    } catch (e) {
      caught429 = e;
    }
    assert(
      caught429 instanceof HttpException && caught429.getStatus() === 429,
      'Provider 429 should return HTTP 429',
    );

    mockMode = '500';
    await expectThrows(
      () => tts.synthesize({ text: 'Server error test', language: 'en-IN' }),
      BadGatewayException,
      'Provider 500',
    );

    mockMode = 'empty';
    await expectThrows(
      () => tts.synthesize({ text: 'Empty audio test', language: 'en-IN' }),
      BadGatewayException,
      'Empty provider audios',
    );

    mockMode = 'timeout';
    process.env.SARVAM_TTS_TIMEOUT_MS = '3000';
    await expectThrows(
      () => tts.synthesize({ text: 'Timeout test', language: 'en-IN' }),
      GatewayTimeoutException,
      'Provider timeout',
    );
    console.log('PASS [6/7] Provider 401, 429, 500, empty payload, and timeout mapped cleanly');

    // ── 8. Optional Live Sarvam API check when real key is provided ──────
    if (process.argv.includes('--live') && savedEnv.SARVAM_API_KEY) {
      process.env.SARVAM_API_KEY = savedEnv.SARVAM_API_KEY;
      process.env.SARVAM_TTS_API_URL = '';
      process.env.SARVAM_TTS_TIMEOUT_MS = '25000';
      const liveTts = new TtsService();
      for (const sample of [
        { lang: 'en-IN', text: 'Hello, how can I help you today?' },
        { lang: 'hi-IN', text: 'नमस्ते! मैं आपकी कैसे सहायता कर सकता हूँ?' },
        { lang: 'kn-IN', text: 'ನಮಸ್ಕಾರ! ನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಹುದು?' },
      ]) {
        const out = await liveTts.synthesize({ text: sample.text, language: sample.lang });
        assert(out.buffer.length > 500, `Live audio too small for ${sample.lang}`);
        console.log(`  LIVE OK: ${sample.lang} -> ${out.buffer.length} bytes (${out.mimeType})`);
      }
      console.log('PASS [7/7] Live Sarvam AI TTS verified for en-IN, hi-IN, and kn-IN');
    } else {
      console.log(
        'PASS [7/7] Skipped live Sarvam API calls (set SARVAM_API_KEY and pass --live to test real credits)',
      );
    }

    console.log('\nALL 7 SARVAM AI TTS VERIFICATION SUITES PASSED.');
  } finally {
    server.close();
    process.env.SARVAM_API_KEY = savedEnv.SARVAM_API_KEY;
    process.env.SARVAM_TTS_MODEL = savedEnv.SARVAM_TTS_MODEL;
    process.env.SARVAM_TTS_API_URL = savedEnv.SARVAM_TTS_API_URL;
    process.env.SARVAM_TTS_CODEC = savedEnv.SARVAM_TTS_CODEC;
    process.env.SARVAM_TTS_TIMEOUT_MS = savedEnv.SARVAM_TTS_TIMEOUT_MS;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
